import {
	FirstDownload,
	IChapterSourceRepository,
	ListedSource,
	NewChapterSource,
	SourceSwitch,
} from '@books/application/ports/chapter-source-repository.interface';
import { ChapterSource as DomainChapterSource } from '@books/domain/entities/chapter-source';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { ChapterSource } from '@books/infrastructure/database/entities/chapter-source.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import {
	changeChapterOrigin,
	insertMissingSources,
} from '@books/infrastructure/database/queries/chapter-origin.queries';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';

/** A replica may not have the rows that were just written. */
const CURRENT_READ = 'force_master';

@Injectable()
export class TypeOrmChapterSourceRepositoryAdapter
	implements IChapterSourceRepository
{
	constructor(
		@InjectRepository(ChapterSource)
		private readonly repository: Repository<ChapterSource>,
	) {}

	async findFirstDownload(chapterId: string): Promise<FirstDownload | null> {
		const { manager } = this.repository;
		// Separate reads, and no limit on the joined one: for a join with a limit,
		// TypeORM sends a query that does not start with the comment, and the
		// replica may not have a chapter that was just created.
		const chapter = await manager.getRepository(Chapter).findOne({
			where: { id: chapterId },
			loadEagerRelations: false,
			loadRelationIds: { relations: ['book'], disableMixedMap: true },
			comment: CURRENT_READ,
		});
		if (!chapter?.book || chapter.retries > 0) return null;

		const pages = await manager.getRepository(Page).find({
			select: { id: true },
			where: { chapter: { id: chapterId } },
			comment: CURRENT_READ,
		});
		if (pages.length > 0) return null;

		const book = await manager.getRepository(Book).findOne({
			select: { id: true, originalUrl: true },
			where: { id: chapter.book.id },
			loadEagerRelations: false,
			comment: CURRENT_READ,
		});
		return {
			id: chapter.id,
			originalUrl: chapter.originalUrl,
			bookUrls: book?.originalUrl ?? [],
		};
	}

	async findByChapterId(chapterId: string): Promise<DomainChapterSource[]> {
		const sources = await this.repository.find({
			where: { chapterId },
			order: { id: 'ASC' },
			comment: CURRENT_READ,
		});
		return sources.map((source) =>
			Object.assign(new DomainChapterSource(), source),
		);
	}

	async findByBookId(bookId: string): Promise<ListedSource[]> {
		const sources = await this.repository.find({
			select: { id: true, url: true, listedIndex: true },
			where: { chapter: { book: { id: bookId } } },
			comment: CURRENT_READ,
		});
		return sources.map(({ id, url, listedIndex }) => ({
			id,
			url,
			// MySQL answers a decimal as a text.
			listedIndex: listedIndex === null ? null : Number(listedIndex),
		}));
	}

	async add(sources: NewChapterSource[]): Promise<void> {
		if (sources.length === 0) return;
		await insertMissingSources(this.repository.manager, sources);
	}

	async remove(ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		await this.repository.delete(ids);
	}

	async markFailed(chapterId: string, url: string): Promise<void> {
		await this.repository.upsert({ chapterId, url, failedAt: new Date() }, [
			'chapterId',
			'url',
		]);
	}

	async clearFailures(chapterId: string): Promise<void> {
		// By key: an UPDATE by chapter also locks the gap where others insert.
		const failed = await this.repository.find({
			select: { id: true },
			where: { chapterId, failedAt: Not(IsNull()) },
			comment: CURRENT_READ,
		});
		if (failed.length === 0) return;

		await this.repository.update(
			failed.map(({ id }) => id),
			{ failedAt: null },
		);
	}

	async switchTo({
		chapterId,
		fromUrl,
		source,
		scanGroupIds,
	}: SourceSwitch): Promise<boolean> {
		return this.repository.manager.transaction(async (manager) => {
			const chapter = await manager.getRepository(Chapter).findOne({
				where: { id: chapterId },
				loadEagerRelations: false,
				lock: { mode: 'pessimistic_write' },
			});
			const canSwitch =
				chapter?.originalUrl === fromUrl &&
				chapter.scrapingStatus !== ScrapingStatus.READY;
			if (!canSwitch) return false;

			await changeChapterOrigin(manager, chapter, {
				originalUrl: source.url,
				specificSelector: source.specificSelector,
				scanGroupIds,
			});
			return true;
		});
	}
}
