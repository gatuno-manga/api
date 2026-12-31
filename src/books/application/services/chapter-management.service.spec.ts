import { I_BOOK_REPOSITORY } from '@books/application/ports/book-repository.interface';
import { I_CHAPTER_REPOSITORY } from '@books/application/ports/chapter-repository.interface';
import { ChapterTextSanitizerService } from '@books/application/services/chapter-text-sanitizer.service';
import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ExportFormat } from '@books/domain/enums/export-format.enum';
import { EmptyChapterTextException } from '@books/domain/exceptions/empty-chapter-text.exception';
import { TypeOrmChapterRepositoryAdapter } from '@books/infrastructure/database/adapters/typeorm-chapter-repository.adapter';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { SanitizeHtmlAdapter } from '@books/infrastructure/sanitizers/sanitize-html.adapter';
import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { I_UNIT_OF_WORK } from 'src/common/application/ports/unit-of-work.interface';
import { DataSource } from 'typeorm';
import { ChapterManagementService } from './chapter-management.service';

describe('ChapterManagementService', () => {
	let service: ChapterManagementService;
	let bookRepository: any;
	let chapterRepository: any;
	let textProcessingQueue: any;
	let dataSource: any;
	let eventEmitter: any;
	let unitOfWork: any;

	const mockBookId = 'book-1';
	const mockChapterId = 'chapter-1';

	beforeEach(async () => {
		bookRepository = {
			findOne: jest.fn(),
			findById: jest.fn(),
			save: jest.fn(),
			touch: jest.fn(),
		};
		chapterRepository = {
			create: jest.fn(),
			save: jest.fn(),
			findOne: jest.fn(),
			updateLocked: jest.fn(),
			saveAll: jest.fn(),
			findByBookId: jest.fn(),
		};
		unitOfWork = {
			runInTransaction: jest.fn((cb) =>
				cb({
					getBookRepository: () => bookRepository,
					getChapterRepository: () => chapterRepository,
				}),
			),
		};
		eventEmitter = {
			emit: jest.fn(),
		};
		textProcessingQueue = {
			add: jest.fn(),
		};
		dataSource = {
			transaction: jest.fn((cb) =>
				cb({
					getRepository: (entity: any) => {
						if (
							entity === Book ||
							(entity && entity.name === 'Book')
						)
							return bookRepository;
						if (
							entity === Chapter ||
							(entity && entity.name === 'Chapter')
						)
							return chapterRepository;
					},
				}),
			),
			createQueryRunner: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				ChapterManagementService,
				{
					provide: ChapterTextSanitizerService,
					useValue: new ChapterTextSanitizerService(
						new SanitizeHtmlAdapter(),
					),
				},
				{
					provide: I_CHAPTER_REPOSITORY,
					useValue: chapterRepository,
				},
				{
					provide: I_BOOK_REPOSITORY,
					useValue: bookRepository,
				},
				{
					provide: I_UNIT_OF_WORK,
					useValue: unitOfWork,
				},
				{
					provide: getQueueToken('text-processing-queue'),
					useValue: textProcessingQueue,
				},
				{
					provide: EventEmitter2,
					useValue: eventEmitter,
				},
				{
					provide: DataSource,
					useValue: dataSource,
				},
			],
		}).compile();

		service = module.get<ChapterManagementService>(
			ChapterManagementService,
		);
	});

	describe('createManualChapterWithContent', () => {
		it('should create a chapter and NOT load/sync book chapters (Fixes bug where relation was lost)', async () => {
			const mockBook = {
				id: mockBookId,
				availableFormats: [],
			};

			const mockChapter = {
				id: mockChapterId,
				title: 'Chapter 1',
				index: 1,
				book: mockBook,
			};

			bookRepository.findById.mockResolvedValue(mockBook);
			chapterRepository.findOne.mockResolvedValue(null);
			chapterRepository.create.mockReturnValue(mockChapter);
			chapterRepository.save.mockResolvedValue(mockChapter);
			bookRepository.save.mockResolvedValue(mockBook);

			const result = await service.createManualChapterWithContent(
				mockBookId,
				{
					title: 'Chapter 1',
					index: 1,
					content: 'Some content',
					format: ContentFormat.MARKDOWN,
				},
			);

			expect(bookRepository.save).toHaveBeenCalled();
			expect((mockBook as any).chapters).toBeUndefined(); // Should not be loaded
			expect(result.book).toBeDefined();
			expect(eventEmitter.emit).toHaveBeenCalledWith(
				'chapter.created',
				expect.anything(),
			);
		});

		it('should throw NotFoundException if book not found', async () => {
			bookRepository.findById.mockResolvedValue(null);

			await expect(
				service.createManualChapterWithContent(mockBookId, {
					title: 'Chapter 1',
					index: 1,
					content: 'Some content',
					format: ContentFormat.MARKDOWN,
				}),
			).rejects.toThrow(NotFoundException);
		});

		it('should throw BadRequestException if index already exists', async () => {
			const mockBook = { id: mockBookId, availableFormats: [] };
			bookRepository.findById.mockResolvedValue(mockBook);
			chapterRepository.findOne.mockResolvedValue({ id: 'existing' });

			await expect(
				service.createManualChapterWithContent(mockBookId, {
					title: 'Chapter 1',
					index: 1,
					content: 'Some content',
					format: ContentFormat.MARKDOWN,
				}),
			).rejects.toThrow(BadRequestException);
		});
	});

	describe('text of a manual chapter', () => {
		beforeEach(() => {
			bookRepository.findById.mockResolvedValue({ id: mockBookId });
			chapterRepository.create.mockImplementation((data: any) => data);
			chapterRepository.save.mockImplementation((data: any) => data);
		});

		it('stores HTML without what the reader would run', async () => {
			const chapter = await service.createChapterManual(mockBookId, {
				content: '<p onclick="x()">A</p><script>x()</script>',
				format: ContentFormat.HTML,
			});

			expect(chapter.content).toBe('<p>A</p>');
		});

		it('stores Markdown as it was sent', async () => {
			const content = '> A & B\n\n<script>1</script>';

			const chapter = await service.createChapterManual(mockBookId, {
				content,
				format: ContentFormat.MARKDOWN,
			});

			expect(chapter.content).toBe(content);
		});

		it('refuses HTML of which nothing is left', async () => {
			await expect(
				service.createChapterManual(mockBookId, {
					content: '<script>x()</script><p>&nbsp;</p>',
					format: ContentFormat.HTML,
				}),
			).rejects.toThrow(EmptyChapterTextException);
			expect(chapterRepository.save).not.toHaveBeenCalled();
		});

		it('accepts a chapter made only of images', async () => {
			const content = '<p><img src="https://cdn.test/a.png" /></p>';

			const chapter = await service.createChapterManual(mockBookId, {
				content,
				format: ContentFormat.HTML,
			});

			expect(chapter.content).toBe(content);
		});
	});

	describe('updateChapter', () => {
		const unsafe = '<p onclick="x()">A &gt; B</p>';
		const safe = '<p>A &gt; B</p>';
		let stored: any;
		// The real adapter: a column it does not write would leave the text
		// with a format it was not sanitized for.
		const chapterTable: any = {
			findOne: jest.fn(
				async ({ relations }: any) =>
					stored && {
						...stored,
						// The driver returns a decimal column as a string.
						index: Number(stored.index).toFixed(5),
						...(relations?.includes('book') && {
							book: { id: mockBookId },
						}),
					},
			),
			update: jest.fn(async (_id: string, change: object) => {
				stored = { ...stored, ...change };
			}),
		};
		chapterTable.manager = {
			transaction: (run: (manager: object) => unknown) =>
				run({ getRepository: () => chapterTable }),
		};

		const useStored = (chapter: object) => {
			stored = { id: mockChapterId, index: 1, ...chapter };
		};
		const written = () => chapterTable.update.mock.calls[0][1];

		beforeEach(() => {
			chapterTable.update.mockClear();
			const adapter = new TypeOrmChapterRepositoryAdapter(chapterTable);
			chapterRepository.updateLocked.mockImplementation(
				adapter.updateLocked.bind(adapter),
			);
		});

		it.each([
			['html', ContentFormat.HTML, undefined, safe, ContentFormat.HTML],
			[
				'markdown',
				ContentFormat.MARKDOWN,
				undefined,
				unsafe,
				ContentFormat.MARKDOWN,
			],
			[
				'markdown, sent as html',
				ContentFormat.MARKDOWN,
				ContentFormat.HTML,
				safe,
				ContentFormat.HTML,
			],
			[
				'html, sent as markdown',
				ContentFormat.HTML,
				ContentFormat.MARKDOWN,
				unsafe,
				ContentFormat.MARKDOWN,
			],
			['no format', null, undefined, unsafe, ContentFormat.MARKDOWN],
		])(
			'writes a text with the format it was treated as: chapter in %s',
			async (_, current, format, content, contentFormat) => {
				useStored({ content: 'old', contentFormat: current });

				await service.updateChapter(mockChapterId, {
					index: 1,
					content: unsafe,
					format,
				});

				expect(written()).toMatchObject({ content, contentFormat });
			},
		);

		it('sanitizes the stored text when only the format becomes html, and mirrors its images', async () => {
			useStored({
				content:
					'<img data-src="https://cdn.test/a.png" onerror="x()">',
				contentFormat: ContentFormat.PLAIN,
			});

			await service.updateChapter(mockChapterId, {
				index: 1,
				format: ContentFormat.HTML,
			});

			expect(written()).toMatchObject({
				content: '<img src="https://cdn.test/a.png" />',
				contentFormat: ContentFormat.HTML,
			});
			expect(textProcessingQueue.add).toHaveBeenCalledWith(
				'process-text',
				expect.objectContaining({
					bookId: mockBookId,
					format: ContentFormat.HTML,
				}),
			);
		});

		// The text was read before: writing it back would undo another edit.
		it('does not write the text when only the title changes', async () => {
			useStored({ content: unsafe, contentFormat: ContentFormat.HTML });

			await service.updateChapter(mockChapterId, {
				index: 1,
				title: 'Fim',
			});

			expect(written()).toEqual({ index: 1, title: 'Fim' });
			expect(textProcessingQueue.add).not.toHaveBeenCalled();
		});

		it('moves the book up in the list ordered by the last update', async () => {
			useStored({});

			await service.updateChapter(mockChapterId, { index: 1 });

			expect(bookRepository.touch).toHaveBeenCalledWith(mockBookId);
		});

		it('answers and announces the index as a number', async () => {
			useStored({});

			const chapter = await service.updateChapter(mockChapterId, {
				index: 1.5,
			});

			expect(chapter.index).toBe(1.5);
			expect(eventEmitter.emit).toHaveBeenCalledWith(
				'chapters.updated',
				expect.objectContaining({ index: 1.5 }),
			);
		});

		it('tells which chapter of the list has nothing left', async () => {
			useStored({ content: 'old', contentFormat: ContentFormat.HTML });

			await expect(
				service.updateChapter(mockChapterId, {
					index: 7,
					content: '<script>x()</script>',
				}),
			).rejects.toThrow('Chapter 7 has no text');
			expect(chapterTable.update).not.toHaveBeenCalled();
		});

		it('answers not found for a chapter that does not exist', async () => {
			stored = null;

			await expect(
				service.updateChapter(mockChapterId, { index: 1, title: 'A' }),
			).rejects.toThrow(NotFoundException);
			expect(eventEmitter.emit).not.toHaveBeenCalled();
		});
	});

	describe('createManualChaptersInBatch', () => {
		it('should process multiple chapters and return results', async () => {
			const mockBook = {
				id: mockBookId,
				availableFormats: [ExportFormat.MARKDOWN],
			};
			bookRepository.findById.mockResolvedValue(mockBook);
			chapterRepository.findOne.mockResolvedValue(null);
			chapterRepository.create.mockImplementation((dto: any) => ({
				id: `ch-${dto.index}`,
				...dto,
			}));
			chapterRepository.save.mockImplementation((ch: any) => ch);

			const items = [
				{
					bookId: mockBookId,
					title: 'Ch 1',
					index: 1,
					content: 'C1',
					format: ContentFormat.MARKDOWN,
				},
				{
					bookId: mockBookId,
					title: 'Ch 2',
					index: 2,
					content: 'C2',
					format: ContentFormat.MARKDOWN,
				},
			];

			const result = await service.createManualChaptersInBatch(items);

			expect(result.total).toBe(2);
			expect(result.success).toBe(2);
			expect(result.results[0].status).toBe('success');
			expect(result.results[1].status).toBe('success');
		});
	});
});
