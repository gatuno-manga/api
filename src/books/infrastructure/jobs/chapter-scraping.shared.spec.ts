import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { ChapterSourceService } from '@books/application/services/chapter-source.service';
import { BookEvents } from '@books/domain/constants/events.constant';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RedisService } from '@src/infrastructure/redis/redis.service';
import { WebsiteService } from '@src/websites/application/services/website.service';
import { of, throwError } from 'rxjs';
import { ChapterScrapingSharedService } from './chapter-scraping.shared';

describe('ChapterScrapingSharedService.finalizeChapterScraping', () => {
	const scrapedPaths = ['processing/a.jpg', 'processing/b.jpg'];
	const tallResult = {
		path: 'ab/a_part1.webp',
		metadata: { width: 800, height: 10000 },
		parts: [
			{
				path: 'ab/a_part1.webp',
				metadata: { width: 800, height: 10000 },
			},
			{ path: 'ab/a_part2.webp', metadata: { width: 800, height: 500 } },
		],
	};
	const cache = new Map<string, string>();
	const pageRepository = {
		replaceChapterPages: jest.fn(),
		updateBatch: jest.fn(),
	};
	const saveChapter = jest.fn();
	const eventEmitter = { emit: jest.fn() };
	const chapterSourceService = {
		useBestSource: jest.fn(),
		markFailed: jest.fn(),
		clearFailures: jest.fn(),
	};
	let service: ChapterScrapingSharedService;

	beforeEach(async () => {
		cache.clear();
		pageRepository.replaceChapterPages.mockReset();
		pageRepository.updateBatch.mockReset();
		eventEmitter.emit.mockReset();
		saveChapter.mockReset();
		jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});

		const redisClient = {
			get: jest.fn(async (key: string) => cache.get(key) ?? null),
			del: jest.fn(async (key: string) => cache.delete(key)),
		};
		const module = await Test.createTestingModule({
			providers: [
				ChapterScrapingSharedService,
				{ provide: I_PAGE_REPOSITORY, useValue: pageRepository },
				{
					provide: getRepositoryToken(Chapter),
					useValue: {
						findOne: jest.fn().mockResolvedValue({
							id: 'chapter-1',
							manualPages: true,
							book: { id: 'book-1' },
						}),
						save: saveChapter,
					},
				},
				{ provide: 'SCRAPER_SERVICE', useValue: {} },
				{ provide: WebsiteService, useValue: {} },
				{
					provide: RedisService,
					useValue: { getClient: () => redisClient },
				},
				{ provide: EventEmitter2, useValue: eventEmitter },
				{
					provide: ChapterSourceService,
					useValue: chapterSourceService,
				},
			],
		}).compile();
		service = module.get(ChapterScrapingSharedService);
	});

	it('stores each part of an already processed tall image as a page of its own, in order', async () => {
		cache.set(
			'pending_optimization:processing/a.jpg',
			JSON.stringify(tallResult),
		);

		await service.finalizeChapterScraping('chapter-1', scrapedPaths);

		expect(pageRepository.replaceChapterPages).toHaveBeenCalledWith(
			'chapter-1',
			[...tallResult.parts, { path: 'processing/b.jpg' }],
		);
		expect(eventEmitter.emit).toHaveBeenCalledWith(
			BookEvents.SCRAPING_COMPLETED,
			expect.objectContaining({ pagesCount: 3 }),
		);
	});

	// The chapter was read before its pages were replaced, which also clears the
	// mark of pages sent by hand.
	it('writes only the result of the scrape on the chapter', async () => {
		await service.finalizeChapterScraping('chapter-1', scrapedPaths);

		expect(saveChapter).toHaveBeenCalledWith({
			id: 'chapter-1',
			book: { id: 'book-1' },
			scrapingStatus: ScrapingStatus.READY,
			retries: 0,
			failureReportedAt: null,
		});
	});

	// Otherwise the next failure would skip a website that works again.
	it('forgets the failures of the websites once the chapter is stored', async () => {
		await service.finalizeChapterScraping('chapter-1', scrapedPaths);

		expect(chapterSourceService.clearFailures).toHaveBeenCalledWith(
			'chapter-1',
		);
	});

	it('applies a result that arrives while the pages are being stored', async () => {
		pageRepository.replaceChapterPages.mockImplementation(async () => {
			cache.set(
				'pending_optimization:processing/a.jpg',
				JSON.stringify(tallResult),
			);
		});

		await service.finalizeChapterScraping('chapter-1', scrapedPaths);

		expect(pageRepository.updateBatch).toHaveBeenCalledWith([
			{
				oldPath: 'processing/a.jpg',
				newPath: 'ab/a_part1.webp',
				metadata: tallResult.metadata,
				parts: tallResult.parts,
			},
		]);
	});
});

