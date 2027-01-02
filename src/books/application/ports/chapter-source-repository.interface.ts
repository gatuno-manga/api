import { ChapterSource } from '@books/domain/entities/chapter-source';

export type NewChapterSource = Pick<
	ChapterSource,
	'chapterId' | 'url' | 'listedIndex' | 'scanGroups'
>;

export type ListedSource = Pick<ChapterSource, 'id' | 'url' | 'listedIndex'>;

export interface SourceSwitch {
	chapterId: string;
	/** Current URL of the chapter; another one means that someone changed it. */
	fromUrl: string;
	source: ChapterSource;
	scanGroupIds: string[];
}

export interface FirstDownload {
	id: string;
	originalUrl: string | null;
	/** The pages of the book, one for each website. */
	bookUrls: string[];
}

export interface IChapterSourceRepository {
	/**
	 * Answers `null` for a chapter that has pages or failed attempts. One that
	 * was reset starts again, so it counts as new.
	 */
	findFirstDownload(chapterId: string): Promise<FirstDownload | null>;
	findByChapterId(chapterId: string): Promise<ChapterSource[]>;
	findByBookId(bookId: string): Promise<ListedSource[]>;
	/** Ignores the sources that the chapter already has. */
	add(sources: NewChapterSource[]): Promise<void>;
	remove(ids: string[]): Promise<void>;
	markFailed(chapterId: string, url: string): Promise<void>;
	clearFailures(chapterId: string): Promise<void>;
	/**
	 * Makes `source` the source of a chapter that is not stored yet, with its
	 * credits, and keeps the previous one as an alternative. Answers whether the
	 * chapter changed.
	 */
	switchTo(change: SourceSwitch): Promise<boolean>;
}

export const I_CHAPTER_SOURCE_REPOSITORY = 'IChapterSourceRepository';
