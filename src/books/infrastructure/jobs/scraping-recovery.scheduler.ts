import { BookEvents } from '@books/domain/constants/events.constant';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Cover } from '@books/infrastructure/database/entities/cover.entity';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { CronJob } from 'cron';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import {
	FindOperator,
	IsNull,
	LessThan,
	MoreThanOrEqual,
	Repository,
} from 'typeorm';
import { BookUpdateJobService } from './book-update.service';
import { ChapterScrapingService } from './chapter-scraping.service';
import { ChapterScrapingSharedService } from './chapter-scraping.shared';
import { CoverImageService } from './cover-image.service';

const CRON_JOB_NAME = 'scraping-recovery-cron';

/**
 * Job agendado para recuperar scrapings que falharam ou travaram, re-scrapeando
 * a partir da URL externa. Para reprocessar bytes que já estão no S3 (sem
 * metadados/variantes), ver ImageReprocessingCron.
 */
@Injectable()
export class ScrapingRecoveryScheduler implements OnModuleInit {
	private readonly logger = new Logger(ScrapingRecoveryScheduler.name);

	constructor(
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
		@InjectRepository(Cover)
		private readonly coverRepository: Repository<Cover>,
		@InjectRepository(Book)
		private readonly bookRepository: Repository<Book>,
		private readonly chapterScrapingService: ChapterScrapingService,
		private readonly chapterScrapingShared: ChapterScrapingSharedService,
		private readonly coverImageService: CoverImageService,
		private readonly bookUpdateJobService: BookUpdateJobService,
		private readonly configService: AppConfigService,
		private readonly schedulerRegistry: SchedulerRegistry,
		private readonly eventEmitter: EventEmitter2,
	) {}

	onModuleInit() {
		if (!this.configService.scrapingRecovery?.enabled) {
			this.logger.log('Scraping recovery is disabled');
			return;
		}

		const cronExpression =
			this.configService.scrapingRecovery.cronExpression;
		this.logger.log(
			`Registering scraping recovery cron job with expression: ${cronExpression}`,
		);

		const job = new CronJob(cronExpression, () => {
			this.handleRecovery().catch((error) => {
				this.logger.error(
					`Scraping recovery job failed: ${error instanceof Error ? error.message : String(error)}`,
				);
			});
		});

		this.schedulerRegistry.addCronJob(CRON_JOB_NAME, job);
		job.start();
	}

	/**
	 * Executa a lógica de recuperação
	 */
	async handleRecovery(): Promise<void> {
		this.logger.log('Starting scraping recovery check...');

		await Promise.all([
			this.recoverChapters(),
			this.recoverCovers(),
			this.recoverBooksWithoutCovers(),
			this.cleanStuckJobs(),
		]);

		this.logger.log('Scraping recovery check completed');
	}

	/**
	 * Recupera capítulos em estado de erro
	 */
	private async recoverChapters(): Promise<void> {
		const maxRetries = this.configService.scrapingRecovery.maxRetries;

		const failedChapters = await this.chapterRepository.find({
			where: {
				scrapingStatus: ScrapingStatus.ERROR,
				retries: LessThan(maxRetries),
			},
			relations: ['book'],
		});

		if (failedChapters.length > 0) {
			this.logger.log(
				`Recovering ${failedChapters.length} failed chapters`,
			);
			for (const chapter of failedChapters) {
				await this.chapterScrapingService.addChapterToQueue(chapter.id);
			}
		}

		// Notificar falhas permanentes
		const permanentFailures = await this.chapterRepository.find({
			where: {
				scrapingStatus: ScrapingStatus.ERROR,
				retries: MoreThanOrEqual(maxRetries),
				failureReportedAt: IsNull(),
			},
			relations: ['book'],
		});

		for (const chapter of permanentFailures) {
			const claimed = await this.claimFailureReport(
				this.chapterRepository,
				{
					id: chapter.id,
					scrapingStatus: ScrapingStatus.ERROR,
					retries: MoreThanOrEqual(maxRetries),
					failureReportedAt: IsNull(),
				},
			);
			if (!claimed) continue;

			this.eventEmitter.emit(BookEvents.SCRAPING_PERMANENT_FAILURE, {
				entityType: 'chapter',
				entityId: chapter.id,
				bookId: chapter.book?.id,
				retries: chapter.retries,
				error: 'Max retries reached',
			});
		}
	}

	/**
	 * Recupera livros que possuem URL original mas não possuem nenhuma capa
	 */
	private async recoverBooksWithoutCovers(): Promise<void> {
		const booksWithoutCovers = await this.bookRepository
			.createQueryBuilder('book')
			.leftJoin('book.covers', 'cover')
			.where('cover.id IS NULL')
			.andWhere('book.originalUrl IS NOT NULL')
			.select(['book.id'])
			.getMany();

		const booksToQueue = booksWithoutCovers.filter(
			(book) => book.originalUrl && book.originalUrl.length > 0,
		);

		if (booksToQueue.length > 0) {
			this.logger.log(
				`Found ${booksToQueue.length} books without covers. Re-enqueuing for update...`,
			);
			const bookIds = booksToQueue.map((book) => book.id);
			await this.bookUpdateJobService.addBooksToUpdateQueue(bookIds);
		}
	}

