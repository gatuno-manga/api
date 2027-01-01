import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { ChapterSourceService } from '@books/application/services/chapter-source.service';
import { BookEvents } from '@books/domain/constants/events.constant';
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
import { of } from 'rxjs';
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

function meetsAll(row: Row, where: Record<string, unknown>): boolean {
	return Object.entries(where).every(([key, expected]) =>
		matches(row[key], expected),
	);
}

/** The queries of the scheduler are the rule under test, so they are evaluated. */
class InMemoryRepository {
	rows: Row[] = [];

	private select(where: Record<string, unknown>): Row[] {
		return this.rows.filter((row) => meetsAll(row, where));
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
}

describe('ScrapingRecoveryScheduler', () => {
	const chapters = new InMemoryRepository();
	const covers = new InMemoryRepository();
	const pendingRequests = new Map<string, string>();
	const eventEmitter = { emit: jest.fn() };
	const scraperClient = { emit: jest.fn() };
	const coverImageService = { addCoverToQueueById: jest.fn() };
	const chapterScrapingService = { addChapterToQueue: jest.fn() };
	let scheduler: ScrapingRecoveryScheduler;

	const failedRow = (id: string, retries: number): Row => ({
		id,
		retries,
		scrapingStatus: ScrapingStatus.ERROR,
		failureReportedAt: null,
		updatedAt: new Date(),
		originalUrl: 'https://a.test/1',
		book: { id: 'book-1' },
	});

	const permanentFailures = () =>
		eventEmitter.emit.mock.calls
			.filter(
				([event]) => event === BookEvents.SCRAPING_PERMANENT_FAILURE,
			)
			.map(([, { entityType, entityId }]) => `${entityType} ${entityId}`);

	beforeEach(async () => {
		jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick'] });
		jest.resetAllMocks();
		for (const level of ['log', 'debug', 'warn', 'error'] as const) {
			jest.spyOn(Logger.prototype, level).mockImplementation(() => {});
		}
		chapters.rows = [];
		covers.rows = [];
		pendingRequests.clear();
		scraperClient.emit.mockReturnValue(of([]));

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
				{
					provide: ChapterSourceService,
					useValue: {
						timeToWait: async () => 0,
						useBestSource: jest.fn(),
						markFailed: jest.fn(),
					},
				},
				{ provide: 'SCRAPER_SERVICE', useValue: scraperClient },
				{
					provide: WebsiteService,
					useValue: {
						getByUrl: async () => ({ id: 'w-1', isActive: true }),
					},
				},
				{
					provide: RedisService,
					useValue: {
						getClient: () => ({
							set: async (key: string, value: string) =>
								pendingRequests.set(key, value),
							mget: async (keys: string[]) =>
								keys.map(
									(key) => pendingRequests.get(key) ?? null,
								),
						}),
					},
				},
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

	// The scraper handles one chapter at a time: the last ones of a big book wait
	// for hours, and asking again would only spend their attempts.
	it.each([1, 5])(
		'leaves a chapter on attempt %i alone while its request waits for the scraper',
		async (retries) => {
			chapters.rows = [
				{
					...failedRow('chapter-1', retries),
					scrapingStatus: ScrapingStatus.PROCESS,
					updatedAt: new Date(NOW.getTime() - 61 * MINUTE),
				},
			];
			pendingRequests.set('lock:scraping:chapter:chapter-1', 'job-1');

			await scheduler.handleRecovery();

			expect(scraperClient.emit).not.toHaveBeenCalled();
			expect(permanentFailures()).toEqual([]);
			expect(chapters.rows[0]).toMatchObject({
				scrapingStatus: ScrapingStatus.PROCESS,
				retries,
			});
		},
	);

	it('asks again for a chapter whose request was lost', async () => {
		chapters.rows = [failedRow('chapter-1', 1)];

		await scheduler.handleRecovery();
		pendingRequests.clear();
		jest.advanceTimersByTime(61 * MINUTE);
		await scheduler.handleRecovery();

		expect(scraperClient.emit).toHaveBeenCalledTimes(2);
	});

	it.each([
		['at', 5],
		['above', 6],
	])(
		'reports a chapter and a cover %s the limit instead of retrying them',
		async (_position, retries) => {
			chapters.rows = [failedRow('chapter-1', retries)];
			covers.rows = [failedRow('cover-1', retries)];

			await scheduler.handleRecovery();

			expect(permanentFailures().sort()).toEqual([
				'chapter chapter-1',
				'cover cover-1',
			]);
			expect(
				chapterScrapingService.addChapterToQueue,
			).not.toHaveBeenCalled();
			expect(
				coverImageService.addCoverToQueueById,
			).not.toHaveBeenCalled();
		},
	);

	it('reports each permanent failure only once', async () => {
		chapters.rows = [failedRow('chapter-1', 5)];
		covers.rows = [failedRow('cover-1', 5)];

		await scheduler.handleRecovery();
		jest.advanceTimersByTime(30 * MINUTE);
		await scheduler.handleRecovery();

		expect(permanentFailures()).toHaveLength(2);
	});

	it('reports once what ran out of attempts without an answer', async () => {
		const stuck = {
			scrapingStatus: ScrapingStatus.PROCESS,
			updatedAt: new Date(NOW.getTime() - 61 * MINUTE),
		};
		chapters.rows = [{ ...failedRow('chapter-1', 5), ...stuck }];
		covers.rows = [{ ...failedRow('cover-1', 5), ...stuck }];

		await scheduler.handleRecovery();
		jest.advanceTimersByTime(30 * MINUTE);
		await scheduler.handleRecovery();

		expect(permanentFailures().sort()).toEqual([
			'chapter chapter-1',
			'cover cover-1',
		]);
		expect(chapters.rows[0].scrapingStatus).toBe(ScrapingStatus.ERROR);
		expect(covers.rows[0].scrapingStatus).toBe(ScrapingStatus.ERROR);
	});

	it.each([
		['failed', {}],
		[
			'got no answer',
			{
				scrapingStatus: ScrapingStatus.PROCESS,
				updatedAt: new Date(NOW.getTime() - 61 * MINUTE),
			},
		],
	])(
		'reports what %s at the limit once when two instances run together',
		async (_case, state) => {
			chapters.rows = [{ ...failedRow('chapter-1', 5), ...state }];
			covers.rows = [{ ...failedRow('cover-1', 5), ...state }];

			await Promise.all([
				scheduler.handleRecovery(),
				scheduler.handleRecovery(),
			]);

			expect(permanentFailures().sort()).toEqual([
				'chapter chapter-1',
				'cover cover-1',
			]);
		},
	);

	it.each([
		['failed', ScrapingStatus.ERROR, 1],
		['got no answer', ScrapingStatus.PROCESS, 1],
		// Only the time tells this attempt, still running, from the stuck one.
		['got no answer', ScrapingStatus.PROCESS, 6],
	])(
		'does not report an item that %s if a new attempt (%s, retries %i) started after it was read',
		async (_case, scrapingStatus, retries) => {
			const restarted = { retries, updatedAt: NOW };
			for (const repository of [chapters, covers]) {
				const row = {
					...failedRow('restarted', 5),
					scrapingStatus,
					updatedAt: new Date(NOW.getTime() - 61 * MINUTE),
				};
				repository.rows = [{ ...row, ...restarted }];
				jest.spyOn(repository, 'find').mockImplementation(
					async ({ where }) => (meetsAll(row, where) ? [row] : []),
				);
			}

			await scheduler.handleRecovery();
			jest.restoreAllMocks();

			expect(permanentFailures()).toEqual([]);
			for (const { rows } of [chapters, covers]) {
				expect(rows[0]).toMatchObject({ ...restarted, scrapingStatus });
				expect(rows[0].failureReportedAt).toBeNull();
			}
		},
	);
});
