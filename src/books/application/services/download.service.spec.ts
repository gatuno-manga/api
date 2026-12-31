import { BookDownloadFormat } from '@books/application/dto/download-book-body.dto';
import { ChapterDownloadFormat } from '@books/application/dto/download-chapter-query.dto';
import { PdfStrategy } from '@books/application/strategies/pdf.strategy';
import { PdfsZipStrategy } from '@books/application/strategies/pdfs-zip.strategy';
import { ZipStrategy } from '@books/application/strategies/zip.strategy';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { UserAccessPolicyService } from 'src/users/application/use-cases/user-access-policy.service';
import { DownloadCacheService } from './download-cache.service';
import { DownloadService } from './download.service';

describe('DownloadService', () => {
	let service: DownloadService;
	const cachedFile = jest.fn();
	const canAccessBook = jest.fn();
	const book = {
		id: 'book-1',
		title: 'Book',
		tags: [],
		sensitiveContent: [],
	};
	const chapter = {
		id: 'chapter-1',
		index: 1,
		title: 'One',
		pages: [{ path: 'a.webp' }],
		book,
	};
	const strategy = {
		getExtension: () => 'zip',
		getContentType: () => 'application/zip',
	};

	const downloads = {
		chapter: () =>
			service.downloadChapter(
				'chapter-1',
				{ format: ChapterDownloadFormat.ZIP },
				5,
				'user-1',
			),
		book: () =>
			service.downloadBook(
				'book-1',
				{ format: BookDownloadFormat.IMAGES_ZIP, chapterIds: [] },
				5,
				'user-1',
			),
	};

	beforeEach(async () => {
		jest.resetAllMocks();
		cachedFile.mockResolvedValue({ pipe: jest.fn(), on: jest.fn() });
		const moduleRef = await Test.createTestingModule({
			providers: [
				DownloadService,
				{
					provide: getRepositoryToken(Chapter),
					useValue: {
						findOne: async () => chapter,
						find: async () => [chapter],
					},
				},
				{
					provide: getRepositoryToken(Book),
					useValue: { findOne: async () => book },
				},
				{
					provide: DownloadCacheService,
					useValue: { getStream: cachedFile },
				},
				{ provide: ZipStrategy, useValue: strategy },
				{ provide: PdfStrategy, useValue: strategy },
				{ provide: PdfsZipStrategy, useValue: strategy },
				{
					provide: AppConfigService,
					useValue: { downloadCacheThresholdMB: 1 },
				},
				{
					provide: UserAccessPolicyService,
					useValue: { canAccessBook },
				},
			],
		}).compile();
		service = moduleRef.get(DownloadService);
	});

	describe.each(Object.entries(downloads))('%s', (_kind, download) => {
		// The cache is shared by every user, so it must not be reached first.
		it('refuses a book the user may not access, even with the file cached', async () => {
			canAccessBook.mockResolvedValue(false);

			await expect(download()).rejects.toBeInstanceOf(ForbiddenException);
			expect(canAccessBook).toHaveBeenCalledWith(book, 5, 'user-1');
			expect(cachedFile).not.toHaveBeenCalled();
		});

		it('serves a book the user may access', async () => {
			canAccessBook.mockResolvedValue(true);

			await expect(download()).resolves.toMatchObject({
				contentType: 'application/zip',
			});
		});
	});
});
