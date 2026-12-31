import { ScanGroup } from '@books/domain/entities/scan-group';

export interface UncreditedChapter {
	id: string;
	originalUrl: string;
}

export interface ChapterCredit {
	chapterId: string;
	scanGroupId: string;
}

export interface IScanGroupRepository {
	/** Returns the groups with these names, creating the missing ones. */
	findOrCreate(groups: Omit<ScanGroup, 'id'>[]): Promise<ScanGroup[]>;
	/** Returns the scraped chapters of the book that credit no group yet. */
	findUncreditedChapters(bookId: string): Promise<UncreditedChapter[]>;
	credit(credits: ChapterCredit[]): Promise<void>;
}

export const I_SCAN_GROUP_REPOSITORY = 'IScanGroupRepository';
