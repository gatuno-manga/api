import { ChapterSourceService } from '@books/application/services/chapter-source.service';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DelayedError } from 'bullmq';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { DataSource, Not } from 'typeorm';
import { ChapterScrapingJob } from './chapter-scraping.job';
import { ChapterScrapingSharedService } from './chapter-scraping.shared';

describe('ChapterScrapingJob', () => {
	let jobProcessor: ChapterScrapingJob;

	let mockQueryRunner: any;

	const mockChapterRepository = {};

	const mockDataSource = {
		createQueryRunner: jest.fn(),
	};

	const mockConfigService = {
		queueConcurrency: {
			chapterScraping: 3,
		},
	};

	const mockChapterScrapingShared = {
		processChapterPages: jest.fn(),
		requestScrapingViaGo: jest.fn(),
		emitStartedEvent: jest.fn(),
		failChapterScraping: jest.fn(),
	};

	const mockChapterSourceService = { timeToWait: jest.fn() };

	afterEach(() => jest.useRealTimers());

	beforeEach(async () => {
		jest.clearAllMocks();
		mockChapterSourceService.timeToWait.mockResolvedValue(0);

		mockQueryRunner = {
			connect: jest.fn().mockResolvedValue(undefined),
			release: jest.fn().mockResolvedValue(undefined),
			manager: {
				findOne: jest.fn(),
				save: jest.fn(),
				update: jest.fn().mockResolvedValue({ affected: 1 }),
			},
		};
		mockDataSource.createQueryRunner.mockReturnValue(mockQueryRunner);

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				ChapterScrapingJob,
				{
					provide: getRepositoryToken(Chapter),
					useValue: mockChapterRepository,
				},
				{
					provide: DataSource,
					useValue: mockDataSource,
				},
				{
					provide: AppConfigService,
					useValue: mockConfigService,
				},
				{
					provide: ChapterScrapingSharedService,
					useValue: mockChapterScrapingShared,
				},
				{
					provide: ChapterSourceService,
					useValue: mockChapterSourceService,
				},
			],
		}).compile();

		jobProcessor = module.get<ChapterScrapingJob>(ChapterScrapingJob);
		Object.defineProperty(jobProcessor, 'worker', {
			value: { concurrency: 0 },
			configurable: true,
		});
	});

	it('sets worker concurrency on module init', () => {
		jobProcessor.onModuleInit();

		expect((jobProcessor as any).worker.concurrency).toBe(3);
	});

	it('processes chapter when chapter exists', async () => {
		const chapter = {
			id: 'chapter-1',
			book: { id: 'book-1' },
			pages: [],
		};
		mockQueryRunner.manager.findOne.mockResolvedValue(chapter);
		mockChapterScrapingShared.requestScrapingViaGo.mockResolvedValue(
			undefined,
		);

		await jobProcessor.process({
			id: 'job-1',
			data: 'chapter-1',
		} as any);

		expect(mockQueryRunner.manager.findOne).toHaveBeenCalled();
		expect(
			mockChapterScrapingShared.requestScrapingViaGo,
		).toHaveBeenCalledWith(chapter);
		expect(mockQueryRunner.release).toHaveBeenCalled();
	});

	it('spends one attempt and marks the chapter as PROCESS before asking for the scrape', async () => {
		const steps: string[] = [];
		mockQueryRunner.manager.update.mockImplementation(async () => {
			steps.push('update');
			return { affected: 1 };
		});
		mockQueryRunner.manager.findOne.mockImplementation(async () => {
			steps.push('read');
			return { id: 'chapter-1' };
		});
		mockChapterScrapingShared.requestScrapingViaGo.mockImplementation(
			async () => {
				steps.push('request');
			},
		);

		await jobProcessor.process({ id: 'job-1', data: 'chapter-1' } as any);

		expect(steps).toEqual(['update', 'read', 'request']);
		const [entity, criteria, changes] =
			mockQueryRunner.manager.update.mock.calls[0];
		expect(entity).toBe(Chapter);
		expect(criteria).toEqual({
			id: 'chapter-1',
			scrapingStatus: Not(ScrapingStatus.READY),
		});
		expect(changes.scrapingStatus).toBe(ScrapingStatus.PROCESS);
		expect(changes.retries()).toBe('retries + 1');
		// A new attempt that also fails has to be reported again.
		expect(changes.failureReportedAt).toBeNull();
	});

	it('throws when chapter does not exist and still releases query runner', async () => {
		mockQueryRunner.manager.findOne.mockResolvedValue(null);

		await expect(
			jobProcessor.process({
				id: 'job-1',
				data: 'missing-chapter',
			} as any),
		).rejects.toThrow('Capítulo com ID missing-chapter não encontrado.');

		expect(mockQueryRunner.release).toHaveBeenCalled();
	});

	it('does not scrape again a chapter that got ready while its job waited', async () => {
		mockQueryRunner.manager.update.mockResolvedValue({ affected: 0 });
		mockQueryRunner.manager.findOne.mockResolvedValue({ id: 'chapter-1' });

		await jobProcessor.process({ id: 'job-1', data: 'chapter-1' } as any);

		expect(
			mockChapterScrapingShared.requestScrapingViaGo,
		).not.toHaveBeenCalled();
	});

	it('waits for a better website without spending an attempt of the chapter', async () => {
		jest.useFakeTimers({ now: 1_000_000 });
		mockChapterSourceService.timeToWait.mockResolvedValue(10_000);
		const job = {
			id: 'job-1',
			data: 'chapter-1',
			timestamp: 975_000,
			moveToDelayed: jest.fn(),
		};

		await expect(
			jobProcessor.process(job as any, 'token'),
		).rejects.toBeInstanceOf(DelayedError);

		// The wait ends by the time since the job was created.
		expect(mockChapterSourceService.timeToWait).toHaveBeenCalledWith(
			'chapter-1',
			25_000,
		);
		expect(job.moveToDelayed).toHaveBeenCalledWith(1_010_000, 'token');
		expect(mockDataSource.createQueryRunner).not.toHaveBeenCalled();
	});

	it('does not leave the chapter in PROCESS when the job fails', async () => {
		await jobProcessor.onFailed({
			id: 'job-1',
			data: 'chapter-1',
			failedReason: 'database is down',
		} as any);

		expect(
			mockChapterScrapingShared.failChapterScraping,
		).toHaveBeenCalledWith('chapter-1', 'database is down');
	});
});
