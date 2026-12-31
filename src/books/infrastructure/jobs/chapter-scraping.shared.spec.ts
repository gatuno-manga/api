import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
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
	const eventEmitter = { emit: jest.fn() };
	let service: ChapterScrapingSharedService;

	beforeEach(async () => {
		cache.clear();
		pageRepository.replaceChapterPages.mockReset();
		pageRepository.updateBatch.mockReset();
		eventEmitter.emit.mockReset();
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
						findOne: jest
							.fn()
							.mockResolvedValue({ id: 'chapter-1' }),
						save: jest.fn(),
					},
				},
				{ provide: 'SCRAPER_SERVICE', useValue: {} },
				{ provide: WebsiteService, useValue: {} },
				{
					provide: RedisService,
					useValue: { getClient: () => redisClient },
				},
				{ provide: EventEmitter2, useValue: eventEmitter },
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
	const redisClient = { set: jest.fn(), del: jest.fn() };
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
			],
		}).compile();
		service = module.get(ChapterScrapingSharedService);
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
	});
});
