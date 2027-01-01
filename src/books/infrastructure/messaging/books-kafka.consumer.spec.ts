import { RedisService } from '@/infrastructure/redis/redis.service';
import { AppConfigService } from '@app-config/app-config.service';
import { I_BOOK_REPOSITORY } from '@books/application/ports/book-repository.interface';
import { I_CHAPTER_COMMENT_REPOSITORY } from '@books/application/ports/chapter-comment-repository.interface';
import { I_CHAPTER_REPOSITORY } from '@books/application/ports/chapter-repository.interface';
import { I_COVER_REPOSITORY } from '@books/application/ports/cover-repository.interface';
import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { BookContentUpdateService } from '@books/application/services/book-content-update.service';
import { BookCreationService } from '@books/application/services/book-creation.service';
import { ChapterSourceService } from '@books/application/services/chapter-source.service';
import { ChapterUpgradeService } from '@books/application/services/chapter-upgrade.service';
import { CoverSelectionService } from '@books/application/services/cover-selection.service';
import { ScanGroupService } from '@books/application/services/scan-group.service';
import { BookEvents } from '@books/domain/constants/events.constant';
import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { ChapterScrapingSharedService } from '@books/infrastructure/jobs/chapter-scraping.shared';
import { MediaUrlService } from '@common/services/media-url.service';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PATTERN_METADATA } from '@nestjs/microservices/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WebsiteService } from '@websites/application/services/website.service';
import { KafkaMessage } from 'kafkajs';
import { Not } from 'typeorm';
import { TypeOrmPageRepositoryAdapter } from '../database/adapters/typeorm-page-repository.adapter';
import { Chapter } from '../database/entities/chapter.entity';
import { Cover } from '../database/entities/cover.entity';
import { Page } from '../database/entities/page.entity';
import { BooksKafkaConsumer } from './books-kafka.consumer';

