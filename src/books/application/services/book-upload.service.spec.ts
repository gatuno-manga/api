import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { getToken } from '@willsoto/nestjs-prometheus';

import { I_BOOK_REPOSITORY } from '@books/application/ports/book-repository.interface';
import { I_CHAPTER_REPOSITORY } from '@books/application/ports/chapter-repository.interface';
import { I_COVER_REPOSITORY } from '@books/application/ports/cover-repository.interface';
import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { ChapterTextSanitizerService } from '@books/application/services/chapter-text-sanitizer.service';
import { BookEvents } from '@books/domain/constants/events.constant';
import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { EmptyChapterTextException } from '@books/domain/exceptions/empty-chapter-text.exception';
import { SanitizeHtmlAdapter } from '@books/infrastructure/sanitizers/sanitize-html.adapter';
import { CustomLogger } from 'src/custom.logger';
import { FilesService } from 'src/files/application/services/files.service';
import { BookUploadService } from './book-upload.service';

// Mock util
jest.mock('src/common/utils/image.utils', () => ({
	getImageDimensions: jest
		.fn()
		.mockResolvedValue({ width: 100, height: 100 }),
}));

// Mock p-limit because it is an ESM module and breaks Jest
jest.mock('p-limit', () => () => (fn: any) => fn());

