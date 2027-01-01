import { ChapterSourceService } from '@books/application/services/chapter-source.service';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DelayedError, Job } from 'bullmq';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { DataSource, Not, Repository } from 'typeorm';
import { ChapterScrapingSharedService } from './chapter-scraping.shared';

const QUEUE_NAME = 'chapter-scraping';

@Processor(QUEUE_NAME, { lockDuration: 120000 })
export class ChapterScrapingJob extends WorkerHost implements OnModuleInit {
	private readonly logger = new Logger(ChapterScrapingJob.name);

	constructor(
		@InjectRepository(Chapter)
		readonly _chapterRepository: Repository<Chapter>,
		private readonly dataSource: DataSource,
		private readonly configService: AppConfigService,
		private readonly chapterScrapingShared: ChapterScrapingSharedService,
		private readonly chapterSourceService: ChapterSourceService,
	) {
		super();
	}

	onModuleInit() {
		const concurrency = this.configService.queueConcurrency.chapterScraping;
		this.worker.concurrency = concurrency;
		this.logger.log(`Worker initialized with concurrency: ${concurrency}`);
	}

	@OnWorkerEvent('ready')
	onReady() {
		this.logger.log('Worker is ready and listening for jobs');
	}

	@OnWorkerEvent('error')
	onError(error: Error) {
		this.logger.error(`Worker error: ${error.message}`, error.stack);
	}

	async process(job: Job<string>, token?: string): Promise<void> {
		const chapterId = job.data;
		await this.waitForBetterSource(job, token);
		this.logger.debug(
			`Iniciando processamento do job: ${job.id} para o capítulo: ${chapterId}`,
		);
		const startTime = Date.now();

		const queryRunner = this.dataSource.createQueryRunner();
		await queryRunner.connect();

		try {
			// Não fica no evento `active`: o BullMQ não espera por ele, e um
			// ERROR gravado abaixo poderia ser trocado por PROCESS.
			const { affected } = await queryRunner.manager.update(
				Chapter,
				{ id: chapterId, scrapingStatus: Not(ScrapingStatus.READY) },
				{
					scrapingStatus: ScrapingStatus.PROCESS,
					retries: () => 'retries + 1',
					failureReportedAt: null,
				},
			);

			const chapter = await queryRunner.manager.findOne(Chapter, {
				where: { id: chapterId },
				relations: ['book', 'pages'],
				comment: 'force_master',
			});

			if (!chapter) {
				this.logger.error(
					`Capítulo com ID ${chapterId} não encontrado. Job ${job.id} falhará.`,
				);
				throw new NotFoundException(
					`Capítulo com ID ${chapterId} não encontrado.`,
				);
			}

			if (!affected) {
				this.logger.debug(
					`Capítulo ${chapterId} já concluído, ignorando o job ${job.id}`,
				);
				return;
			}

			await this.chapterScrapingShared.requestScrapingViaGo(chapter);

			const endTime = Date.now();
			this.logger.debug(
				`Job ${job.id} finalizado. Tempo total: ${(endTime - startTime) / 1000}s`,
			);
		} finally {
			await queryRunner.release();
		}
	}

	private async waitForBetterSource(
		job: Job<string>,
		token?: string,
	): Promise<void> {
		const delay = await this.chapterSourceService.timeToWait(
			job.data,
			Date.now() - job.timestamp,
		);
		if (delay === 0) return;

		await job.moveToDelayed(Date.now() + delay, token);
		// Tells BullMQ that the job was neither completed nor failed.
		throw new DelayedError();
	}

	@OnWorkerEvent('failed')
	async onFailed(job: Job<string>): Promise<void> {
		const chapterId = job.data;
		this.logger.error(
			`Job with id ${job.id} FAILED! Attempt Number ${job.attemptsMade} for chapter ID: ${chapterId}`,
		);

		try {
			await this.chapterScrapingShared.failChapterScraping(
				chapterId,
				job.failedReason || 'Unknown error',
			);
		} catch (error) {
			this.logger.error(
				`Erro ao registrar a falha do capítulo ${chapterId}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}
}
