import {
	IBookRepository,
	I_BOOK_REPOSITORY,
} from '@books/application/ports/book-repository.interface';
import { ChapterReadRefusal } from '@books/domain/enums/chapter-read-refusal.enum';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { ChapterRead } from '@books/infrastructure/database/entities/chapter-read.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { ChapterUpdatedEvent } from '@books/infrastructure/events/chapter-updated.event';
import {
	ForbiddenException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { StorageBucket } from 'src/common/enum/storage-bucket.enum';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { UserAccessPolicyService } from 'src/users/application/use-cases/user-access-policy.service';
import { Brackets, DeleteResult, In, Repository } from 'typeorm';

/** Outcome for one id of a batch read/unread call. */
export interface ChapterReadBatchResult<T> {
	chapterId: string;
	success: boolean;
	result?: T;
	reason?: ChapterReadRefusal;
	error?: string;
}

interface ChapterIndexRaw {
	max: string | number | null;
}

@Injectable()
export class ChapterService {
	private readonly logger = new Logger(ChapterService.name);
	constructor(
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
		@InjectRepository(ChapterRead)
		private readonly chapterReadRepository: Repository<ChapterRead>,
		private readonly mediaUrlService: MediaUrlService,
		private readonly eventEmitter: EventEmitter2,
		private readonly userAccessPolicyService: UserAccessPolicyService,
		@Inject(I_BOOK_REPOSITORY)
		private readonly bookRepository: IBookRepository,
	) {}

	private getErrorMessage(error: unknown): string {
		return error instanceof Error ? error.message : 'Unknown error';
	}

	/**
	 * Returns a chapter with its navigation and content. Pure read: it does not
	 * mark the chapter read; clients call markChapterAsRead explicitly.
	 */
	async getChapter(
		idChapter: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		const chapter = await this.chapterRepository
			.createQueryBuilder('chapter')
			.leftJoinAndSelect('chapter.book', 'book')
			.leftJoinAndSelect('chapter.pages', 'pages')
			.leftJoinAndSelect('chapter.scanGroups', 'scanGroups')
			.where('chapter.id = :id', { id: idChapter })
			.getOne();

		if (!chapter) {
			this.logger.warn(`Chapter with id ${idChapter} not found`);
			throw new NotFoundException(
				`Chapter with id ${idChapter} not found`,
			);
		}

		await this.ensureUserCanReadChapter(
			idChapter,
			maxWeightSensitiveContent,
			userId,
		);

		const previousChapter = await this.chapterRepository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId: chapter.book.id })
			.andWhere('chapter.languageCode = :lang', {
				lang: chapter.languageCode,
			})
			.andWhere('chapter.index < :currentIndex', {
				currentIndex: chapter.index,
			})
			.orderBy('chapter.index', 'DESC')
			.select(['chapter.id'])
			.getOne();
		const nextChapter = await this.chapterRepository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId: chapter.book.id })
			.andWhere('chapter.languageCode = :lang', {
				lang: chapter.languageCode,
			})
			.andWhere('chapter.index > :currentIndex', {
				currentIndex: chapter.index,
			})
			.orderBy('chapter.index', 'ASC')
			.select(['chapter.id'])
			.getOne();

		const sameIndexChapters = await this.chapterRepository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId: chapter.book.id })
			.andWhere('chapter.index = :currentIndex', {
				currentIndex: chapter.index,
			})
			.andWhere('chapter.languageCode != :lang', {
				lang: chapter.languageCode,
			})
			.select(['chapter.id', 'chapter.languageCode'])
			.getMany();

		const nextOfOtherLanguagesRaw = await this.chapterRepository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId: chapter.book.id })
			.andWhere('chapter.languageCode != :lang', {
				lang: chapter.languageCode,
			})
			.andWhere('chapter.index > :currentIndex', {
				currentIndex: chapter.index,
			})
			.orderBy('chapter.index', 'ASC')
			.select(['chapter.id', 'chapter.languageCode'])
			.getMany();

		const nextOfOtherMap = new Map<string, string>();
		for (const ch of nextOfOtherLanguagesRaw) {
			if (!nextOfOtherMap.has(ch.languageCode)) {
				nextOfOtherMap.set(ch.languageCode, ch.id);
			}
		}
		const nextOfOtherLanguages = Array.from(nextOfOtherMap.entries()).map(
			([lang, id]) => ({ id, languageCode: lang }),
		);

		const langStats = chapter.book.chaptersPerLanguage?.find(
			(c) => c.language === chapter.languageCode,
		);
		const totalChapters = langStats
			? langStats.count
			: (chapter.book.totalChapters ?? 0);
		const { book, ...chapterWithoutBook } = chapter;

		// Monta resposta baseada no tipo de conteúdo
		const baseResponse: Omit<Chapter, 'book'> & {
			previous?: string;
			next?: string;
			bookId: string;
			bookTitle: string;
			totalChapters: number;
			documentPath?: string | null;
			otherLanguages?: Array<{ id: string; languageCode: string }>;
			nextOfOtherLanguages?: Array<{ id: string; languageCode: string }>;
		} = {
			...chapterWithoutBook,
			previous: previousChapter?.id,
			next: nextChapter?.id,
			bookId: book.id,
			bookTitle: book.title,
			totalChapters,
			otherLanguages: sameIndexChapters.map((ch) => ({
				id: ch.id,
				languageCode: ch.languageCode,
			})),
			nextOfOtherLanguages: nextOfOtherLanguages.map((ch) => ({
				id: ch.id,
				languageCode: ch.languageCode,
			})),
		};

		// Para IMAGE: retorna pages com URLs completas
		if (chapter.contentType === ContentType.IMAGE) {
			if (chapterWithoutBook.pages) {
				for (const page of chapterWithoutBook.pages) {
					page.path = this.mediaUrlService.resolveUrl(
						page.path,
						StorageBucket.BOOKS,
					);
				}
			}
		} else {
			// Remove pages para outros tipos para economizar banda
			(baseResponse as Partial<Chapter>).pages = undefined;
		}

		// Para DOCUMENT: converte documentPath para URL completa
		if (
			chapter.contentType === ContentType.DOCUMENT &&
			chapter.documentPath
		) {
			baseResponse.documentPath = this.mediaUrlService.resolveUrl(
				chapter.documentPath,
				StorageBucket.BOOKS,
			);
		}

		// Para TEXT: content já está no objeto, não precisa modificar

		return baseResponse;
	}

	async resetChapter(idChapter: string) {
		const chapter = await this.chapterRepository.findOne({
			where: { id: idChapter },
			relations: ['book'],
		});
		if (!chapter) {
			throw new NotFoundException(
				`Chapter with id ${idChapter} not found`,
			);
		}
		chapter.scrapingStatus = ScrapingStatus.PROCESS;
		chapter.retries = 0;
		chapter.failureReportedAt = null;
		await this.chapterRepository.save(chapter);
		this.eventEmitter.emit('chapters.updated', chapter);
		this.eventEmitter.emit(
			'chapter.updated',
			new ChapterUpdatedEvent(chapter.id, chapter.book.id),
		);
		return chapter;
	}

	async markChapterAsRead(
		chapterId: string,
		userId: string,
		maxWeightSensitiveContent = 0,
	) {
		const chapter = await this.findMarkableChapter(
			chapterId,
			userId,
			maxWeightSensitiveContent,
		);

		// Verificar se já está marcado como lido
		const existing = await this.chapterReadRepository.findOne({
			where: {
				chapter: { id: chapterId },
				user: { id: userId },
			},
		});

		if (existing) {
			this.logger.log(
				`Chapter ${chapterId} already marked as read by user ${userId}`,
			);
			return existing;
		}

		const chapterRead = this.chapterReadRepository.create({
			chapter,
			user: { id: userId },
		});
		await this.chapterReadRepository.save(chapterRead);
		this.logger.log(
			`Chapter ${chapterId} marked as read by user ${userId}`,
		);
		return chapterRead;
	}

	async markChapterAsUnread(
		chapterId: string,
		userId: string,
		maxWeightSensitiveContent = 0,
	) {
		await this.findMarkableChapter(
			chapterId,
			userId,
			maxWeightSensitiveContent,
		);
		const result = await this.chapterReadRepository.delete({
			chapter: { id: chapterId },
			user: { id: userId },
		});
		this.logger.log(
			`Chapter ${chapterId} marked as unread by user ${userId}`,
		);
		return result;
	}

	async markChaptersAsRead(
		chapterIds: string[],
		userId: string,
		maxWeightSensitiveContent = 0,
	) {
		const results = await this.applyToEachChapter(chapterIds, (chapterId) =>
			this.markChapterAsRead(
				chapterId,
				userId,
				maxWeightSensitiveContent,
			),
		);
		this.logger.log(
			`Marked ${results.filter((r) => r.success).length}/${chapterIds.length} chapters as read for user ${userId}`,
		);
		return results;
	}

	async markChaptersAsUnread(
		chapterIds: string[],
		userId: string,
		maxWeightSensitiveContent = 0,
	) {
		const results = await this.applyToEachChapter(chapterIds, (chapterId) =>
			this.markChapterAsUnread(
				chapterId,
				userId,
				maxWeightSensitiveContent,
			),
		);
		this.logger.log(
			`Marked ${results.filter((r) => r.success).length}/${chapterIds.length} chapters as unread for user ${userId}`,
		);
		return results;
	}

	/**
	 * The chapter, without its book, when the reader may mark it: a chapter of
	 * a deleted book is gone, and a book the reader may not access is refused.
	 */
	private async findMarkableChapter(
		chapterId: string,
		userId: string,
		maxWeightSensitiveContent: number,
	) {
		const found = await this.chapterRepository.findOne({
			where: { id: chapterId },
			relations: { book: { tags: true, sensitiveContent: true } },
		});
		if (!found?.book) {
			throw new NotFoundException(this.notFoundMessage(chapterId));
		}
		const { book, ...chapter } = found;
		const readable = await this.userAccessPolicyService.canAccessBook(
			book,
			maxWeightSensitiveContent,
			userId,
		);
		if (!readable) {
			throw new ForbiddenException(
				`Chapter with id ${chapterId} is blocked by access policy`,
			);
		}
		return chapter;
	}

	/** One result per id, in order: a refused id does not stop the others. */
	private async applyToEachChapter<T>(
		chapterIds: string[],
		apply: (chapterId: string) => Promise<T>,
	): Promise<ChapterReadBatchResult<T>[]> {
		const results: ChapterReadBatchResult<T>[] = [];
		for (const chapterId of chapterIds) {
			results.push(await this.applyToChapter(chapterId, apply));
		}
		return results;
	}

	private async applyToChapter<T>(
		chapterId: string,
		apply: (chapterId: string) => Promise<T>,
	): Promise<ChapterReadBatchResult<T>> {
		// The body is not validated, and a missing id would match any chapter.
		if (!isUUID(chapterId, 'all')) {
			return {
				chapterId,
				success: false,
				reason: ChapterReadRefusal.INVALID,
				error: this.notFoundMessage(chapterId),
			};
		}
		try {
			return { chapterId, success: true, result: await apply(chapterId) };
		} catch (error: unknown) {
			return {
				chapterId,
				success: false,
				reason: this.getRefusal(error),
				error: this.getErrorMessage(error),
			};
		}
	}

	private getRefusal(error: unknown): ChapterReadRefusal {
		if (error instanceof NotFoundException) {
			return ChapterReadRefusal.CHAPTER_NOT_FOUND;
		}
		if (error instanceof ForbiddenException) {
			return ChapterReadRefusal.CHAPTER_FORBIDDEN;
		}
		return ChapterReadRefusal.TEMPORARY_FAILURE;
	}

	private notFoundMessage(chapterId: string): string {
		return `Chapter with id ${chapterId} not found`;
	}

	async listLessPages(pages: number) {
		const chapters = await this.chapterRepository
			.createQueryBuilder('chapter')
			.leftJoinAndSelect('chapter.pages', 'page')
			.loadRelationCountAndMap('chapter.pageCount', 'chapter.pages')
			.getMany();

		return (chapters as Array<Chapter & { pageCount: number }>)
			.filter((chapter) => chapter.pageCount < pages)
			.map((chapter) => {
				const rest = { ...chapter };
				(rest as Partial<Chapter>).pages = undefined;
				return { ...rest, pageCount: chapter.pageCount };
			});
	}

	async resetAllChapters(ids: string[]) {
		const chapters = await this.chapterRepository.find({
			where: { id: In(ids) },
			relations: ['book'],
		});
		for (const chapter of chapters) {
			chapter.scrapingStatus = ScrapingStatus.PROCESS;
			chapter.retries = 0;
			chapter.failureReportedAt = null;
		}
		await this.chapterRepository.save(chapters);
		this.eventEmitter.emit('chapters.updated', chapters);
		for (const chapter of chapters) {
			this.eventEmitter.emit(
				'chapter.updated',
				new ChapterUpdatedEvent(chapter.id, chapter.book.id),
			);
		}
		return chapters;
	}

	/**
	 * Busca dados de múltiplos capítulos de uma vez para facilitar o download offline.
	 * Inclui páginas, URLs completas e referências de navegação (anterior/próximo).
	 * Omite os capítulos de livros que o usuário não pode acessar.
	 */
	async getChaptersBatch(
		ids: string[],
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		if (!ids || ids.length === 0) return [];

		const readableIds = await this.findReadableChapterIds(
			ids,
			maxWeightSensitiveContent,
			userId,
		);
		if (readableIds.length === 0) return [];

		const chapters = await this.chapterRepository.find({
			where: { id: In(readableIds) },
			relations: ['pages', 'book'],
		});

		if (chapters.length === 0) return [];

		return this.mapChaptersForSync(chapters);
	}

	async ensureUserCanReadChapter(
		idChapter: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
	): Promise<void> {
		const readableIds = await this.findReadableChapterIds(
			[idChapter],
			maxWeightSensitiveContent,
			userId,
		);
		if (readableIds.length === 0) {
			throw new ForbiddenException(
				`Chapter with id ${idChapter} is blocked by access policy`,
			);
		}
	}

	/** The chapters of `ids` whose book the reader may access. */
	private async findReadableChapterIds(
		ids: string[],
		maxWeightSensitiveContent: number,
		userId?: string,
	): Promise<string[]> {
		const chapters = await this.chapterRepository.find({
			select: {
				id: true,
				book: {
					id: true,
					tags: { id: true },
					sensitiveContent: { id: true, weight: true },
				},
			},
			where: { id: In(ids) },
			relations: { book: { tags: true, sensitiveContent: true } },
		});

		const booksById = new Map(
			chapters
				.filter(({ book }) => book)
				.map(({ book }) => [book.id, book]),
		);
		const readableBookIds = new Set<string>();
		await Promise.all(
			[...booksById.values()].map(async (book) => {
				const readable =
					await this.userAccessPolicyService.canAccessBook(
						book,
						maxWeightSensitiveContent,
						userId,
					);
				if (readable) readableBookIds.add(book.id);
			}),
		);

		return chapters
			.filter(({ book }) => book && readableBookIds.has(book.id))
			.map(({ id }) => id);
	}

	/**
	 * Sincronização offline (Delta Sync): Retorna capítulos e páginas modificados desde uma data.
	 */
	async getOfflineSyncData(
		idBook: string,
		updatedSince?: Date,
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		const book = await this.bookRepository.findById(idBook, [
			'tags',
			'sensitiveContent',
		]);
		if (!book) throw new NotFoundException('Book not found');
		const readable = await this.userAccessPolicyService.canAccessBook(
			book,
			maxWeightSensitiveContent,
			userId,
		);
		if (!readable) {
			throw new ForbiddenException(
				`Book with id ${idBook} is blocked by access policy`,
			);
		}

		const qb = this.chapterRepository
			.createQueryBuilder('chapter')
			.leftJoinAndSelect('chapter.pages', 'pages')
			.leftJoinAndSelect('chapter.book', 'book')
			.where('chapter.bookId = :idBook', { idBook })
			.withDeleted();

		if (updatedSince) {
			qb.andWhere(
				new Brackets((innerQb) => {
					innerQb
						.where('chapter.updatedAt >= :updatedSince', {
							updatedSince,
						})
						.orWhere('chapter.deletedAt >= :updatedSince', {
							updatedSince,
						});
				}),
			);
		}

		const chapters = await qb.getMany();

		if (chapters.length === 0) return [];

		return this.mapChaptersForSync(chapters);
	}

	/**
	 * Mapeia capítulos para o formato de sincronização, resolvendo URLs e navegação.
	 */
	private async mapChaptersForSync(chapters: Chapter[]) {
		// Agrupa capítulos por livro para calcular anterior/próximo eficientemente
		const bookIds = [...new Set(chapters.map((c) => c.book.id))];

		const allChaptersOfBooks = await this.chapterRepository.find({
			where: { book: { id: In(bookIds) } },
			select: ['id', 'index', 'book'],
			relations: ['book'],
			order: { index: 'ASC' },
		});

		const chaptersByBook = new Map<string, Chapter[]>();
		for (const ch of allChaptersOfBooks) {
			const bId = ch.book.id;
			if (!chaptersByBook.has(bId)) {
				chaptersByBook.set(bId, []);
			}
			chaptersByBook.get(bId)?.push(ch);
		}

		return chapters.map((chapter) => {
			const bookChapters = chaptersByBook.get(chapter.book.id) || [];
			const currentIndex = bookChapters.findIndex(
				(c) => c.id === chapter.id,
			);

			const previousChapter =
				currentIndex > 0 ? bookChapters[currentIndex - 1] : null;
			const nextChapter =
				currentIndex !== -1 && currentIndex < bookChapters.length - 1
					? bookChapters[currentIndex + 1]
					: null;

			const { book, ...chapterWithoutBook } = chapter;

			const baseResponse = {
				...chapterWithoutBook,
				deleted: !!chapter.deletedAt,
				previous: previousChapter?.id,
				next: nextChapter?.id,
				bookId: book.id,
				bookTitle: book.title,
				totalChapters:
					bookChapters.length > 0
						? Number(bookChapters[bookChapters.length - 1].index)
						: 0,
				documentPath:
					chapter.contentType === ContentType.DOCUMENT &&
					chapter.documentPath
						? this.mediaUrlService.resolveUrl(
								chapter.documentPath,
								StorageBucket.BOOKS,
							)
						: undefined,
			};

			// Converte caminhos para URLs completas e adiciona flag de deletado
			if (
				chapter.contentType === ContentType.IMAGE &&
				baseResponse.pages
			) {
				baseResponse.pages = baseResponse.pages.map((page) => ({
					...page,
					path: this.mediaUrlService.resolveUrl(
						page.path,
						StorageBucket.BOOKS,
					),
					deleted: !!page.deletedAt,
				}));
			}

			return baseResponse;
		});
	}
}
