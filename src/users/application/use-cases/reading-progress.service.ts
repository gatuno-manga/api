import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { UserResourcesMapper } from '@users/application/mappers/user-resources.mapper';
import {
	IChapterLookup,
	I_CHAPTER_LOOKUP,
} from '@users/application/ports/chapter-lookup.interface';
import {
	IReadingProgressWriter,
	I_READING_PROGRESS_WRITER,
	WriteOutcome,
} from '@users/application/ports/reading-progress-writer.interface';
import {
	ReadingProgressChapterNotFoundError,
	ReadingProgressConflictError,
} from '@users/domain/errors/reading-progress.errors';
import { readingProgressCursor } from '@users/domain/reading-progress-cursor';
import { ReadingProgress } from '@users/infrastructure/database/entities/reading-progress.entity';
import { PRIMARY_READ } from '@users/infrastructure/database/repositories/typeorm-reading-progress.writer';
import {
	BulkReadingProgressDto,
	ReadingProgressResponseDto,
	ReadingProgressResultDto,
	SaveReadingProgressDto,
	SyncReadingProgressDto,
	SyncResponseDto,
} from '@users/infrastructure/http/dto/reading-progress.dto';
import {
	parseReadingProgressRow,
	readChapterId,
} from '@users/infrastructure/http/parsers/reading-progress-row.parser';
import { In, MoreThanOrEqual, Not, Repository } from 'typeorm';

@Injectable()
export class ReadingProgressService {
	private readonly logger = new Logger(ReadingProgressService.name);

	constructor(
		@InjectRepository(ReadingProgress)
		private readonly progressRepository: Repository<ReadingProgress>,
		private readonly eventEmitter: EventEmitter2,
		@Inject(I_READING_PROGRESS_WRITER)
		private readonly progressWriter: IReadingProgressWriter,
		@Inject(I_CHAPTER_LOOKUP)
		private readonly chapterLookup: IChapterLookup,
		private readonly userResourcesMapper: UserResourcesMapper,
	) {}

	/**
	 * Salva o progresso de um capítulo, se baseado no registro atual
	 */
	async saveProgress(
		userId: string,
		dto: SaveReadingProgressDto,
	): Promise<ReadingProgressResponseDto> {
		const bookIds = await this.findBookIds([dto.chapterId]);
		if (!this.belongsToBook(dto, bookIds)) {
			throw new ReadingProgressChapterNotFoundError();
		}

		const outcome = await this.write(userId, dto);
		const progress = this.userResourcesMapper.toReadingProgressDto(
			outcome.row,
		);
		if (outcome.status === 'conflict') {
			throw new ReadingProgressConflictError(progress);
		}

		return progress;
	}

	/**
	 * Aplica cada linha enviada e responde um resultado por linha, na ordem
	 */
	async pushProgress(
		userId: string,
		rows: unknown[],
	): Promise<ReadingProgressResultDto[]> {
		const parsed = rows.map((row) => parseReadingProgressRow(row));
		const bookIds = await this.findBookIds(
			parsed.flatMap((row) => (row ? [row.chapterId] : [])),
		);

		const results: ReadingProgressResultDto[] = [];
		// Sequential: two rows of one chapter must be decided in order.
		for (const [index, row] of parsed.entries()) {
			const chapterId = readChapterId(rows[index]);
			if (!row) {
				results.push({
					index,
					chapterId,
					status: 'rejected',
					reason: 'invalid',
				});
				continue;
			}
			if (!this.belongsToBook(row, bookIds)) {
				results.push({
					index,
					chapterId,
					status: 'rejected',
					reason: 'chapter_not_found',
				});
				continue;
			}
			const outcome = await this.write(userId, row);
			results.push({
				index,
				chapterId,
				status: outcome.status,
				progress: this.userResourcesMapper.toReadingProgressDto(
					outcome.row,
				),
			});
		}

		return results;
	}

	private findBookIds(chapterIds: string[]) {
		return this.chapterLookup.findBookIds(chapterIds);
	}

	private belongsToBook(
		row: SaveReadingProgressDto,
		bookIds: Map<string, string>,
	): boolean {
		const bookId = bookIds.get(String(row.chapterId).toLowerCase());
		return bookId === String(row.bookId).toLowerCase();
	}

	private async write(
		userId: string,
		row: SaveReadingProgressDto,
	): Promise<WriteOutcome> {
		const outcome = await this.progressWriter.accept(userId, row);
		if (!outcome.written) {
			return outcome;
		}

		// Emite evento para sincronização via WebSocket
		this.eventEmitter.emit('reading.progress.updated', {
			userId,
			progress: this.userResourcesMapper.toReadingProgressDto(
				outcome.row,
			),
		});
		this.logger.debug(
			`Progresso salvo: user=${userId}, chapter=${row.chapterId}, page=${row.pageIndex}`,
		);
		return outcome;
	}

