import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { DocumentFormat } from '@books/domain/enums/document-format.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Book } from './book';
import { ChapterComment } from './chapter-comment';
import { Page } from './page';
import { ScanGroup } from './scan-group';

export class Chapter {
	id: string;
	title: string | null;
	languageCode: string;
	originalUrl: string;
	index: number;
	specificSelector: string | null;
	contentType: ContentType;
	content: string | null;
	contentFormat: ContentFormat | null;
	documentPath: string | null;
	documentFormat: DocumentFormat | null;
	scrapingStatus: ScrapingStatus | null;
	retries: number;
	book: Book;
	pages: Page[];
	comments: ChapterComment[];
	scanGroups?: ScanGroup[];
	isFinal: boolean;
	/** Some page was uploaded by a person since the chapter was last scraped. */
	manualPages: boolean;
	createdAt: Date;
	updatedAt: Date;
	deletedAt: Date | null;
}