describe('ChapterScrapingSharedService.requestScrapingViaGo', () => {
	const chapterRepository = { update: jest.fn(), findOne: jest.fn() };
	const scraperClient = { emit: jest.fn() };
	const websiteService = { getByUrl: jest.fn() };
	const eventEmitter = { emit: jest.fn() };
	const chapterSourceService = {
		useBestSource: jest.fn(),
		markFailed: jest.fn(),
		clearFailures: jest.fn(),
	};
	const redisClient = { set: jest.fn(), del: jest.fn(), mget: jest.fn() };
	let service: ChapterScrapingSharedService;

	const chapterInProcess = (originalUrl: string | null) =>
		({
			id: 'chapter-1',
			originalUrl,
			scrapingStatus: ScrapingStatus.PROCESS,
			book: { id: 'book-1' },
		}) as Chapter;

	beforeEach(async () => {
		jest.resetAllMocks();
		for (const level of ['debug', 'warn', 'error'] as const) {
			jest.spyOn(Logger.prototype, level).mockImplementation(() => {});
		}
		const module = await Test.createTestingModule({
			providers: [
				ChapterScrapingSharedService,
				{ provide: I_PAGE_REPOSITORY, useValue: {} },
				{
					provide: getRepositoryToken(Chapter),
					useValue: chapterRepository,
				},
				{ provide: 'SCRAPER_SERVICE', useValue: scraperClient },
				{ provide: WebsiteService, useValue: websiteService },
				{
					provide: RedisService,
					useValue: { getClient: () => redisClient },
				},
				{ provide: EventEmitter2, useValue: eventEmitter },
				{
					provide: ChapterSourceService,
					useValue: chapterSourceService,
				},
			],
		}).compile();
		service = module.get(ChapterScrapingSharedService);
		redisClient.mget.mockResolvedValue([null]);
		chapterRepository.update.mockResolvedValue({ affected: 1 });
		chapterRepository.findOne.mockResolvedValue({ id: 'chapter-1' });
	});

	it.each([
		['has no URL', null, null],
		['has an invalid URL', 'not a url', null],
		['has no registered website', 'https://a.test/1', null],
		[
			'belongs to an inactive website',
			'https://a.test/1',
			{ id: 'website-1', isActive: false },
		],
	])(
		'does not leave a chapter that %s waiting for a scrape nobody asked for',
		async (_case, originalUrl, website) => {
			websiteService.getByUrl.mockResolvedValue(website);
			const chapter = chapterInProcess(originalUrl);

			await expect(service.requestScrapingViaGo(chapter)).resolves.toBe(
				false,
			);

			expect(scraperClient.emit).not.toHaveBeenCalled();
			// A direct UPDATE: save() compares with a replica that may still
			// show the previous ERROR, and then writes nothing.
			expect(chapterRepository.update).toHaveBeenCalledWith(
				expect.objectContaining({ id: 'chapter-1' }),
				{ scrapingStatus: ScrapingStatus.ERROR },
			);
			expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
			expect(eventEmitter.emit).toHaveBeenCalledWith(
				BookEvents.SCRAPING_FAILED,
				expect.objectContaining({ chapterId: 'chapter-1' }),
			);
		},
	);

	it('asks for the pages of the source that was chosen', async () => {
		websiteService.getByUrl.mockResolvedValue({
			id: 'website-2',
			isActive: true,
		});
		scraperClient.emit.mockReturnValue(of([]));
		chapterSourceService.useBestSource.mockImplementation(
			async (chapter: Chapter) => {
				chapter.originalUrl = 'https://b.test/1';
			},
		);

		await service.requestScrapingViaGo(
			chapterInProcess('https://a.test/1'),
		);

		expect(scraperClient.emit).toHaveBeenCalledWith(
			'scraping.chapter.requested',
			expect.objectContaining({ targetUrl: 'https://b.test/1' }),
		);
	});

	// The answer to the first request would bring the pages of another source.
	it('keeps the source while a request has no answer', async () => {
		redisClient.mget.mockResolvedValue(['chapter-chapter-1-1']);
		scraperClient.emit.mockReturnValue(of([]));

		await service.requestScrapingViaGo(
			chapterInProcess('https://a.test/1'),
		);

		expect(chapterSourceService.useBestSource).not.toHaveBeenCalled();
	});

	// Without the key, the next attempt would change the source, and the answer
	// to the first request would bring the pages of the previous one.
	it.each([
		['an inactive website', { id: 'website-1', isActive: false }],
		['a broker that is down', { id: 'website-1', isActive: true }],
	])(
		'keeps the earlier request pending when a new one fails because of %s',
		async (_case, website) => {
			websiteService.getByUrl.mockResolvedValue(website);
			scraperClient.emit.mockReturnValue(
				throwError(() => new Error('broker down')),
			);

			await service.requestScrapingViaGo(
				chapterInProcess('https://a.test/1'),
			);

			expect(chapterRepository.update).toHaveBeenCalledTimes(1);
			expect(redisClient.del).not.toHaveBeenCalled();
		},
	);

	it('keeps the chapter in PROCESS while the scraper works on it', async () => {
		websiteService.getByUrl.mockResolvedValue({
			id: 'website-1',
			isActive: true,
		});
		scraperClient.emit.mockReturnValue(of([]));
		const chapter = chapterInProcess('https://a.test/1');

		await expect(service.requestScrapingViaGo(chapter)).resolves.toBe(true);

		expect(scraperClient.emit).toHaveBeenCalledWith(
			'scraping.chapter.requested',
			expect.objectContaining({ chapterId: 'chapter-1' }),
		);
		expect(chapterRepository.update).not.toHaveBeenCalled();
		expect(redisClient.set).toHaveBeenCalledWith(
			'lock:scraping:chapter:chapter-1',
			expect.any(String),
			'EX',
			7 * 24 * 60 * 60,
		);
	});

	it('fails the chapter at once, without a pending request, when Kafka refuses it', async () => {
		websiteService.getByUrl.mockResolvedValue({
			id: 'website-1',
			isActive: true,
		});
		scraperClient.emit.mockReturnValue(
			throwError(() => new Error('broker down')),
		);

		await expect(
			service.requestScrapingViaGo(chapterInProcess('https://a.test/1')),
		).resolves.toBe(false);

		expect(redisClient.set).not.toHaveBeenCalled();
		expect(chapterRepository.update).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'chapter-1' }),
			{ scrapingStatus: ScrapingStatus.ERROR },
		);
		// The website did nothing wrong: the next attempt may use it again.
		expect(chapterSourceService.markFailed).not.toHaveBeenCalled();
	});

	it('remembers the website that did not deliver the chapter', async () => {
		chapterRepository.findOne.mockResolvedValue({
			id: 'chapter-1',
			originalUrl: 'https://a.test/1',
		});

		await service.failSource('chapter-1', 'timeout');

		expect(chapterSourceService.markFailed).toHaveBeenCalledWith(
			'chapter-1',
			'https://a.test/1',
		);
	});

	// A message delivered again must not make the chapter leave a good source.
	it('remembers no failure of a chapter that is already stored', async () => {
		chapterRepository.update.mockResolvedValue({ affected: 0 });

		await service.failSource('chapter-1', 'timeout');

		expect(chapterSourceService.markFailed).not.toHaveBeenCalled();
	});
});
