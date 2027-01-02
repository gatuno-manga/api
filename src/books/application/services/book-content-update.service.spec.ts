import { RedisService } from '@/infrastructure/redis/redis.service';
import { I_BOOK_REPOSITORY } from '@books/application/ports/book-repository.interface';
import { I_CHAPTER_REPOSITORY } from '@books/application/ports/chapter-repository.interface';
import { I_COVER_REPOSITORY } from '@books/application/ports/cover-repository.interface';
import { Book } from '@books/domain/entities/book';
import { Chapter } from '@books/domain/entities/chapter';
import { PublicationStatus } from '@books/domain/enums/publication-status.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { CoverImageService } from '@books/infrastructure/jobs/cover-image.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ClientKafka } from '@nestjs/microservices';
import { Test, TestingModule } from '@nestjs/testing';
import { WebsiteService } from '@websites/application/services/website.service';
import { BookContentUpdateService } from './book-content-update.service';
import { ChapterSourceService } from './chapter-source.service';
import { CoverSelectionService } from './cover-selection.service';
import { ScanGroupService } from './scan-group.service';

describe('BookContentUpdateService', () => {
	let service: BookContentUpdateService;
	let chapterRepository: any;

	const mockBookRepository = {
		findById: jest.fn(),
		save: jest.fn(),
		update: jest.fn(),
	};

	const mockChapterRepository = {
		findByBookId: jest.fn(),
		create: jest.fn(),
		saveAll: jest.fn(),
	};

	const mockCoverRepository = {
		save: jest.fn(),
		update: jest.fn(),
	};

	const mockScraperClient = {
		connect: jest.fn(),
		emit: jest.fn(),
	};

	const mockWebsiteService = {
		getByUrl: jest.fn(),
	};

	const mockEventEmitter = {
		emit: jest.fn(),
	};

	const mockCoverImageService = {
		addCoverToQueue: jest.fn(),
	};

	const mockScanGroupService = { creditChapters: jest.fn() };
	const mockCoverSelectionService = { selectPreferred: jest.fn() };
	const mockChapterSourceService = {
		findByBookId: jest.fn(),
		forget: jest.fn(),
		keepListed: jest.fn(),
	};

	const mockRedisService = {
		getClient: jest.fn().mockReturnValue({
			set: jest.fn(),
			del: jest.fn(),
		}),
	};

	beforeEach(async () => {
		jest.clearAllMocks();
		mockChapterSourceService.findByBookId.mockResolvedValue([]);
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				BookContentUpdateService,
				{ provide: I_BOOK_REPOSITORY, useValue: mockBookRepository },
				{
					provide: I_CHAPTER_REPOSITORY,
					useValue: mockChapterRepository,
				},
				{ provide: I_COVER_REPOSITORY, useValue: mockCoverRepository },
				{ provide: 'SCRAPER_SERVICE', useValue: mockScraperClient },
				{ provide: WebsiteService, useValue: mockWebsiteService },
				{ provide: EventEmitter2, useValue: mockEventEmitter },
				{ provide: CoverImageService, useValue: mockCoverImageService },
				{ provide: RedisService, useValue: mockRedisService },
				{ provide: ScanGroupService, useValue: mockScanGroupService },
				{
					provide: CoverSelectionService,
					useValue: mockCoverSelectionService,
				},
				{
					provide: ChapterSourceService,
					useValue: mockChapterSourceService,
				},
			],
		}).compile();

		service = module.get<BookContentUpdateService>(
			BookContentUpdateService,
		);
		chapterRepository = module.get(I_CHAPTER_REPOSITORY);
	});

	it('should be defined', () => {
		expect(service).toBeDefined();
	});

	describe('syncChapters', () => {
		it('should skip chapters with duplicate indexes', async () => {
			const book = {
				id: 'book-1',
				title: 'Test Book',
				chapters: [
					{
						id: 'ch-1',
						index: 1,
						originalUrl: 'http://example.com/ch1',
					},
				] as any[],
			} as Book;

			const scrapedChapters = [
				{
					title: 'Chapter 1 (Duplicate Index)',
					url: 'http://example.com/ch1-new',
					index: 1,
				},
				{
					title: 'Chapter 2 (New)',
					url: 'http://example.com/ch2',
					index: 2,
				},
			];

			mockChapterRepository.findByBookId.mockResolvedValue([
				{ id: 'ch-1', index: 1, originalUrl: 'http://example.com/ch1' },
			]);

			mockChapterRepository.create.mockImplementation((dto) => dto);
			mockChapterRepository.saveAll.mockImplementation((entities) =>
				Promise.resolve(entities),
			);

			const result = await service.syncChapters(book, scrapedChapters);

			// Should only create Chapter 2
			expect(result).toHaveLength(1);
			expect(result[0].index).toBe(2);
			expect(result[0].title).toBe('Chapter 2 (New)');

			expect(mockChapterRepository.create).toHaveBeenCalledTimes(1);
			expect(mockChapterRepository.create).toHaveBeenCalledWith(
				expect.objectContaining({
					index: 2,
					title: 'Chapter 2 (New)',
				}),
			);
		});

		it('keeps the page of another website as an alternative of the chapter it has in common', async () => {
			const scanGroups = [{ name: 'Beta' }];
			mockChapterRepository.findByBookId.mockResolvedValue([
				{
					id: 'ch-1',
					index: '1.00000',
					languageCode: 'pt-BR',
					originalUrl: 'http://a.com/1',
				},
			]);

			await service.syncChapters(
				{ id: 'book-1', chapters: [] as Chapter[] } as Book,
				[
					{
						url: 'http://b.com/1/',
						index: 1,
						languageCode: 'pt-BR',
						scanGroups,
					},
				],
			);

			expect(mockChapterSourceService.keepListed).toHaveBeenCalledWith([
				{
					chapterId: 'ch-1',
					url: 'http://b.com/1',
					listedIndex: 1,
					scanGroups,
				},
			]);
		});

		// Its website may correct the index once another page is the source.
		it.each([
			['the index that the website gave', '7', [7]],
			['no index that the website did not give', undefined, []],
		])(
			'keeps for the page of a new chapter %s',
			async (_case, index, kept) => {
				mockChapterRepository.findByBookId.mockResolvedValue([]);
				mockChapterRepository.create.mockImplementation((dto) => dto);
				mockChapterRepository.saveAll.mockImplementation(
					async (entities) =>
						entities.map((entity: Chapter) => ({
							...entity,
							id: 'ch-7',
						})),
				);

				await service.syncChapters(
					{ id: 'book-1', chapters: [] as Chapter[] } as Book,
					[
						{
							url: 'http://a.com/7/',
							index: index as unknown as number,
						},
					],
				);

				expect(
					mockChapterSourceService.keepListed,
				).toHaveBeenCalledWith(
					kept.map((listedIndex) => ({
						chapterId: 'ch-7',
						url: 'http://a.com/7',
						listedIndex,
						scanGroups: null,
					})),
				);
			},
		);

		it.each([
			['without an index', 10, undefined],
			// An administrator may have changed the index of the chapter since.
			['with the index of the list', 10, '10'],
			['that the chapter left', null, 11],
		])(
			'does not create a second chapter from an alternative page %s',
			async (_case, listedIndex, index) => {
				mockChapterSourceService.findByBookId.mockResolvedValue([
					// A page that a chapter left keeps the form that it had there.
					{ id: 's1', url: 'http://www.b.com/x/', listedIndex },
				]);
				mockChapterRepository.findByBookId.mockResolvedValue([]);

				const created = await service.syncChapters(
					{ id: 'book-1', chapters: [] as Chapter[] } as Book,
					[{ url: 'http://b.com/x', index: index as number }],
				);

				expect(created).toEqual([]);
				expect(mockChapterSourceService.forget).toHaveBeenCalledWith(
					[],
				);
			},
		);

		it('keeps a page that a website lists for two chapters as a source of both', async () => {
			mockChapterSourceService.findByBookId.mockResolvedValue([
				{ id: 's1', url: 'http://b.com/1-2', listedIndex: 1 },
				{ id: 's2', url: 'http://b.com/1-2', listedIndex: 2 },
			]);

			await service.syncChapters(
				{ id: 'book-1', chapters: [] as Chapter[] } as Book,
				[
					{ url: 'http://b.com/1-2', index: 1 },
					{ url: 'http://b.com/1-2', index: 2 },
				],
			);

			expect(mockChapterSourceService.forget).toHaveBeenCalledWith([]);
		});

		// The page would otherwise stay as a source of the wrong chapter.
		it('creates the chapter of an alternative page whose website corrected the index', async () => {
			const source = {
				id: 's1',
				url: 'http://www.b.com/x/',
				listedIndex: 10,
			};
			mockChapterSourceService.findByBookId.mockResolvedValue([source]);
			mockChapterRepository.findByBookId.mockResolvedValue([]);
			mockChapterRepository.create.mockImplementation((dto) => dto);
			mockChapterRepository.saveAll.mockImplementation(
				async (entities) => entities,
			);

			const created = await service.syncChapters(
				{
					id: 'book-1',
					chapters: [
						{
							id: 'c10',
							index: 10,
							originalUrl: 'http://a.com/10',
						},
					],
				} as Book,
				[{ url: 'http://b.com/x', index: 11 }],
			);

			expect(mockChapterSourceService.forget).toHaveBeenCalledWith([
				source,
			]);
			expect(created.map(({ index }) => index)).toEqual([11]);
		});

		// Without the row, nothing would tell later that the index was corrected.
		it('keeps the source that a chapter uses when its website corrects the index', async () => {
			mockChapterSourceService.findByBookId.mockResolvedValue([
				{ id: 's1', url: 'http://www.b.com/x/', listedIndex: 10 },
			]);

			const created = await service.syncChapters(
				{
					id: 'book-1',
					chapters: [
						{
							id: 'c10',
							index: 10,
							originalUrl: 'http://www.b.com/x/',
						},
					],
				} as Book,
				[{ url: 'http://b.com/x', index: 11 }],
			);

			expect(mockChapterSourceService.forget).toHaveBeenCalledWith([]);
			expect(created).toEqual([]);
		});

		// The database allows one chapter per index and language, and one conflict
		// would lose every new chapter of the update.
		it('skips an index that another scan group already fills in a language other than the default', async () => {
			const book = {
				id: 'book-1',
				chapters: [
					{
						id: 'ch-1',
						index: '1.00000',
						languageCode: 'en-US',
						originalUrl: 'http://example.com/alfa/1',
					},
				] as any[],
			} as Book;
			mockChapterRepository.findByBookId.mockResolvedValue([]);
			mockChapterRepository.create.mockImplementation((dto) => dto);
			mockChapterRepository.saveAll.mockImplementation(
				async (entities) => entities,
			);

			const result = await service.syncChapters(book, [
				{
					url: 'http://example.com/beta/1',
					index: 1,
					languageCode: 'en-US',
				},
				{
					url: 'http://example.com/beta/2',
					index: 2,
					languageCode: 'en-US',
				},
			]);

			expect(result.map((chapter) => chapter.index)).toEqual([2]);
		});

		it('should skip chapters with duplicate URLs', async () => {
			const book = {
				id: 'book-1',
				title: 'Test Book',
				chapters: [
					{
						id: 'ch-1',
						index: 1,
						originalUrl: 'http://example.com/ch1',
					},
				] as any[],
			} as Book;

			const scrapedChapters = [
				{
					title: 'Chapter 1 (Duplicate URL)',
					url: 'http://example.com/ch1',
					index: 2,
				},
			];

			const result = await service.syncChapters(book, scrapedChapters);

			expect(result).toHaveLength(0);
			expect(mockChapterRepository.create).not.toHaveBeenCalled();
		});

		it('should skip chapters with trailing slashes in URLs', async () => {
			const book = {
				id: 'book-1',
				title: 'Test Book',
				chapters: [
					{
						id: 'ch-1',
						index: 1,
						originalUrl: 'http://example.com/ch1',
					},
				] as any[],
			} as Book;

			const scrapedChapters = [
				{
					title: 'Chapter 1 (Trailing Slash)',
					url: 'http://example.com/ch1/',
					index: 1,
				},
			];

			const result = await service.syncChapters(book, scrapedChapters);

			expect(result).toHaveLength(0);
			expect(mockChapterRepository.create).not.toHaveBeenCalled();
		});

		it('should handle string indices and skip duplicates', async () => {
			const book = {
				id: 'book-1',
				title: 'Test Book',
				chapters: [
					{
						id: 'ch-1',
						index: 1,
						originalUrl: 'http://example.com/ch1',
					},
				] as any[],
			} as Book;

			const scrapedChapters = [
				{
					title: 'Chapter 1 (String Index)',
					url: 'http://example.com/ch1-new',
					index: '1' as any,
				},
			];

			mockChapterRepository.findByBookId.mockResolvedValue([
				{ id: 'ch-1', index: 1, originalUrl: 'http://example.com/ch1' },
			]);

			const result = await service.syncChapters(book, scrapedChapters);

			expect(result).toHaveLength(0);
			expect(mockChapterRepository.create).not.toHaveBeenCalled();
		});

		it('should generate next available integer index if index is not provided', async () => {
			const book = {
				id: 'book-1',
				title: 'Test Book',
				chapters: [
					{
						id: 'ch-1',
						index: 1,
						originalUrl: 'http://example.com/ch1',
					},
				] as any[],
			} as Book;

			const scrapedChapters = [
				{
					title: 'Chapter 2 (No Index Provided)',
					url: 'http://example.com/ch2',
				},
			];

			mockChapterRepository.findByBookId.mockResolvedValue([
				{ id: 'ch-1', index: 1, originalUrl: 'http://example.com/ch1' },
			]);

			mockChapterRepository.create.mockImplementation((dto) => dto);
			mockChapterRepository.saveAll.mockImplementation((entities) =>
				Promise.resolve(entities),
			);

			const result = await service.syncChapters(book, scrapedChapters);

			expect(result).toHaveLength(1);
			expect(result[0].index).toBe(2);
		});
	});

	it('credits the scan groups of an update once its chapters are saved', async () => {
		mockBookRepository.findById.mockResolvedValue({
			id: 'book-1',
			chapters: [],
			covers: [],
		});
		mockChapterRepository.findByBookId.mockResolvedValue([]);
		mockChapterRepository.create.mockImplementation((dto) => dto);
		mockChapterRepository.saveAll.mockImplementation(
			async (entities) => entities,
		);
		const chapters = [
			{
				url: 'http://example.com/1',
				index: 1,
				scanGroups: [{ name: 'Alfa' }],
			},
		];

		await service.addScrapedChapters('book-1', chapters, []);

		expect(mockScanGroupService.creditChapters).toHaveBeenCalledWith(
			'book-1',
			chapters,
		);
		expect(
			mockChapterRepository.saveAll.mock.invocationCallOrder[0],
		).toBeLessThan(
			mockScanGroupService.creditChapters.mock.invocationCallOrder[0],
		);
	});

	it('downloads a cover with the page that listed it, not the first page of the book', async () => {
		mockBookRepository.findById.mockResolvedValue({
			id: 'book-1',
			originalUrl: ['https://a.test/manga', 'https://b.test/manga'],
			chapters: [],
			covers: [],
		});
		mockCoverRepository.save.mockImplementation(async (cover) => cover);

		await service.addScrapedChapters(
			'book-1',
			[],
			[
				{ url: 'https://cdn.test/cover.jpg' },
				{ url: 'https://cdn.test/second.jpg' },
			],
			'https://b.test/manga',
		);

		const saved = mockCoverRepository.save.mock.calls.map(
			([{ sourceUrl, selected, autoSelected }]) => ({
				sourceUrl,
				selected,
				autoSelected,
			}),
		);
		expect(saved).toEqual([
			{
				sourceUrl: 'https://b.test/manga',
				selected: true,
				autoSelected: true,
			},
			{
				sourceUrl: 'https://b.test/manga',
				selected: false,
				autoSelected: false,
			},
		]);
		expect(mockCoverImageService.addCoverToQueue).toHaveBeenCalledWith(
			'book-1',
			'https://b.test/manga',
			[expect.objectContaining({ url: 'https://cdn.test/cover.jpg' })],
		);
	});

	// A new priority of a website reaches the covers that are already stored.
	it('chooses the cover at each update, even without new covers', async () => {
		mockBookRepository.findById.mockResolvedValue({
			id: 'book-1',
			chapters: [],
			covers: [],
		});

		await service.addScrapedChapters('book-1', [], []);

		expect(mockCoverSelectionService.selectPreferred).toHaveBeenCalledWith(
			'book-1',
		);
	});

	it('learns the page of a cover that is older than this information', async () => {
		mockBookRepository.findById.mockResolvedValue({
			id: 'book-1',
			originalUrl: ['https://a.test/manga', 'https://b.test/manga'],
			chapters: [],
			covers: [
				{
					id: 'old',
					originalUrl: 'https://www.cdn.test/cover.jpg',
					sourceUrl: null,
				},
			],
		});

		await service.addScrapedChapters(
			'book-1',
			[],
			[{ url: 'https://cdn.test/cover.jpg' }],
			'https://b.test/manga',
		);

		expect(mockCoverRepository.update).toHaveBeenCalledWith(
			{ id: 'old' },
			{ sourceUrl: 'https://b.test/manga' },
		);
	});

	// The priority and the settings would change with the last website to answer.
	it('keeps the page of a cover that another website also lists', async () => {
		mockBookRepository.findById.mockResolvedValue({
			id: 'book-1',
			chapters: [],
			covers: [
				{
					id: 'known',
					originalUrl: 'https://cdn.test/cover.jpg',
					sourceUrl: 'https://a.test/manga',
				},
			],
		});

		await service.addScrapedChapters(
			'book-1',
			[],
			[{ url: 'https://cdn.test/cover.jpg' }],
			'https://b.test/manga',
		);

		expect(mockCoverRepository.update).not.toHaveBeenCalled();
	});

	describe('scheduleNextScrape', () => {
		let originalMathRandom: () => number;

		beforeAll(() => {
			jest.useFakeTimers();
			// Mock system time to a known value
			jest.setSystemTime(new Date('2026-07-13T12:00:00.000Z'));

			originalMathRandom = Math.random;
			// Mock Math.random to return 0.5 so randomHour = 12, randomMinute = 30
			Math.random = jest.fn(() => 0.5);
		});

		afterAll(() => {
			jest.useRealTimers();
			Math.random = originalMathRandom;
		});

		afterEach(() => {
			jest.clearAllMocks();
		});

		it('should schedule next scrape to 3 days for ONGOING book with recent chapters (<= 30 days)', async () => {
			const book = {
				id: 'book-1',
				publicationStatus: PublicationStatus.ONGOING,
				lastChapterAddedAt: new Date(
					Date.now() - 3 * 24 * 60 * 60 * 1000,
				), // 3 days ago
				autoUpdate: true,
			} as Book;

			await (service as any).scheduleNextScrape(book);

			expect(mockBookRepository.update).toHaveBeenCalledTimes(1);
			const updateArgs = mockBookRepository.update.mock.calls[0][1];
			expect(updateArgs.autoUpdate).toBe(true);

			const nextScrapeAt: Date = updateArgs.nextScrapeAt;
			// Current date is 13, + 3 days = 16
			expect(nextScrapeAt.getDate()).toBe(16);
			// Jitter applied
			expect(nextScrapeAt.getHours()).toBe(12);
			expect(nextScrapeAt.getMinutes()).toBe(30);
		});

		it('should schedule next scrape to 7 days for ONGOING book with old chapters (> 30 days)', async () => {
			const book = {
				id: 'book-1',
				publicationStatus: PublicationStatus.ONGOING,
				lastChapterAddedAt: new Date(
					Date.now() - 35 * 24 * 60 * 60 * 1000,
				), // 35 days ago
				autoUpdate: true,
			} as Book;

			await (service as any).scheduleNextScrape(book);

			expect(mockBookRepository.update).toHaveBeenCalledTimes(1);
			const updateArgs = mockBookRepository.update.mock.calls[0][1];

			const nextScrapeAt: Date = updateArgs.nextScrapeAt;
			// Current date is 13, + 7 days = 20
			expect(nextScrapeAt.getDate()).toBe(20);
			expect(nextScrapeAt.getHours()).toBe(12);
		});

		it('should schedule next scrape to 1 month for COMPLETED book (check count < 3)', async () => {
			const book = {
				id: 'book-1',
				publicationStatus: PublicationStatus.COMPLETED,
				completedCheckCount: 1,
				autoUpdate: true,
			} as Book;

			await (service as any).scheduleNextScrape(book);

			expect(mockBookRepository.update).toHaveBeenCalledTimes(1);
			const updateArgs = mockBookRepository.update.mock.calls[0][1];
			expect(updateArgs.completedCheckCount).toBe(2);

			const nextScrapeAt: Date = updateArgs.nextScrapeAt;
			// July (6) + 1 month = August (7)
			expect(nextScrapeAt.getMonth()).toBe(7);
			expect(nextScrapeAt.getDate()).toBe(13);
		});

		it('should schedule next scrape to 3 months for CANCELLED book (check count between 3 and 5)', async () => {
			const book = {
				id: 'book-1',
				publicationStatus: PublicationStatus.CANCELLED,
				completedCheckCount: 4,
				autoUpdate: true,
			} as Book;

			await (service as any).scheduleNextScrape(book);

			expect(mockBookRepository.update).toHaveBeenCalledTimes(1);
			const updateArgs = mockBookRepository.update.mock.calls[0][1];
			expect(updateArgs.completedCheckCount).toBe(5);

			const nextScrapeAt: Date = updateArgs.nextScrapeAt;
			// July (6) + 3 months = October (9)
			expect(nextScrapeAt.getMonth()).toBe(9);
			expect(nextScrapeAt.getDate()).toBe(13);
		});

		it('should stop auto update for COMPLETED book after 6 checks', async () => {
			const book = {
				id: 'book-1',
				publicationStatus: PublicationStatus.COMPLETED,
				completedCheckCount: 6,
				autoUpdate: true,
			} as Book;

			await (service as any).scheduleNextScrape(book);

			expect(mockBookRepository.update).toHaveBeenCalledTimes(1);
			const updateArgs = mockBookRepository.update.mock.calls[0][1];
			expect(updateArgs.completedCheckCount).toBe(7);
			expect(updateArgs.autoUpdate).toBe(false);
			expect(updateArgs.nextScrapeAt).toBeNull();
		});
	});
});