	/**
	 * Obtém o progresso de um capítulo específico
	 */
	async getProgress(
		userId: string,
		chapterId: string,
	): Promise<ReadingProgressResponseDto | null> {
		const progress = await this.progressRepository.findOne({
			where: { userId, chapterId },
		});

		return progress
			? this.userResourcesMapper.toReadingProgressDto(progress)
			: null;
	}

	/**
	 * Obtém todo o progresso de leitura de um livro
	 */
	async getBookProgress(
		userId: string,
		bookId: string,
	): Promise<BulkReadingProgressDto> {
		const progressList = await this.progressRepository.find({
			where: { userId, bookId },
			order: { updatedAt: 'DESC' },
		});

		return {
			bookId,
			progress:
				this.userResourcesMapper.toReadingProgressDtoList(progressList),
		};
	}

	/**
	 * Obtém todo o progresso de leitura do usuário
	 */
	async getAllProgress(
		userId: string,
	): Promise<ReadingProgressResponseDto[]> {
		const progressList = await this.progressRepository.find({
			where: { userId },
			order: { updatedAt: 'DESC' },
		});

		return this.userResourcesMapper.toReadingProgressDtoList(progressList);
	}

	/**
	 * Sincroniza progresso local com o servidor: aplica as linhas enviadas e
	 * devolve o que mudou desde o cursor do cliente
	 */
	async syncProgress(
		userId: string,
		dto: SyncReadingProgressDto,
	): Promise<SyncResponseDto> {
		// Read before any query, so nothing written meanwhile is skipped.
		const syncedAt = new Date();
		const since = dto.lastSyncAt ? new Date(dto.lastSyncAt) : undefined;
		const results = await this.pushProgress(userId, dto.progress);

		// A rejected row is answered without the server row, and the cursor may
		// move past it: left out here, the client would never get it.
		const answeredChapterIds = results.flatMap((result) =>
			result.progress ? [result.progress.chapterId] : [],
		);
		const remoteOnly = await this.progressRepository.find({
			where: {
				userId,
				...(answeredChapterIds.length > 0
					? { chapterId: Not(In(answeredChapterIds)) }
					: {}),
				...(since ? { updatedAt: MoreThanOrEqual(since) } : {}),
			},
			withDeleted: true,
			order: { updatedAt: 'DESC' },
			// After a write the cursor covers its stamp, so a lagging replica
			// could hide older rows for good.
			...(dto.progress.length > 0 ? { comment: PRIMARY_READ } : {}),
		});

		const synced = [
			...results.flatMap((result) =>
				result.status === 'accepted' && result.progress
					? [result.progress]
					: [],
			),
			...this.userResourcesMapper.toReadingProgressDtoList(remoteOnly),
		];
		const conflicts = results.flatMap((result) =>
			result.status === 'conflict' && result.progress
				? [
						{
							local: dto.progress[
								result.index
							] as SaveReadingProgressDto,
							remote: result.progress,
						},
					]
				: [],
		);

		this.logger.log(
			`Sincronização concluída: user=${userId}, synced=${synced.length}, conflicts=${conflicts.length}`,
		);

		return {
			synced,
			conflicts,
			lastSyncAt: syncedAt,
			results,
			cursor: readingProgressCursor(synced, since),
		};
	}

	/**
	 * Remove progresso de um capítulo
	 */
	async deleteProgress(
		userId: string,
		chapterId: string,
	): Promise<ReadingProgressResponseDto[]> {
		const rows = await this.progressWriter.softDelete({
			userId,
			chapterId,
		});
		const [deleted] = rows;
		if (deleted) {
			this.eventEmitter.emit('reading.progress.deleted', {
				userId,
				chapterId,
				updatedAt: deleted.updatedAt,
			});
			this.logger.debug(
				`Progresso removido: user=${userId}, chapter=${chapterId}`,
			);
		}

		return this.userResourcesMapper.toReadingProgressDtoList(rows);
	}

	/**
	 * Remove todo progresso de um livro
	 */
	async deleteBookProgress(
		userId: string,
		bookId: string,
	): Promise<ReadingProgressResponseDto[]> {
		const rows = await this.progressWriter.softDelete({ userId, bookId });
		const [deleted] = rows;
		if (deleted) {
			this.eventEmitter.emit('reading.progress.book.deleted', {
				userId,
				bookId,
				updatedAt: deleted.updatedAt,
			});
			this.logger.debug(
				`Progresso do livro removido: user=${userId}, book=${bookId}`,
			);
		}

		return this.userResourcesMapper.toReadingProgressDtoList(rows);
	}
}