	/**
	 * Recupera capas em estado de erro
	 */
	private async recoverCovers(): Promise<void> {
		const maxRetries = this.configService.scrapingRecovery.maxRetries;

		const failedCovers = await this.coverRepository.find({
			where: {
				scrapingStatus: ScrapingStatus.ERROR,
				retries: LessThan(maxRetries),
			},
			relations: ['book'],
		});

		if (failedCovers.length > 0) {
			this.logger.log(`Recovering ${failedCovers.length} failed covers`);
			for (const cover of failedCovers) {
				await this.coverImageService.addCoverToQueueById(cover.id);
			}
		}

		// Notificar falhas permanentes
		const permanentFailures = await this.coverRepository.find({
			where: {
				scrapingStatus: ScrapingStatus.ERROR,
				retries: MoreThanOrEqual(maxRetries),
				failureReportedAt: IsNull(),
			},
			relations: ['book'],
		});

		for (const cover of permanentFailures) {
			const claimed = await this.claimFailureReport(
				this.coverRepository,
				{
					id: cover.id,
					scrapingStatus: ScrapingStatus.ERROR,
					retries: MoreThanOrEqual(maxRetries),
					failureReportedAt: IsNull(),
				},
			);
			if (!claimed) continue;

			this.eventEmitter.emit(BookEvents.SCRAPING_PERMANENT_FAILURE, {
				entityType: 'cover',
				entityId: cover.id,
				bookId: cover.book?.id,
				retries: cover.retries,
				error: 'Max retries reached',
			});
		}
	}

	/**
	 * Limpa jobs que ficaram presos em status PROCESS
	 */
	private async cleanStuckJobs(): Promise<void> {
		const thresholdHours =
			this.configService.scrapingRecovery.stuckThresholdHours;
		const maxRetries = this.configService.scrapingRecovery.maxRetries;
		const stuckDate = new Date();
		stuckDate.setHours(stuckDate.getHours() - thresholdHours);

		// Capítulos presos
		const unansweredChapters = await this.chapterRepository.find({
			where: {
				scrapingStatus: ScrapingStatus.PROCESS,
				updatedAt: LessThan(stuckDate),
			},
			relations: ['book'],
		});
		const stuckChapters =
			await this.chapterScrapingShared.withoutPendingRequest(
				unansweredChapters,
			);

		if (stuckChapters.length > 0) {
			this.logger.warn(
				`Found ${stuckChapters.length} stuck chapters. Processing recovery...`,
			);
			for (const chapter of stuckChapters) {
				if (chapter.retries < maxRetries) {
					await this.chapterScrapingService.addChapterToQueue(
						chapter.id,
					);
				} else {
					const claimed = await this.claimFailureReport(
						this.chapterRepository,
						{
							id: chapter.id,
							scrapingStatus: ScrapingStatus.PROCESS,
							retries: MoreThanOrEqual(maxRetries),
							updatedAt: LessThan(stuckDate),
						},
					);
					if (!claimed) continue;

					this.eventEmitter.emit(
						BookEvents.SCRAPING_PERMANENT_FAILURE,
						{
							entityType: 'chapter',
							entityId: chapter.id,
							bookId: chapter.book?.id,
							retries: chapter.retries,
							error: 'Max retries reached from stuck PROCESS state',
						},
					);
				}
			}
		}

		// Capas presas
		const stuckCovers = await this.coverRepository.find({
			where: {
				scrapingStatus: ScrapingStatus.PROCESS,
				updatedAt: LessThan(stuckDate),
			},
			relations: ['book'],
		});

		if (stuckCovers.length > 0) {
			this.logger.warn(
				`Found ${stuckCovers.length} stuck covers. Processing recovery...`,
			);
			for (const cover of stuckCovers) {
				if (cover.retries < maxRetries) {
					await this.coverImageService.addCoverToQueueById(cover.id);
				} else {
					const claimed = await this.claimFailureReport(
						this.coverRepository,
						{
							id: cover.id,
							scrapingStatus: ScrapingStatus.PROCESS,
							retries: MoreThanOrEqual(maxRetries),
							updatedAt: LessThan(stuckDate),
						},
					);
					if (!claimed) continue;

					this.eventEmitter.emit(
						BookEvents.SCRAPING_PERMANENT_FAILURE,
						{
							entityType: 'cover',
							entityId: cover.id,
							bookId: cover.book?.id,
							retries: cover.retries,
							error: 'Max retries reached from stuck PROCESS state',
						},
					);
				}
			}
		}
	}

	/**
	 * Registra a falha permanente antes do aviso. O UPDATE condicional faz só uma
	 * instância da API avisar, mesmo que a leitura venha de uma réplica atrasada.
	 */
	private async claimFailureReport(
		repository: Repository<Chapter> | Repository<Cover>,
		criteria: {
			id: string;
			scrapingStatus: ScrapingStatus;
			retries: FindOperator<number>;
			failureReportedAt?: FindOperator<Date>;
			updatedAt?: FindOperator<Date>;
		},
	): Promise<boolean> {
		const { affected } = await repository.update(criteria, {
			scrapingStatus: ScrapingStatus.ERROR,
			failureReportedAt: new Date(),
		});
		return Boolean(affected);
	}
}
