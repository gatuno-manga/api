import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { BookEvents } from '@books/domain/constants/events.constant';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RedisService } from '@src/infrastructure/redis/redis.service';
import { WebsiteService } from '@src/websites/application/services/website.service';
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
