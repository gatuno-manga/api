import { Chapter } from '@books/domain/entities/chapter';
import {
	ChapterCriteria,
	ChapterQueryOptions,
} from '@books/domain/types/criteria.types';

export interface ChapterNavigation {
	chapter: Chapter;
	previousId?: string;
	nextId?: string;
	totalChapters: number;
}

export interface SiteCount {
	/** Host without `www.`; `null` when the chapter has no original URL. */
	site: string | null;
	count: number;
}

export interface IChapterRepository {
	findById(
		id: string,
		relations?: string[],
		comment?: string,
	): Promise<Chapter | null>;
	save(chapter: Chapter): Promise<Chapter>;
	saveAll(chapters: Chapter[]): Promise<Chapter[]>;
	update(id: string, data: Partial<Chapter>): Promise<void>;
	/**
	 * Writes what `change` returns for the current chapter, keeping other writers
	 * out in between. Answers the chapter with its book, or `null` when it does
	 * not exist or `change` returns `null`.
	 */
	updateLocked(
		id: string,
		change: (chapter: Chapter) => Partial<Chapter> | null,
	): Promise<Chapter | null>;
	delete(id: string): Promise<void>;
	softDelete(id: string): Promise<void>;
	softRemove(chapter: Chapter): Promise<void>;
	exists(id: string): Promise<boolean>;
	findByIds(ids: string[]): Promise<Chapter[]>;
	findByBookIds(bookIds: string[]): Promise<Chapter[]>;
	count(criteria?: ChapterCriteria): Promise<number>;
	findByBookId(
		bookId: string,
		options?: ChapterQueryOptions,
	): Promise<Chapter[]>;
	findOne(criteria: ChapterCriteria): Promise<Chapter | null>;
	find(criteria: ChapterCriteria): Promise<Chapter[]>;
	findWithRelations(id: string, relations: string[]): Promise<Chapter | null>;
	findChaptersByBookIdWithCursor(
		bookId: string,
		options: ChapterQueryOptions,
		userId?: string,
	): Promise<Record<string, unknown>[]>;
	findChaptersWithError(bookId: string): Promise<Chapter[]>;
	findAvailableLanguagesByBookId(bookId: string): Promise<string[]>;
	findWithNavigation(id: string): Promise<ChapterNavigation | null>;
	create(data: Partial<Chapter>): Chapter;
	createQueryBuilder(alias: string): unknown;
	findStuckChapters(hours: number): Promise<Chapter[]>;
	/** The chapters sent to the scraper and not answered yet, oldest first. */
	findInProcess(
		page: number,
		limit: number,
		site?: string,
	): Promise<Chapter[]>;
	countInProcessBySite(): Promise<SiteCount[]>;
}

export const I_CHAPTER_REPOSITORY = 'IChapterRepository';
