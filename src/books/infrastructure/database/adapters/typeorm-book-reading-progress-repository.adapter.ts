import { IBookReadingProgressRepository } from '@books/application/ports/book-reading-progress-repository.interface';
import {
	BookLastChapter,
	BookReadingProgress,
} from '@books/domain/types/book-reading-progress.types';
import { ChapterRead } from '@books/infrastructure/database/entities/chapter-read.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ReadingProgress } from '@users/infrastructure/database/entities/reading-progress.entity';
import { DataSource } from 'typeorm';

/**
 * ProxySQL sends plain reads to the replicas, which may not have the chapter
 * the reader has just read yet.
 */
const CURRENT_READ = 'force_master';

interface LastChapterRow {
	bookId: string;
	id: string;
	title: string | null;
	chapterIndex: string;
	languageCode: string;
}

@Injectable()
export class TypeOrmBookReadingProgressRepositoryAdapter
	implements IBookReadingProgressRepository
{
	constructor(
		@InjectDataSource()
		private readonly dataSource: DataSource,
	) {}

	async findByBookIds(
		userId: string,
		bookIds: string[],
	): Promise<Map<string, BookReadingProgress>> {
		if (bookIds.length === 0) return new Map();

		const [chaptersRead, lastChapters] = await Promise.all([
			this.countChaptersRead(userId, bookIds),
			this.findLastChapters(userId, bookIds),
		]);

		return new Map(
			bookIds.map((bookId) => [
				bookId,
				{
					chaptersRead: chaptersRead.get(bookId) ?? 0,
					lastChapter: lastChapters.get(bookId) ?? null,
				},
			]),
		);
	}

	private async countChaptersRead(
		userId: string,
		bookIds: string[],
	): Promise<Map<string, number>> {
		const rows = await this.dataSource
			.createQueryBuilder(ChapterRead, 'chapterRead')
			.innerJoin('chapterRead.chapter', 'chapter')
			.select('chapter.bookId', 'bookId')
			.addSelect('COUNT(DISTINCT chapter.index)', 'chaptersRead')
			.where('chapterRead.userId = :userId', { userId })
			.andWhere('chapter.bookId IN (:...bookIds)', { bookIds })
			.groupBy('chapter.bookId')
			.comment(CURRENT_READ)
			.getRawMany<{ bookId: string; chaptersRead: string }>();

		return new Map(
			rows.map((row) => [row.bookId, Number(row.chaptersRead)]),
		);
	}

	/**
	 * Joins the chapters by book as well: `reading_progress.bookId` is sent by
	 * the client and may not be the book of the chapter. The row of a deleted
	 * chapter stays behind, so it must not hide the ones before it.
	 */
	private async findLastChapters(
		userId: string,
		bookIds: string[],
	): Promise<Map<string, BookLastChapter>> {
		const rows = await this.dataSource
			.createQueryBuilder()
			.select('latest.bookId', 'bookId')
			.addSelect('latest.id', 'id')
			.addSelect('latest.title', 'title')
			.addSelect('latest.chapterIndex', 'chapterIndex')
			.addSelect('latest.languageCode', 'languageCode')
			.from(
				(query) =>
					query
						.select('chapter.bookId', 'bookId')
						.addSelect('chapter.id', 'id')
						.addSelect('chapter.title', 'title')
						.addSelect('chapter.index', 'chapterIndex')
						.addSelect('chapter.languageCode', 'languageCode')
						.addSelect(
							'ROW_NUMBER() OVER (PARTITION BY chapter.bookId ORDER BY progress.updatedAt DESC, progress.id DESC)',
							'position',
						)
						.from(ReadingProgress, 'progress')
						.innerJoin(
							Chapter,
							'chapter',
							'chapter.id = progress.chapterId AND chapter.bookId = progress.bookId',
						)
						.where('progress.userId = :userId', { userId })
						.andWhere('progress.bookId IN (:...bookIds)', {
							bookIds,
						}),
				'latest',
			)
			.where('latest.position = 1')
			.comment(CURRENT_READ)
			.getRawMany<LastChapterRow>();

		return new Map(
			rows.map((row) => [
				row.bookId,
				{
					id: row.id,
					title: row.title,
					index: Number(row.chapterIndex),
					languageCode: row.languageCode,
				},
			]),
		);
	}
}
