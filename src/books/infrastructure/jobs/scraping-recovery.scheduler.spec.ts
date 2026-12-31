import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Cover } from '@books/infrastructure/database/entities/cover.entity';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RedisService } from '@src/infrastructure/redis/redis.service';
import { WebsiteService } from '@src/websites/application/services/website.service';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { DataSource, FindOperator } from 'typeorm';
import { BookUpdateJobService } from './book-update.service';
import { ChapterScrapingJob } from './chapter-scraping.job';
import { ChapterScrapingService } from './chapter-scraping.service';
import { ChapterScrapingSharedService } from './chapter-scraping.shared';
import { CoverImageService } from './cover-image.service';
import { ScrapingRecoveryScheduler } from './scraping-recovery.scheduler';

type Row = Record<string, unknown> & { id: string };

const MINUTE = 60_000;
const NOW = new Date('2026-12-31T12:00:00Z');

function matches(value: unknown, expected: unknown): boolean {
	if (!(expected instanceof FindOperator)) return value === expected;
	switch (expected.type) {
		case 'lessThan':
			return (value as number) < expected.value;
		case 'moreThanOrEqual':
			return (value as number) >= expected.value;
		case 'not':
			return !matches(value, expected.value);
		case 'isNull':
			return value === null;
		default:
			throw new Error(`Operator not supported: ${expected.type}`);
	}
}

/** The queries of the scheduler are the rule under test, so they are evaluated. */
class InMemoryRepository {
	rows: Row[] = [];

	private select(where: Record<string, unknown>): Row[] {
		return this.rows.filter((row) =>
			Object.entries(where).every(([key, expected]) =>
				matches(row[key], expected),
			),
		);
	}

	find = async ({ where }: { where: Record<string, unknown> }) =>
		this.select(where).map((row) => ({ ...row }));

	findOne = async ({ where }: { where: Record<string, unknown> }) =>
		(await this.find({ where }))[0] ?? null;

	update = async (
		criteria: Record<string, unknown>,
		changes: Record<string, unknown>,
	) => {
		const rows = this.select(criteria);
		for (const row of rows) {
			const { retries, ...rest } = changes;
			Object.assign(row, rest, { updatedAt: new Date() });
			if (typeof retries === 'function') {
				row.retries = (row.retries as number) + 1;
			}
		}
		return { affected: rows.length };
	};

	save = async (entity: Row) => {
		await this.update({ id: entity.id }, entity);
		return entity;
	};
}

describe('ScrapingRecoveryScheduler', () => {
	const chapters = new InMemoryRepository();
	const covers = new InMemoryRepository();
	const eventEmitter = { emit: jest.fn() };
	const scraperClient = { emit: jest.fn() };
	const coverImageService = { addCoverToQueueById: jest.fn() };
	const chapterScrapingService = { addChapterToQueue: jest.fn() };
	let scheduler: ScrapingRecoveryScheduler;

	const failedRow = (id: string, retries: number): Row => ({
		id,
		retries,
		scrapingStatus: ScrapingStatus.ERROR,
		updatedAt: new Date(),
		originalUrl: 'https://a.test/1',
		book: { id: 'book-1' },
	});

	beforeEach(async () => {
		jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick'] });
		jest.resetAllMocks();
		for (const level of ['log', 'debug', 'warn', 'error'] as const) {
			jest.spyOn(Logger.prototype, level).mockImplementation(() => {});
		}
		chapters.rows = [];
		covers.rows = [];

		const booksWithoutCovers = {
			leftJoin: () => booksWithoutCovers,
			where: () => booksWithoutCovers,
			andWhere: () => booksWithoutCovers,
			select: () => booksWithoutCovers,
			getMany: async () => [],
		};
		const queryRunner = {
			connect: async () => {},
			release: async () => {},
			manager: {
				findOne: (_entity: unknown, options: never) =>
					chapters.findOne(options),
				update: (_entity: unknown, criteria: never, changes: never) =>
					chapters.update(criteria, changes),
			},
		};

		const module = await Test.createTestingModule({
			providers: [
				ScrapingRecoveryScheduler,
				ChapterScrapingJob,
				ChapterScrapingSharedService,
				{ provide: getRepositoryToken(Chapter), useValue: chapters },
				{ provide: getRepositoryToken(Cover), useValue: covers },
				{
					provide: getRepositoryToken(Book),
					useValue: { createQueryBuilder: () => booksWithoutCovers },
				},
				{
					provide: DataSource,
					useValue: { createQueryRunner: () => queryRunner },
				},
				{
					provide: ChapterScrapingService,
					useValue: chapterScrapingService,
				},
				{ provide: CoverImageService, useValue: coverImageService },
				{ provide: BookUpdateJobService, useValue: {} },
				{ provide: SchedulerRegistry, useValue: {} },
				{ provide: I_PAGE_REPOSITORY, useValue: {} },
				{ provide: 'SCRAPER_SERVICE', useValue: scraperClient },
				{
					provide: WebsiteService,
					useValue: {
						getByUrl: async () => ({ id: 'w-1', isActive: true }),
					},
				},
				{ provide: RedisService, useValue: {} },
				{ provide: EventEmitter2, useValue: eventEmitter },
				{
					provide: AppConfigService,
					useValue: {
						scrapingRecovery: {
							maxRetries: 5,
							stuckThresholdHours: 1,
						},
					},
				},
			],
		}).compile();
		scheduler = module.get(ScrapingRecoveryScheduler);

		const job = module.get(ChapterScrapingJob);
		chapterScrapingService.addChapterToQueue.mockImplementation(
			async (chapterId: string) => {
				const queued = { id: 'job-1', data: chapterId } as never;
				await job.process(queued);
			},
		);
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('asks for a failed chapter once while the scraper has not answered', async () => {
		chapters.rows = [failedRow('chapter-1', 1)];

		await scheduler.handleRecovery();
		jest.advanceTimersByTime(30 * MINUTE);
		await scheduler.handleRecovery();

		expect(scraperClient.emit).toHaveBeenCalledTimes(1);
		expect(chapters.rows[0]).toMatchObject({
			scrapingStatus: ScrapingStatus.PROCESS,
			retries: 2,
		});
	});

	it('asks again for a chapter that got no answer until the stuck threshold', async () => {
		chapters.rows = [failedRow('chapter-1', 1)];

		await scheduler.handleRecovery();
		jest.advanceTimersByTime(61 * MINUTE);
		await scheduler.handleRecovery();

		expect(scraperClient.emit).toHaveBeenCalledTimes(2);
	});
});
