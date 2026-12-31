import { Page } from '@books/domain/entities/page';
import { PageCriteria } from '@books/domain/types/criteria.types';
import { ImageMetadata } from '@common/domain/value-objects/image-metadata.vo';

export interface PageImage {
	path: string;
	metadata?: ImageMetadata | null;
}

export interface IPageRepository {
	findById(id: number): Promise<Page | null>;
	save(page: Page): Promise<Page>;
	saveAll(pages: Page[]): Promise<Page[]>;
	delete(criteria: PageCriteria): Promise<void>;
	softDelete(criteria: PageCriteria): Promise<void>;
	softRemove(pages: Page[]): Promise<void>;
	findByChapterId(chapterId: string): Promise<Page[]>;
	count(criteria?: PageCriteria): Promise<number>;
	create(data: Partial<Page>): Page;
	update(criteria: PageCriteria, data: Partial<Page>): Promise<void>;
	updateBatch(
		updates: {
			oldPath: string;
			newPath: string;
			metadata?: unknown;
			originalUrl?: string;
			/** Vertical slices of a tall image, top to bottom; each becomes a page. */
			parts?: PageImage[];
		}[],
	): Promise<void>;
	/** Makes `images` the pages of the chapter, reusing the rows when the count matches. */
	replaceChapterPages(chapterId: string, images: PageImage[]): Promise<void>;
}

export const I_PAGE_REPOSITORY = 'IPageRepository';