describe('BookUploadService', () => {
	let service: BookUploadService;
	let bookRepository: any;
	let coverRepository: any;
	let pageRepository: any;
	let chapterRepository: any;
	let filesService: any;
	let eventEmitter: any;
	let logger: any;
	let counterMock: any;
	let histogramMock: any;

	beforeEach(async () => {
		bookRepository = {
			findById: jest.fn(),
			touch: jest.fn(),
		};

		coverRepository = {
			findById: jest.fn(),
			create: jest
				.fn()
				.mockImplementation((dto) => ({ id: 'cover-id', ...dto })),
			save: jest
				.fn()
				.mockImplementation((cover) => Promise.resolve(cover)),
			saveAll: jest
				.fn()
				.mockImplementation((covers) => Promise.resolve(covers)),
		};

		pageRepository = {
			create: jest
				.fn()
				.mockImplementation((dto) => ({ id: 'page-id', ...dto })),
			saveAll: jest
				.fn()
				.mockImplementation((pages) => Promise.resolve(pages)),
		};

		chapterRepository = {
			findById: jest.fn(),
			update: jest.fn(),
			updateLocked: jest.fn(async (id, change) => ({
				id,
				...change(),
				updatedAt: 'after the write',
			})),
			save: jest
				.fn()
				.mockImplementation((chapter) => Promise.resolve(chapter)),
		};

		filesService = {
			saveBufferFile: jest.fn().mockResolvedValue('path/to/file.jpg'),
			deleteFile: jest.fn().mockResolvedValue(undefined),
		};

		eventEmitter = {
			emit: jest.fn(),
		};

		logger = {
			setContext: jest.fn(),
			log: jest.fn(),
			warn: jest.fn(),
			error: jest.fn(),
			logFileUpload: jest.fn(),
			logPerformance: jest.fn(),
			logChapterProcessing: jest.fn(),
		};

		counterMock = {
			inc: jest.fn(),
		};

		histogramMock = {
			observe: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				BookUploadService,
				{
					provide: ChapterTextSanitizerService,
					useValue: new ChapterTextSanitizerService(
						new SanitizeHtmlAdapter(),
					),
				},
				{ provide: I_BOOK_REPOSITORY, useValue: bookRepository },
				{ provide: I_COVER_REPOSITORY, useValue: coverRepository },
				{ provide: I_PAGE_REPOSITORY, useValue: pageRepository },
				{ provide: I_CHAPTER_REPOSITORY, useValue: chapterRepository },
				{ provide: FilesService, useValue: filesService },
				{ provide: EventEmitter2, useValue: eventEmitter },
				{ provide: CustomLogger, useValue: logger },
				{
					provide: getToken('file_uploads_total'),
					useValue: counterMock,
				},
				{
					provide: getToken('file_upload_size_bytes'),
					useValue: histogramMock,
				},
				{
					provide: getToken('file_upload_duration_seconds'),
					useValue: histogramMock,
				},
			],
		}).compile();

		service = module.get<BookUploadService>(BookUploadService);
	});

	it('should be defined', () => {
		expect(service).toBeDefined();
	});

	describe('uploadCover', () => {
		it('should upload a cover successfully', async () => {
			// Arrange
			const bookId = 'book-1';
			const fileMock = {
				originalname: 'cover.jpg',
				mimetype: 'image/jpeg',
				size: 1024,
				buffer: Buffer.from('test'),
			} as any;
			const bookMock = { id: bookId, title: 'Test Book', covers: [] };
			bookRepository.findById.mockResolvedValue(bookMock);

			// Act
			const result = await service.uploadCover(bookId, fileMock);

			// Assert
			expect(bookRepository.findById).toHaveBeenCalledWith(bookId, [
				'covers',
			]);
			expect(filesService.saveBufferFile).toHaveBeenCalled();
			expect(coverRepository.create).toHaveBeenCalledWith(
				expect.objectContaining({
					title: 'cover.jpg',
					url: 'path/to/file.jpg',
					book: bookMock,
				}),
			);
			expect(coverRepository.save).toHaveBeenCalled();
			expect(eventEmitter.emit).toHaveBeenCalledWith(
				BookEvents.COVER_UPLOADED,
				expect.any(Object),
			);
			expect(result.url).toBe('path/to/file.jpg');
		});

		it('should throw NotFoundException if book does not exist', async () => {
			// Arrange
			const fileMock = {
				originalname: 'cover.jpg',
				mimetype: 'image/jpeg',
				size: 1024,
				buffer: Buffer.from('test'),
			} as any;
			bookRepository.findById.mockResolvedValue(null);

			// Act & Assert
			await expect(
				service.uploadCover('book-1', fileMock),
			).rejects.toThrow(NotFoundException);
		});

		it('should throw BadRequestException if file is not an image', async () => {
			// Arrange
			const bookId = 'book-1';
			const fileMock = {
				originalname: 'cover.pdf',
				mimetype: 'application/pdf',
				size: 1024,
				buffer: Buffer.from('test'),
			} as any;
			bookRepository.findById.mockResolvedValue({
				id: bookId,
				covers: [],
			});

			// Act & Assert
			await expect(service.uploadCover(bookId, fileMock)).rejects.toThrow(
				BadRequestException,
			);
		});
	});

	// Without it, the next update would show the cover of the preferred website.
	it('makes an image uploaded over the shown cover the choice of a person', async () => {
		const file = {
			originalname: 'cover.jpg',
			mimetype: 'image/jpeg',
			size: 1024,
			buffer: Buffer.from('test'),
		} as Express.Multer.File;
		coverRepository.findById.mockResolvedValue({
			id: 'cover-1',
			book: { id: 'book-1' },
			selected: true,
			autoSelected: true,
		});

		await service.replaceCoverImage('book-1', 'cover-1', file);

		expect(coverRepository.save).toHaveBeenCalledWith(
			expect.objectContaining({ selected: true, autoSelected: false }),
		);
	});

	describe('uploadChapterPages', () => {
		it('should upload chapter pages successfully', async () => {
			// Arrange
			const chapterId = 'chapter-1';
			const files = [
				{
					originalname: '1.jpg',
					mimetype: 'image/jpeg',
					size: 1024,
					buffer: Buffer.from('test1'),
				} as any,
			];
			const indices = [1];
			const chapterMock = {
				id: chapterId,
				pages: [],
				book: { id: 'book-1' },
			};
			chapterRepository.findById.mockResolvedValue(chapterMock);

			// Act
			const result = await service.uploadChapterPages(
				chapterId,
				files,
				indices,
			);

			// Assert
			expect(chapterRepository.findById).toHaveBeenCalledWith(chapterId, [
				'pages',
				'book',
			]);
			expect(pageRepository.create).toHaveBeenCalled();
			expect(pageRepository.saveAll).toHaveBeenCalled();
			expect(chapterRepository.update).toHaveBeenCalledWith(chapterId, {
				manualPages: true,
			});
			expect(eventEmitter.emit).toHaveBeenCalledWith(
				BookEvents.PAGES_UPLOADED,
				expect.any(Object),
			);
			expect(result).toBeDefined();
		});

		it('should throw BadRequestException if lengths do not match', async () => {
			// Arrange
			const files = [{} as any];
			const indices = [1, 2];

			// Act & Assert
			await expect(
				service.uploadChapterPages('chapter-1', files, indices),
			).rejects.toThrow(BadRequestException);
		});
	});

	describe('uploadChapterTextContent', () => {
		it('should upload text content successfully', async () => {
			// Arrange
			const chapterId = 'chapter-1';
			const dto = {
				format: ContentFormat.HTML,
				content: '<p onclick="x()">test</p>',
			};
			const chapterMock = {
				id: chapterId,
				book: { id: 'book-1' },
				documentPath: null,
			};
			chapterRepository.findById.mockResolvedValue(chapterMock);

			// Act
			const result = await service.uploadChapterTextContent(
				chapterId,
				dto,
			);

			// Assert
			expect(chapterRepository.findById).toHaveBeenCalledWith(chapterId, [
				'book',
			]);
			expect(result).toEqual({
				id: chapterId,
				contentType: ContentType.TEXT,
				content: '<p>test</p>',
				contentFormat: ContentFormat.HTML,
				// The scraper would replace a text that has a status.
				scrapingStatus: null,
				documentPath: null,
				documentFormat: null,
				// Without it, a client that keeps the chapter misses the change.
				updatedAt: 'after the write',
			});
			// The book list can be ordered by the last update.
			expect(bookRepository.touch).toHaveBeenCalledWith('book-1');
		});

		it('should delete previous document if it exists', async () => {
			// Arrange
			const chapterId = 'chapter-1';
			const dto = { format: ContentFormat.HTML, content: '<p>test</p>' };
			const chapterMock = {
				id: chapterId,
				book: { id: 'book-1' },
				documentPath: 'old/doc.pdf',
			};
			chapterRepository.findById.mockResolvedValue(chapterMock);

			// Act
			await service.uploadChapterTextContent(chapterId, dto);

			// Assert
			expect(filesService.deleteFile).toHaveBeenCalledWith(
				'old/doc.pdf',
				expect.any(String),
			);
		});

		it('answers not found for a chapter deleted during the upload', async () => {
			chapterRepository.findById.mockResolvedValue({
				id: 'chapter-1',
				book: { id: 'book-1' },
			});
			chapterRepository.updateLocked.mockResolvedValue(null);

			await expect(
				service.uploadChapterTextContent('chapter-1', {
					format: ContentFormat.PLAIN,
					content: 'A',
				}),
			).rejects.toThrow(NotFoundException);
			expect(eventEmitter.emit).not.toHaveBeenCalled();
		});

		it('keeps the previous document when nothing is left of the text', async () => {
			chapterRepository.findById.mockResolvedValue({
				id: 'chapter-1',
				book: { id: 'book-1' },
				documentPath: 'old/doc.pdf',
			});

			await expect(
				service.uploadChapterTextContent('chapter-1', {
					format: ContentFormat.HTML,
					content: '<script>x()</script>',
				}),
			).rejects.toThrow(EmptyChapterTextException);

			expect(filesService.deleteFile).not.toHaveBeenCalled();
			expect(chapterRepository.updateLocked).not.toHaveBeenCalled();
		});
	});
});