describe('BooksKafkaConsumer', () => {
	let consumer: BooksKafkaConsumer;
	let coverRepositoryMock: any;
	let redisServiceMock: any;
	let redisClientMock: any;
	let chapterEntityRepositoryMock: Record<
		'findOne' | 'save' | 'update',
		jest.Mock
	>;
	let pageEntityRepositoryMock: Record<
		'find' | 'create' | 'delete' | 'save',
		jest.Mock
	>;
	let eventEmitterMock: { emit: jest.Mock };
	let bookCreationServiceMock: { createBook: jest.Mock };
	let scanGroupServiceMock: { creditChapters: jest.Mock };
	const chapterSourceServiceMock = {
		markFailed: jest.fn(),
		clearFailures: jest.fn(),
	};
	let coverSelectionServiceMock: { selectPreferred: jest.Mock };
	let chapterUpgradeServiceMock: Record<'receivePages' | 'fail', jest.Mock>;
	let bookContentUpdateServiceMock: { addScrapedChapters: jest.Mock };
	let chapterRepositoryMock: Record<'updateLocked', jest.Mock>;
	let commentRepositoryMock: Record<'findById' | 'update', jest.Mock>;

	const kafkaMessage = (payload: unknown) =>
		({ value: Buffer.from(JSON.stringify(payload)) }) as KafkaMessage;

	beforeEach(async () => {
		coverRepositoryMock = {
			findByBookId: jest.fn(),
			save: jest.fn(),
			update: jest.fn(),
		};

		redisClientMock = {
			get: jest.fn(),
			del: jest.fn().mockResolvedValue(undefined),
		};

		redisServiceMock = {
			getClient: jest.fn().mockReturnValue(redisClientMock),
		};

		chapterEntityRepositoryMock = {
			findOne: jest.fn(),
			save: jest.fn(),
			update: jest.fn().mockResolvedValue({ affected: 1 }),
		};
		pageEntityRepositoryMock = {
			find: jest.fn(),
			create: jest.fn((page) => page),
			delete: jest.fn(),
			save: jest.fn(),
		};
		eventEmitterMock = { emit: jest.fn() };
		bookCreationServiceMock = {
			createBook: jest
				.fn()
				.mockResolvedValue({ id: 'book-1', title: 'One Piece' }),
		};
		scanGroupServiceMock = { creditChapters: jest.fn() };
		coverSelectionServiceMock = { selectPreferred: jest.fn() };
		chapterUpgradeServiceMock = {
			receivePages: jest.fn(),
			fail: jest.fn(),
		};
		bookContentUpdateServiceMock = { addScrapedChapters: jest.fn() };
		chapterRepositoryMock = { updateLocked: jest.fn() };
		commentRepositoryMock = { findById: jest.fn(), update: jest.fn() };

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				BooksKafkaConsumer,
				{
					provide: BookContentUpdateService,
					useValue: bookContentUpdateServiceMock,
				},
				{
					provide: BookCreationService,
					useValue: bookCreationServiceMock,
				},
				{
					provide: ScanGroupService,
					useValue: scanGroupServiceMock,
				},
				{
					provide: CoverSelectionService,
					useValue: coverSelectionServiceMock,
				},
				{
					provide: ChapterSourceService,
					useValue: chapterSourceServiceMock,
				},
				{
					provide: ChapterUpgradeService,
					useValue: chapterUpgradeServiceMock,
				},
				// The real service: the chapter rules live in it.
				ChapterScrapingSharedService,
				{
					provide: getRepositoryToken(Chapter),
					useValue: chapterEntityRepositoryMock,
				},
				{
					provide: getRepositoryToken(Page),
					useValue: {
						...pageEntityRepositoryMock,
						manager: {
							transaction: (
								work: (manager: unknown) => unknown,
							) =>
								work({
									getRepository: (entity: unknown) =>
										entity === Page
											? pageEntityRepositoryMock
											: chapterEntityRepositoryMock,
								}),
						},
					},
				},
				{
					provide: I_PAGE_REPOSITORY,
					useClass: TypeOrmPageRepositoryAdapter,
				},
				{ provide: 'SCRAPER_SERVICE', useValue: {} },
				{ provide: WebsiteService, useValue: {} },
				{ provide: EventEmitter2, useValue: eventEmitterMock },
				{
					provide: MediaUrlService,
					useValue: new MediaUrlService({
						rustfsPublicUrl: 'https://files.gatuno.test',
					} as AppConfigService),
				},
				{
					provide: RedisService,
					useValue: redisServiceMock,
				},
				{
					provide: I_BOOK_REPOSITORY,
					useValue: {},
				},
				{
					provide: I_CHAPTER_REPOSITORY,
					useValue: chapterRepositoryMock,
				},
				{
					provide: I_COVER_REPOSITORY,
					useValue: coverRepositoryMock,
				},
				{
					provide: I_CHAPTER_COMMENT_REPOSITORY,
					useValue: commentRepositoryMock,
				},
			],
		}).compile();

		consumer = module.get<BooksKafkaConsumer>(BooksKafkaConsumer);

		// Suppress logs during tests
		jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
		jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => {});
		jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
		jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
	});

	it('tells which page an update came from, so that its covers use that website', async () => {
		await consumer.handleUpdateBookScrapingCompleted([
			kafkaMessage({
				bookId: 'book-1',
				targetUrl: 'https://b.test/manga',
				chapters: [],
				covers: [{ url: 'https://cdn.test/1.jpg' }],
			}),
		]);

		expect(
			bookContentUpdateServiceMock.addScrapedChapters,
		).toHaveBeenCalledWith(
			'book-1',
			[],
			[{ url: 'https://cdn.test/1.jpg', title: undefined }],
			'https://b.test/manga',
		);
	});

	it('chooses the preferred cover only after the new ones are stored', async () => {
		coverRepositoryMock.findByBookId.mockResolvedValue([
			{
				id: 'cover-1',
				originalUrl: 'https://cdn.test/1.jpg',
				scrapingStatus: ScrapingStatus.PROCESS,
			},
		]);

		await consumer.handleCoversScrapingCompleted([
			kafkaMessage({
				bookId: 'book-1',
				results: [
					{
						originalUrl: 'https://cdn.test/1.jpg',
						path: 'processing/ab/1.jpg',
					},
				],
			}),
		]);

		expect(coverSelectionServiceMock.selectPreferred).toHaveBeenCalledWith(
			'book-1',
		);
		expect(
			coverRepositoryMock.update.mock.invocationCallOrder[0],
		).toBeLessThan(
			coverSelectionServiceMock.selectPreferred.mock
				.invocationCallOrder[0],
		);
	});

	describe('handleCoversScrapingCompleted', () => {
		it('should correctly map metadata preventing nesting and correctly match by originalUrl', async () => {
			const bookId = 'book-123';
			const cover1 = new Cover();
			cover1.id = 'cover-1';
			cover1.scrapingStatus = ScrapingStatus.PROCESS;
			cover1.originalUrl = 'https://source/cover1.jpg';
			cover1.url = '';

			const cover2 = new Cover();
			cover2.id = 'cover-2';
			cover2.scrapingStatus = ScrapingStatus.PROCESS;
			cover2.originalUrl = 'https://source/cover2.jpg';
			cover2.url = '';

			coverRepositoryMock.findByBookId.mockResolvedValue([
				cover1,
				cover2,
			]);

			// Simulate that the Go Scraper returned results out of order but with originalUrl
			const message = {
				value: Buffer.from(
					JSON.stringify({
						bookId,
						results: [
							{
								originalUrl: 'https://source/cover2.jpg',
								path: 'processing/uuid-2.webp',
							},
							{
								originalUrl: 'https://source/cover1.jpg',
								path: 'processing/uuid-1.webp',
							},
						],
					}),
				),
			};

			// Simulate Redis cache returning nested object created by file-processor
			redisClientMock.get.mockImplementation(async (key: string) => {
				if (key === 'pending_optimization:processing/uuid-1.webp') {
					return JSON.stringify({
						path: 'books/uuid-1.webp',
						metadata: { width: 100, height: 200 },
					});
				}
				if (key === 'pending_optimization:processing/uuid-2.webp') {
					return JSON.stringify({
						path: 'books/uuid-2.webp',
						metadata: { width: 300, height: 400 },
					});
				}
				return null;
			});

			await consumer.handleCoversScrapingCompleted([message as any]);

			expect(coverRepositoryMock.update).toHaveBeenCalledTimes(2);
			expect(coverRepositoryMock.update).toHaveBeenCalledWith(
				{ id: 'cover-2' },
				expect.objectContaining({
					metadata: { width: 300, height: 400 },
					failureReportedAt: null,
				}),
			);

			// Check cover 2 which was received FIRST in results
			expect(cover2.url).toBe('books/uuid-2.webp');
			expect(cover2.metadata).toEqual({ width: 300, height: 400 });
			expect(cover2.scrapingStatus).toBe(ScrapingStatus.READY);
			expect(cover2.failureReportedAt).toBeNull();

			// Check cover 1 which was received SECOND in results
			expect(cover1.url).toBe('books/uuid-1.webp');
			expect(cover1.metadata).toEqual({ width: 100, height: 200 });
			expect(cover1.scrapingStatus).toBe(ScrapingStatus.READY);
		});

		it('never writes back the selection, which a person may have changed meanwhile', async () => {
			coverRepositoryMock.findByBookId.mockResolvedValue([
				Object.assign(new Cover(), {
					id: 'cover-1',
					originalUrl: 'https://a.test/1.jpg',
					selected: true,
					autoSelected: true,
					scrapingStatus: ScrapingStatus.PROCESS,
				}),
			]);

			await consumer.handleCoversScrapingCompleted([
				kafkaMessage({
					bookId: 'book-1',
					results: [
						{
							originalUrl: 'https://a.test/1.jpg',
							path: 'processing/ab/1.jpg',
						},
					],
				}),
			]);

			expect(coverRepositoryMock.save).not.toHaveBeenCalled();
			const [criteria, data] = coverRepositoryMock.update.mock.calls[0];
			expect(criteria).toEqual({ id: 'cover-1' });
			expect(data).toMatchObject({
				url: 'processing/ab/1.jpg',
				scrapingStatus: ScrapingStatus.READY,
			});
			expect(data).not.toHaveProperty('selected');
			expect(data).not.toHaveProperty('autoSelected');
		});

		it('never stores an image on the cover of another URL', async () => {
			coverRepositoryMock.findByBookId.mockResolvedValue([
				Object.assign(new Cover(), {
					id: 'cover-1',
					originalUrl: 'https://a.test/1.jpg',
					scrapingStatus: ScrapingStatus.PROCESS,
				}),
			]);

			await consumer.handleCoversScrapingCompleted([
				kafkaMessage({
					bookId: 'book-1',
					results: [
						{
							originalUrl: 'https://b.test/2.jpg',
							path: 'processing/ab/2.jpg',
						},
					],
				}),
			]);

			expect(coverRepositoryMock.update).not.toHaveBeenCalled();
		});

		it('should apply variants from the pending_optimization Redis bridge', async () => {
			const bookId = 'book-123';
			const cover1 = new Cover();
			cover1.id = 'cover-1';
			cover1.scrapingStatus = ScrapingStatus.PROCESS;
			cover1.originalUrl = 'https://source/cover1.jpg';
			cover1.url = '';

			coverRepositoryMock.findByBookId.mockResolvedValue([cover1]);

			const message = {
				value: Buffer.from(
					JSON.stringify({
						bookId,
						results: [
							{
								originalUrl: 'https://source/cover1.jpg',
								path: 'processing/uuid-1.webp',
							},
						],
					}),
				),
			};

			const expectedVariants = [
				{ width: 600, path: 'ab/uuid-1_w600.webp' },
				{ width: 300, path: 'ab/uuid-1_w300.webp' },
			];

			redisClientMock.get.mockImplementation(async (key: string) => {
				if (key === 'pending_optimization:processing/uuid-1.webp') {
					return JSON.stringify({
						path: 'books/uuid-1.webp',
						metadata: { width: 1920, height: 2841 },
						variants: expectedVariants,
					});
				}
				return null;
			});

			await consumer.handleCoversScrapingCompleted([message as any]);

			expect(cover1.variants).toEqual(expectedVariants);
			expect(coverRepositoryMock.update).toHaveBeenCalledWith(
				{ id: 'cover-1' },
				expect.objectContaining({ variants: expectedVariants }),
			);
		});
	});

	describe('chapter pages', () => {
		const storedPages = () => [
			{ id: 1, index: 1, path: 'ab/old-1.webp', metadata: null },
			{ id: 2, index: 2, path: 'ab/old-2.webp', metadata: null },
		];
		let chapter: { id: string; scrapingStatus: ScrapingStatus };

		beforeEach(() => {
			chapter = {
				id: 'chapter-1',
				scrapingStatus: ScrapingStatus.PROCESS,
			};
			chapterEntityRepositoryMock.findOne.mockResolvedValue(chapter);
			pageEntityRepositoryMock.find.mockResolvedValue(storedPages());
		});

		it('leaves status and pages unchanged when the images are not stored yet', async () => {
			const finalize = jest.spyOn(
				ChapterScrapingSharedService.prototype,
				'finalizeChapterScraping',
			);

			await consumer.handleChapterPagesExtracted([
				kafkaMessage({
					chapterId: 'chapter-1',
					images: [
						{ originalUrl: 'https://example.com/1.jpg', path: '' },
					],
				}),
			]);

			expect(finalize).not.toHaveBeenCalled();
			expect(chapter.scrapingStatus).toBe(ScrapingStatus.PROCESS);
			expect(chapterEntityRepositoryMock.save).not.toHaveBeenCalled();
			expect(pageEntityRepositoryMock.delete).not.toHaveBeenCalled();
			expect(pageEntityRepositoryMock.save).not.toHaveBeenCalled();
		});

		it('replaces the pages and makes the chapter READY when scraping completes', async () => {
			await consumer.handleChapterScrapingCompleted([
				kafkaMessage({
					chapterId: 'chapter-1',
					images: [
						{
							originalUrl: 'https://example.com/1.jpg',
							path: 'processing/new-1.webp',
						},
					],
				}),
			]);

			expect(pageEntityRepositoryMock.delete).toHaveBeenCalledWith({
				chapter: { id: 'chapter-1' },
			});
			expect(pageEntityRepositoryMock.save).toHaveBeenCalledWith([
				expect.objectContaining({
					index: 1,
					path: 'processing/new-1.webp',
				}),
			]);
			expect(chapterEntityRepositoryMock.save).toHaveBeenCalledWith(
				expect.objectContaining({
					scrapingStatus: ScrapingStatus.READY,
				}),
			);
		});

		it('gives a scraped chapter its attempts back', async () => {
			chapterEntityRepositoryMock.findOne.mockResolvedValue({
				id: 'chapter-1',
				retries: 5,
				scrapingStatus: ScrapingStatus.PROCESS,
				book: { id: 'book-1' },
			});
			pageEntityRepositoryMock.find.mockResolvedValue([]);

			await consumer.handleChapterScrapingCompleted([
				kafkaMessage({
					chapterId: 'chapter-1',
					images: ['processing/new-1.webp'],
				}),
			]);

			// ChapterSubscriber refreshes the book only when it is in save().
			expect(chapterEntityRepositoryMock.save).toHaveBeenCalledWith(
				expect.objectContaining({
					scrapingStatus: ScrapingStatus.READY,
					retries: 0,
					failureReportedAt: null,
					book: { id: 'book-1' },
				}),
			);
		});

		it('fails the chapter and keeps its pages when scraping completes with no images', async () => {
			await consumer.handleChapterScrapingCompleted([
				kafkaMessage({ chapterId: 'chapter-1', images: [] }),
			]);

			expect(pageEntityRepositoryMock.delete).not.toHaveBeenCalled();
			expect(pageEntityRepositoryMock.save).not.toHaveBeenCalled();
			expect(chapterEntityRepositoryMock.save).not.toHaveBeenCalled();
			expect(chapterEntityRepositoryMock.update).toHaveBeenCalledWith(
				expect.objectContaining({ id: 'chapter-1' }),
				{ scrapingStatus: ScrapingStatus.ERROR },
			);
			expect(eventEmitterMock.emit).toHaveBeenCalledTimes(1);
			expect(eventEmitterMock.emit).toHaveBeenCalledWith(
				BookEvents.SCRAPING_FAILED,
				expect.objectContaining({
					chapterId: 'chapter-1',
					error: expect.stringMatching(/nenhuma imagem/i),
				}),
			);
			expect(redisClientMock.del).toHaveBeenCalledWith(
				'lock:scraping:chapter:chapter-1',
			);
		});
	});

	describe('another version of a chapter', () => {
		const answer = { jobId: 'upgrade-u1', chapterId: 'chapter-1' };
		const images = [{ path: 'processing/new-1.webp' }];

		const expectUntouchedChapter = () => {
			expect(pageEntityRepositoryMock.save).not.toHaveBeenCalled();
			expect(pageEntityRepositoryMock.delete).not.toHaveBeenCalled();
			expect(chapterEntityRepositoryMock.save).not.toHaveBeenCalled();
			expect(chapterEntityRepositoryMock.update).not.toHaveBeenCalled();
			// The request of the chapter itself may still be pending.
			expect(redisClientMock.del).not.toHaveBeenCalled();
		};

		it('is kept to be compared, without changing the chapter', async () => {
			await consumer.handleChapterScrapingCompleted([
				kafkaMessage({ ...answer, images }),
			]);

			expect(chapterUpgradeServiceMock.receivePages).toHaveBeenCalledWith(
				'u1',
				images,
			);
			expectUntouchedChapter();
		});

		it('fails alone when the website does not deliver it', async () => {
			await consumer.handleChapterScrapingFailed([
				kafkaMessage({ ...answer, error: 'SCRAPE_FAILED' }),
			]);

			expect(chapterUpgradeServiceMock.fail).toHaveBeenCalledWith(
				'u1',
				'SCRAPE_FAILED',
			);
			expectUntouchedChapter();
		});

		it('does not stop the batch, nor follow the ordinary path, when it cannot be stored', async () => {
			chapterUpgradeServiceMock.receivePages.mockRejectedValueOnce(
				new Error('database is down'),
			);

			await consumer.handleChapterScrapingCompleted([
				kafkaMessage({ ...answer, images }),
				kafkaMessage({ ...answer, jobId: 'upgrade-u2', images }),
			]);

			expect(
				chapterUpgradeServiceMock.receivePages,
			).toHaveBeenCalledTimes(2);
			expectUntouchedChapter();
		});
	});

	// Kafka can deliver it again after an upgrade or an upload by hand.
	it.each([
		['no request is pending', null, false],
		['another request is pending', 'chapter-chapter-1-2', false],
		['its request is pending', 'chapter-chapter-1-1', true],
	])(
		'replaces the pages of a READY chapter only if they were asked for: %s',
		async (_case, pendingJobId, isReplaced) => {
			chapterEntityRepositoryMock.findOne.mockResolvedValue({
				id: 'chapter-1',
				scrapingStatus: ScrapingStatus.READY,
			});
			pageEntityRepositoryMock.find.mockResolvedValue([]);
			redisClientMock.get.mockImplementation(async (key: string) =>
				key.startsWith('lock:') ? pendingJobId : null,
			);

			await consumer.handleChapterScrapingCompleted([
				kafkaMessage({
					jobId: 'chapter-chapter-1-1',
					chapterId: 'chapter-1',
					images: ['processing/new-1.webp'],
				}),
			]);

			expect(pageEntityRepositoryMock.save).toHaveBeenCalledTimes(
				isReplaced ? 1 : 0,
			);
		},
	);

	describe('handleNewBookScrapingCompleted', () => {
		const scrapedBook = {
			jobId: 'job-1',
			targetUrl: 'https://example.com/one-piece',
			title: 'One Piece',
			chapters: [
				{ title: 'Capítulo 1', url: 'https://example.com/1', index: 1 },
			],
			covers: [
				{ url: 'https://cdn.test/a.jpg', title: 'Volume 1' },
				{ url: 'https://cdn.test/b.jpg', title: '' },
			],
		};

		it('creates the book although it has no bookId yet, and has no lock to release', async () => {
			await consumer.handleNewBookScrapingCompleted([
				kafkaMessage(scrapedBook),
			]);

			expect(bookCreationServiceMock.createBook).toHaveBeenCalledWith(
				expect.objectContaining({
					title: 'One Piece',
					originalUrl: ['https://example.com/one-piece'],
					cover: {
						urlOrigin: 'https://example.com/one-piece',
						urlImgs: [
							{
								url: 'https://cdn.test/a.jpg',
								title: 'Volume 1',
							},
							{
								url: 'https://cdn.test/b.jpg',
								title: 'Cover Image',
							},
						],
					},
				}),
			);
			expect(redisClientMock.del).not.toHaveBeenCalled();
		});

		it('credits the scan groups of the chapters of each language', async () => {
			const scanGroups = [{ name: 'Alfa', url: 'https://alfa.com' }];

			await consumer.handleNewBookScrapingCompleted([
				kafkaMessage({
					jobId: 'job-1',
					targetUrl: 'https://site.com/book',
					title: 'One Piece',
					covers: [],
					chapters: {
						'en-US': [
							{
								title: 'One',
								url: 'https://site.com/1',
								index: 1,
								scanGroups,
							},
						],
					},
				}),
			]);

			expect(scanGroupServiceMock.creditChapters).toHaveBeenCalledWith(
				'book-1',
				[
					expect.objectContaining({
						url: 'https://site.com/1',
						scanGroups,
					}),
				],
			);
		});

		it('forwards sensitiveContent extracted by the script to book creation', async () => {
			await consumer.handleNewBookScrapingCompleted([
				kafkaMessage({
					...scrapedBook,
					sensitiveContent: ['pornografico'],
				}),
			]);

			expect(bookCreationServiceMock.createBook).toHaveBeenCalledWith(
				expect.objectContaining({
					sensitiveContent: ['pornografico'],
				}),
			);
		});

		it('names the job when the book cannot be created and goes on with the batch', async () => {
			bookCreationServiceMock.createBook.mockRejectedValueOnce(
				new Error('database is down'),
			);
			const error = jest.spyOn(Logger.prototype, 'error');

			await consumer.handleNewBookScrapingCompleted([
				kafkaMessage(scrapedBook),
				kafkaMessage({ ...scrapedBook, jobId: 'job-2' }),
			]);

			expect(error).toHaveBeenCalledWith(
				expect.stringMatching(/job-1.*database is down/),
			);
			expect(bookCreationServiceMock.createBook).toHaveBeenCalledTimes(2);
		});

		it('releases the book lock when the message has a bookId', async () => {
			await consumer.handleNewBookScrapingCompleted([
				kafkaMessage({ ...scrapedBook, bookId: 'book-1' }),
			]);

			expect(redisClientMock.del).toHaveBeenCalledWith(
				'lock:scraping:book:book-1',
			);
		});
	});

	describe('handleCoversScrapingFailed', () => {
		const failure = {
			jobId: 'job-1',
			bookId: 'book-1',
			error: 'SCRAPE_FAILED',
			message: 'no cover could be stored',
		};

		it('marks the covers in PROCESS as ERROR so recovery retries them, and logs why', async () => {
			const error = jest.spyOn(Logger.prototype, 'error');

			await consumer.handleCoversScrapingFailed([kafkaMessage(failure)]);

			expect(coverRepositoryMock.update).toHaveBeenCalledWith(
				{
					book: { id: 'book-1' },
					scrapingStatus: ScrapingStatus.PROCESS,
				},
				{ scrapingStatus: ScrapingStatus.ERROR },
			);
			expect(error).toHaveBeenCalledWith(
				expect.stringMatching(/book-1.*no cover could be stored/),
			);
			expect(redisClientMock.del).toHaveBeenCalledWith(
				'lock:scraping:book:book-1',
			);
		});

		it('leaves alone the covers that the job of another website downloads', async () => {
			redisClientMock.get.mockImplementation(async (key: string) =>
				key === 'job_covers:job-1' ? '["https://a.test/1.jpg"]' : null,
			);

			await consumer.handleCoversScrapingFailed([kafkaMessage(failure)]);

			expect(coverRepositoryMock.update.mock.calls).toEqual([
				[
					{
						book: { id: 'book-1' },
						scrapingStatus: ScrapingStatus.PROCESS,
						originalUrl: 'https://a.test/1.jpg',
					},
					{ scrapingStatus: ScrapingStatus.ERROR },
				],
			]);
		});

		it('leaves the covers of every other book alone when bookId is missing', async () => {
			const { bookId: _, ...withoutBook } = failure;

			await consumer.handleCoversScrapingFailed([
				kafkaMessage(withoutBook),
			]);

			expect(coverRepositoryMock.update).not.toHaveBeenCalled();
			expect(redisClientMock.del).not.toHaveBeenCalled();
		});
	});

	describe('handleTextMirroringCompleted', () => {
		const mirrored = (
			urlMap: Record<string, string>,
			format = ContentFormat.HTML,
			source = 'CHAPTER',
		) =>
			kafkaMessage({
				jobId: 'job-1',
				entityId: 'text-1',
				source,
				format,
				urlMap,
			});

		let mirroredText: { content: string } | null | undefined;

		const useChapter = (chapter: {
			content: string;
			contentFormat?: ContentFormat;
		}) => {
			mirroredText = undefined;
			chapterRepositoryMock.updateLocked.mockImplementation(
				async (_id, change) => {
					mirroredText = change(chapter);
					return mirroredText && { ...chapter, ...mirroredText };
				},
			);
		};

		it('points the image to its final file, since the one in processing/ is deleted', async () => {
			useChapter({
				content: '<img src="https://cdn.test/a.png">',
			});

			await consumer.handleTextMirroringCompleted([
				mirrored({
					'https://cdn.test/a.png': 'processing/ab/uuid.jpg',
				}),
			]);

			expect(mirroredText).toEqual({
				content:
					'<img src="https://files.gatuno.test/books/ab/uuid.webp">',
			});
		});

		// Replaced as Markdown, the quote in the address would close the
		// attribute of the image and turn its title into an event handler.
		it('keeps sanitized the HTML of a chapter that was Markdown when the images were requested', async () => {
			const address = 'https://cdn.test/x" title=';
			useChapter({
				content:
					'<img src="https://cdn.test/x" title=" onload=run() " />',
				contentFormat: ContentFormat.HTML,
			});

			await consumer.handleTextMirroringCompleted([
				mirrored(
					{ [address]: 'processing/ab/uuid.jpg' },
					ContentFormat.MARKDOWN,
				),
			]);

			expect(mirroredText).toBeNull();
		});

		it('updates the comment, not a chapter, when the text is a comment', async () => {
			commentRepositoryMock.findById.mockResolvedValue({
				content: '![a](https://cdn.test/a.png)',
			});

			await consumer.handleTextMirroringCompleted([
				mirrored(
					{ 'https://cdn.test/a.png': 'processing/ab/uuid.jpg' },
					ContentFormat.MARKDOWN,
					'COMMENT',
				),
			]);

			expect(commentRepositoryMock.update).toHaveBeenCalledWith(
				'text-1',
				{
					content:
						'![a](https://files.gatuno.test/books/ab/uuid.webp)',
				},
			);
			expect(chapterRepositoryMock.updateLocked).not.toHaveBeenCalled();
		});

		it('does not corrupt a URL that starts with another one, mirrored or not', async () => {
			useChapter({
				content:
					'![](https://cdn.test/1) ![](https://cdn.test/10) ![](https://cdn.test/1?w=2)',
			});

			await consumer.handleTextMirroringCompleted([
				mirrored(
					{
						'https://cdn.test/1': 'processing/aa/one.jpg',
						'https://cdn.test/10': 'processing/bb/ten.jpg',
					},
					ContentFormat.MARKDOWN,
				),
			]);

			expect(mirroredText).toEqual({
				content:
					'![](https://files.gatuno.test/books/aa/one.webp) ![](https://files.gatuno.test/books/bb/ten.webp) ![](https://cdn.test/1?w=2)',
			});
		});

		it.each([
			[
				'an encoded query, without touching the URL next to it',
				'<img src="https://cdn.test/a.jpg?w=800&amp;ssl=1"><img src="https://cdn.test/a.jpg?w=800&amp;ssl=10">',
				'<img src="https://files.gatuno.test/books/ab/uuid.webp"><img src="https://cdn.test/a.jpg?w=800&amp;ssl=10">',
			],
			[
				'every srcset of the tag, which the browser would prefer to src',
				`<img srcset="https://cdn.test/b.jpg 2x" SRC='https:&#x2F;&#x2F;cdn.test/a.jpg?w=800&AMP;ssl=1' data-srcset=https://cdn.test/c.jpg alt="a">`,
				`<img  SRC="https://files.gatuno.test/books/ab/uuid.webp"  alt="a">`,
			],
			[
				'the sources of its picture, but not of another one',
				'<picture><source srcset="https://cdn.test/z.avif"><img src="https://cdn.test/z.jpg"></picture><picture><source srcset="https://cdn.test/a.avif" type="image/avif"><img src="https://cdn.test/a.jpg?w=800&amp;ssl=1"></picture><picture><source srcset="https://cdn.test/z.avif"><img src="https://cdn.test/z.jpg"></picture>',
				'<picture><source srcset="https://cdn.test/z.avif"><img src="https://cdn.test/z.jpg"></picture><picture><source  type="image/avif"><img src="https://files.gatuno.test/books/ab/uuid.webp"></picture><picture><source srcset="https://cdn.test/z.avif"><img src="https://cdn.test/z.jpg"></picture>',
			],
			[
				'the link to the image, but not a URL that has it in its query',
				'<a href="https://cdn.test/a.jpg?w=800&amp;ssl=1"><img src="https://cdn.test/a.jpg?w=800&amp;ssl=1"></a><img src="https://proxy.test/?u=https://cdn.test/a.jpg?w=800&ssl=1">',
				'<a href="https://files.gatuno.test/books/ab/uuid.webp"><img src="https://files.gatuno.test/books/ab/uuid.webp"></a><img src="https://proxy.test/?u=https://cdn.test/a.jpg?w=800&ssl=1">',
			],
			[
				'the image used as a background, keeping the rest of the style',
				`<div style='background:url("https://cdn.test/a.jpg?w=800&amp;ssl=1"), url(https://cdn.test/z.jpg?a=1&b=2)'></div><p style="color:red">A &amp; B</p>`,
				'<div style="background:url(&quot;https://files.gatuno.test/books/ab/uuid.webp&quot;), url(https://cdn.test/z.jpg?a=1&amp;b=2)"></div><p style="color:red">A &amp; B</p>',
			],
			[
				'the image used in the CSS of the chapter, whatever the function',
				`<style>p > a{color:red}.x{background:URL(https://cdn.test/a.jpg?w=800&ssl=1)}</style>https://cdn.test/a.jpg?w=800&ssl=1<i style="background:image-set('https://cdn.test/a.jpg?w=800&ssl=1' 1x)"></i>`,
				`<style>p > a{color:red}.x{background:URL(https://files.gatuno.test/books/ab/uuid.webp)}</style>https://cdn.test/a.jpg?w=800&ssl=1<i style="background:image-set('https://files.gatuno.test/books/ab/uuid.webp' 1x)"></i>`,
			],
			[
				'an image after a self-closed style, keeping the entities of the text',
				'<style/>1 &lt; 2<img src="https://cdn.test/a.jpg?w=800&amp;ssl=1">',
				'<style/>1 &lt; 2<img src="https://files.gatuno.test/books/ab/uuid.webp">',
			],
			[
				'an address with spaces around it, which the browser ignores',
				'<img src=" https://cdn.test/a.jpg?w=800&amp;ssl=1 " srcset="https://cdn.test/b.jpg 2x">',
				'<img src=" https://files.gatuno.test/books/ab/uuid.webp " >',
			],
			[
				'an image after a picture whose mirroring failed',
				'<picture><source srcset="https://cdn.test/z.avif"><img src="https://cdn.test/z.jpg"></picture><img src="https://cdn.test/a.jpg?w=800&amp;ssl=1">',
				'<picture><source srcset="https://cdn.test/z.avif"><img src="https://cdn.test/z.jpg"></picture><img src="https://files.gatuno.test/books/ab/uuid.webp">',
			],
			[
				'nothing of an image whose mirroring failed',
				'<img src="https://cdn.test/failed.jpg" srcset="https://cdn.test/failed-2x.jpg 2x"><img src="https://cdn.test/a.jpg?w=800&amp;ssl=1">',
				'<img src="https://cdn.test/failed.jpg" srcset="https://cdn.test/failed-2x.jpg 2x"><img src="https://files.gatuno.test/books/ab/uuid.webp">',
			],
		])('rewrites %s', async (_case, content, expected) => {
			useChapter({ content });

			await consumer.handleTextMirroringCompleted([
				mirrored({
					'https://cdn.test/a.jpg?w=800&ssl=1':
						'processing/ab/uuid.jpg',
				}),
			]);

			expect(mirroredText).toEqual({ content: expected });
		});

		it('leaves the text alone when no image was mirrored', async () => {
			useChapter({
				content: '<img src="https://cdn.test/a.png">',
			});

			await consumer.handleTextMirroringCompleted([mirrored({})]);

			expect(mirroredText).toBeNull();
		});
	});

	it.each([
		['handleChapterScrapingFailed', 'scraping.chapter.failed'],
		['handleBookScrapingFailed', 'scraping.book.failed'],
	] as const)('subscribes %s to %s', (handler, topic) => {
		expect(
			Reflect.getMetadata(
				PATTERN_METADATA,
				BooksKafkaConsumer.prototype[handler],
			),
		).toEqual([topic]);
	});

	describe('handleChapterScrapingFailed', () => {
		const failure = {
			jobId: 'job-1',
			chapterId: 'chapter-1',
			error: 'SCRAPE_FAILED',
			message: 'timeout waiting for selector',
		};

		beforeEach(() => {
			redisClientMock.get.mockResolvedValue(failure.jobId);
			chapterEntityRepositoryMock.findOne.mockResolvedValue({
				id: 'chapter-1',
				scrapingStatus: ScrapingStatus.PROCESS,
				book: { id: 'book-1' },
			});
		});

		it('marks the chapter as ERROR so the recovery scheduler retries it', async () => {
			await consumer.handleChapterScrapingFailed([kafkaMessage(failure)]);

			expect(chapterEntityRepositoryMock.update).toHaveBeenCalledWith(
				expect.objectContaining({ id: 'chapter-1' }),
				{ scrapingStatus: ScrapingStatus.ERROR },
			);
		});

		it('tells the clients why the scraping failed', async () => {
			await consumer.handleChapterScrapingFailed([kafkaMessage(failure)]);

			expect(eventEmitterMock.emit).toHaveBeenCalledWith(
				BookEvents.SCRAPING_FAILED,
				{
					chapterId: 'chapter-1',
					bookId: 'book-1',
					error: 'timeout waiting for selector',
				},
			);
		});

		it('keeps the pages the chapter already has', async () => {
			await consumer.handleChapterScrapingFailed([kafkaMessage(failure)]);

			expect(chapterEntityRepositoryMock.update).toHaveBeenCalled();
			expect(pageEntityRepositoryMock.delete).not.toHaveBeenCalled();
			expect(pageEntityRepositoryMock.save).not.toHaveBeenCalled();
		});

		// The next attempt uses another website only when this is recorded.
		it.each<[string, () => Promise<void>]>([
			[
				'could not read the page',
				() =>
					consumer.handleChapterScrapingFailed([
						kafkaMessage(failure),
					]),
			],
			[
				'found no image',
				() =>
					consumer.handleChapterScrapingCompleted([
						kafkaMessage({ chapterId: 'chapter-1', images: [] }),
					]),
			],
		])('blames the website when the scraper %s', async (_name, answer) => {
			chapterEntityRepositoryMock.findOne.mockResolvedValue({
				id: 'chapter-1',
				originalUrl: 'https://a.test/1',
			});

			await answer();

			expect(chapterSourceServiceMock.markFailed).toHaveBeenCalledWith(
				'chapter-1',
				'https://a.test/1',
			);
		});

		it.each(['jobId', 'job_id'])(
			'keeps waiting for the last request when an earlier one completes (%s)',
			async (field) => {
				redisClientMock.get.mockImplementation(async (key: string) =>
					key === 'lock:scraping:chapter:chapter-1'
						? 'job-of-the-next-source'
						: null,
				);

				await consumer.handleChapterScrapingCompleted([
					kafkaMessage({
						[field]: 'job-1',
						chapterId: 'chapter-1',
						images: ['processing/new-1.webp'],
					}),
				]);

				expect(redisClientMock.del).not.toHaveBeenCalledWith(
					'lock:scraping:chapter:chapter-1',
				);
			},
		);

		it('keeps waiting for the last request when an earlier one fails', async () => {
			redisClientMock.get.mockResolvedValue('job-of-the-next-source');

			await consumer.handleChapterScrapingFailed([kafkaMessage(failure)]);

			expect(redisClientMock.del).not.toHaveBeenCalled();
		});

		it('releases the chapter lock even when the status cannot be saved', async () => {
			chapterEntityRepositoryMock.update.mockRejectedValue(
				new Error('database is down'),
			);

			await consumer.handleChapterScrapingFailed([kafkaMessage(failure)]);

			expect(redisClientMock.del).toHaveBeenCalledWith(
				'lock:scraping:chapter:chapter-1',
			);
		});

		it('ignores a late failure of a chapter that is already READY or gone', async () => {
			chapterEntityRepositoryMock.update.mockResolvedValue({
				affected: 0,
			});

			await consumer.handleChapterScrapingFailed([kafkaMessage(failure)]);

			expect(chapterEntityRepositoryMock.update).toHaveBeenCalledWith(
				{ id: 'chapter-1', scrapingStatus: Not(ScrapingStatus.READY) },
				expect.anything(),
			);
			expect(eventEmitterMock.emit).not.toHaveBeenCalled();
		});

		it('skips a message without chapterId and handles the rest of the batch', async () => {
			await consumer.handleChapterScrapingFailed([
				kafkaMessage({ jobId: 'job-0', error: 'SCRAPE_FAILED' }),
				kafkaMessage(failure),
			]);

			expect(chapterEntityRepositoryMock.update).toHaveBeenCalledTimes(1);
			expect(redisClientMock.del).toHaveBeenCalledTimes(1);
		});
	});

	describe('handleBookScrapingFailed', () => {
		it('releases the book lock so the next update is not blocked until its TTL', async () => {
			await consumer.handleBookScrapingFailed([
				kafkaMessage({
					jobId: 'job-1',
					bookId: 'book-1',
					error: 'SCRAPE_FAILED',
					message: 'site is down',
				}),
			]);

			expect(redisClientMock.del).toHaveBeenCalledWith(
				'lock:scraping:book:book-1',
			);
		});

		it('accepts the failure of a new book, which has no bookId and no lock', async () => {
			await expect(
				consumer.handleBookScrapingFailed([
					kafkaMessage({
						jobId: 'job-1',
						error: 'SCRAPE_FAILED',
						message: 'site is down',
					}),
				]),
			).resolves.toBeUndefined();

			expect(redisClientMock.del).not.toHaveBeenCalled();
		});
	});
});
