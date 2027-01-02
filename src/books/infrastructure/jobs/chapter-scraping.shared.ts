import { UpgradeImageUpdate } from '@books/application/ports/chapter-upgrade-repository.interface';
import {
	IPageRepository,
	I_PAGE_REPOSITORY,
	PageImage,
} from '@books/application/ports/page-repository.interface';
import { ChapterSourceService } from '@books/application/services/chapter-source.service';
import { BookEvents } from '@books/domain/constants/events.constant';
import { Chapter as DomainChapter } from '@books/domain/entities/chapter';
import { ChapterSource } from '@books/domain/entities/chapter-source';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ClientKafka } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { RedisService } from '@src/infrastructure/redis/redis.service';
import { WebsiteService } from '@src/websites/application/services/website.service';
import { lastValueFrom } from 'rxjs';
import { Not, Repository } from 'typeorm';

/**
 * Tempo padrão que o Kafka guarda uma mensagem: depois dele, um pedido que não
 * foi atendido não está mais na fila.
 */
const PENDING_REQUEST_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Marca, no `jobId`, o pedido de uma segunda versão de um capítulo pronto. */
export const UPGRADE_JOB_PREFIX = 'upgrade-';

/** O scraper apaga a mesma chave quando não consegue responder. */
export const pendingChapterRequestKey = (chapterId: string): string =>
	`lock:scraping:chapter:${chapterId}`;

export type ChapterPageInput =
	| string
	| { originalUrl?: string; original_url?: string; path: string };

interface ScrapedImagesDestination {
	store(images: PageImage[]): Promise<void>;
	/** Recebe os resultados que chegaram durante a gravação. */
	update(updates: UpgradeImageUpdate[]): Promise<void>;
}

interface OptimizedPageData extends Partial<PageImage> {
	originalPath: string;
	parts?: PageImage[];
}

/**
 * Serviço compartilhado para processamento de scraping de capítulos.
 * Elimina duplicação de código entre ChapterScrapingJob e FixChapterProcessor.
 */
@Injectable()
export class ChapterScrapingSharedService implements OnModuleInit {
	private readonly logger = new Logger(ChapterScrapingSharedService.name);

	constructor(
		@Inject(I_PAGE_REPOSITORY)
		private readonly pageRepository: IPageRepository,
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
		@Inject('SCRAPER_SERVICE')
		private readonly scraperClient: ClientKafka,
		private readonly websiteService: WebsiteService,
		private readonly redisService: RedisService,
		private readonly eventEmitter: EventEmitter2,
		private readonly chapterSourceService: ChapterSourceService,
	) {}

	onModuleInit() {
		// Conecta em background para não bloquear o bootstrap da API
		this.scraperClient.connect().catch((error) => {
			this.logger.error(
				`[ChapterScrapingSharedService] Falha ao conectar ao Scraper Kafka em background: ${error instanceof Error ? error.message : String(error)}`,
			);
		});
	}

	/**
	 * Processa o scraping de páginas de um capítulo (direto).
	 * @deprecated Use requestScrapingViaGo para o novo fluxo com microserviço Go
	 */
	processChapterPages(
		chapter: Chapter,
		_minPages?: number,
	): Promise<boolean> {
		this.logger.warn(
			`Processamento direto de capítulos está desativado. Use o microserviço Go. Capítulo: ${chapter.id}`,
		);
		return Promise.resolve(false);
	}

	/**
	 * Dispara a solicitação de scraping para o microserviço em Go via Kafka.
	 */
	async requestScrapingViaGo(
		chapter: Chapter,
		useFlareSolverr = false,
	): Promise<boolean> {
		try {
			const book = chapter.book;
			await this.chooseSource(chapter);
			if (!chapter.originalUrl) {
				this.logger.error(
					`Capítulo ${chapter.id} não possui URL original para scraping.`,
				);
				await this.failChapterScraping(
					chapter.id,
					'Capítulo sem URL original',
				);
				return false;
			}
			const host = new URL(chapter.originalUrl).hostname;
			const websiteConfig = await this.websiteService.getByUrl(host);

			if (!websiteConfig) {
				this.logger.warn(
					`No scraping configuration found for website: ${host}`,
				);
				await this.failChapterScraping(
					chapter.id,
					`Website ${host} não cadastrado`,
				);
				return false;
			}

			if (!websiteConfig.isActive) {
				this.logger.warn(
					`Website ${host} is inactive for scraping. Skipping chapter ${chapter.id}.`,
				);
				await this.failChapterScraping(
					chapter.id,
					`Website ${host} inativo`,
				);
				return false;
			}

			this.emitStartedEvent(chapter);

			const payload = {
				jobId: `chapter-${chapter.id}-${Date.now()}`,
				chapterId: chapter.id,
				bookId: book?.id,
				targetUrl: chapter.originalUrl,
				websiteId: websiteConfig.id,
				chapterSpecificSelector: chapter.specificSelector,
				useFlareSolverr: useFlareSolverr ? true : undefined,
				uploadTarget: {
					bucket: StorageBucket.PROCESSING,
				},
			};

			await lastValueFrom(
				this.scraperClient.emit('scraping.chapter.requested', payload),
			);
			await this.redisService
				.getClient()
				.set(
					pendingChapterRequestKey(chapter.id),
					payload.jobId,
					'EX',
					PENDING_REQUEST_TTL_SECONDS,
				);
			this.logger.debug(
				`Solicitação de scraping enviada para o microserviço Go: Capítulo ${chapter.id}`,
			);

			return true;
		} catch (error) {
			const errorMessage =
				error instanceof Error ? error.message : String(error);
			this.logger.error(
				`Falha ao disparar scraping do capítulo ${chapter.id}: ${errorMessage}`,
			);

			// A pending key belongs to an earlier request, still without an answer.
			await this.failChapterScraping(chapter.id, errorMessage);
			return false;
		}
	}

	/** The answer to a pending request would bring the pages of another source. */
	private async chooseSource(chapter: Chapter): Promise<void> {
		const [isFree] = await this.withoutPendingRequest([chapter]);
		if (!isFree) return;
		await this.chapterSourceService.useBestSource(chapter);
	}

	/** Asks for another version of a chapter, which keeps its pages meanwhile. */
	async requestUpgradeViaGo(
		upgradeId: string,
		chapter: DomainChapter,
		source: Pick<ChapterSource, 'url' | 'specificSelector'>,
	): Promise<void> {
		const website = await this.websiteService.getByUrl(
			new URL(source.url).hostname,
		);
		await lastValueFrom(
			this.scraperClient.emit('scraping.chapter.requested', {
				jobId: `${UPGRADE_JOB_PREFIX}${upgradeId}`,
				chapterId: chapter.id,
				bookId: chapter.book?.id,
				targetUrl: source.url,
				websiteId: website?.id,
				chapterSpecificSelector: source.specificSelector,
				uploadTarget: {
					bucket: StorageBucket.PROCESSING,
				},
			}),
		);
	}

	async hasPendingRequest(chapterId: string): Promise<boolean> {
		const request = await this.findPendingRequest(chapterId);
		return request !== null;
	}

	private findPendingRequest(chapterId: string): Promise<string | null> {
		return this.redisService
			.getClient()
			.get(pendingChapterRequestKey(chapterId));
	}

	/**
	 * Uma conclusão reentregue desfaria em silêncio a troca das páginas por uma
	 * versão melhor, ou por páginas enviadas à mão.
	 */
	private async isStaleCompletion(
		chapter: Chapter,
		jobId?: string,
	): Promise<boolean> {
		if (chapter.scrapingStatus !== ScrapingStatus.READY) return false;
		const request = await this.findPendingRequest(chapter.id);
		return !request || request !== jobId;
	}

	/**
	 * Retira os capítulos cujo pedido o scraper ainda não respondeu, por estar na
	 * fila ou em andamento: pedir de novo só gastaria uma tentativa.
	 */
	async withoutPendingRequest(chapters: Chapter[]): Promise<Chapter[]> {
		if (chapters.length === 0) return [];
		const requests = await this.redisService
			.getClient()
			.mget(chapters.map(({ id }) => pendingChapterRequestKey(id)));
		return chapters.filter((_chapter, index) => !requests[index]);
	}

	/**
	 * Emite evento de início do scraping
	 */
	emitStartedEvent(chapter: Chapter): void {
		this.eventEmitter.emit(BookEvents.SCRAPING_STARTED, {
			chapterId: chapter.id,
			bookId: chapter.book?.id,
		});
	}

	/**
	 * Emite evento de falha no scraping
	 */
	emitFailedEvent(chapter: Chapter, error: string): void {
		this.eventEmitter.emit(BookEvents.SCRAPING_FAILED, {
			chapterId: chapter.id,
			bookId: chapter.book?.id,
			error,
		});
	}

	/**
	 * Marca como ERROR um capítulo cujo scraping falhou, para que a recuperação
	 * tente de novo. As páginas existentes não são alteradas. Devolve o capítulo
	 * marcado, ou `null` se a falha foi ignorada.
	 */
	async failChapterScraping(
		chapterId: string,
		error: string,
	): Promise<Chapter | null> {
		// Na primeira assinatura do tópico o consumer lê as falhas antigas ainda
		// retidas, e uma mensagem pode ser reentregue: nenhuma das duas pode
		// derrubar um capítulo que já foi concluído depois dela. É um UPDATE direto
		// porque o save() compara com uma réplica, que pode estar atrasada.
		const { affected } = await this.chapterRepository.update(
			{ id: chapterId, scrapingStatus: Not(ScrapingStatus.READY) },
			{ scrapingStatus: ScrapingStatus.ERROR },
		);
		if (!affected) {
			this.logger.warn(
				`Falha de scraping ignorada: capítulo ${chapterId} já concluído ou inexistente.`,
			);
			return null;
		}

		const chapter = await this.chapterRepository.findOne({
			where: { id: chapterId },
			relations: ['book'],
			comment: 'force_master',
		});
		if (!chapter) return null;

		this.emitFailedEvent(chapter, error);
		return chapter;
	}

	/**
	 * Registra que o site não entregou o capítulo, para a próxima tentativa usar
	 * outro. Uma falha nossa, como a do Kafka, não diz nada sobre o site.
	 */
	async failSource(chapterId: string, error: string): Promise<void> {
		const chapter = await this.failChapterScraping(chapterId, error);
		if (!chapter) return;
		await this.chapterSourceService.markFailed(
			chapterId,
			chapter.originalUrl,
		);
	}

	/**
	 * Libera o capítulo quando o pedido pendente é respondido. A resposta de um
	 * pedido anterior não libera: o último ainda vai trazer as páginas da fonte
	 * atual.
	 */
	async releasePendingRequest(
		chapterId: string,
		jobId?: string,
	): Promise<void> {
		const redis = this.redisService.getClient();
		const key = pendingChapterRequestKey(chapterId);
		if (jobId && (await redis.get(key)) !== jobId) return;
		await redis.del(key);
	}

	/**
	 * Método legado mantido para compatibilidade.
	 * @deprecated Use finalizeChapterScraping
	 */
	async saveExtractedPages(
		chapter: Chapter,
		images: ChapterPageInput[],
	): Promise<void> {
		return this.finalizeChapterScraping(chapter.id, images);
	}

	/**
	 * Finaliza o scraping, atualizando as páginas no banco de dados.
	 * Suporta atualização otimizada (sem deletar tudo) se o número de páginas for igual.
	 */
	async finalizeChapterScraping(
		chapterId: string,
		pagesPaths: ChapterPageInput[],
		jobId?: string,
	): Promise<void> {
		const chapter = await this.chapterRepository.findOne({
			where: { id: chapterId },
			relations: ['book'],
			comment: 'force_master',
		});

		if (!chapter) {
			this.logger.error(
				`Capítulo ${chapterId} não encontrado para finalização.`,
			);
			return;
		}

		if (await this.isStaleCompletion(chapter, jobId)) {
			this.logger.warn(
				`Conclusão antiga ignorada: capítulo ${chapterId} já concluído (Job: ${jobId ?? 'N/A'}).`,
			);
			return;
		}

		const images = await this.storeScrapedImages(pagesPaths, {
			store: (pages) =>
				this.pageRepository.replaceChapterPages(chapter.id, pages),
			update: (updates) => this.pageRepository.updateBatch(updates),
		});

		// Not the whole chapter: replacing the pages changed it since it was read.
		await this.chapterRepository.save({
			id: chapter.id,
			book: chapter.book,
			scrapingStatus: ScrapingStatus.READY,
			retries: 0,
			failureReportedAt: null,
		});
		await this.chapterSourceService.clearFailures(chapter.id);

		this.eventEmitter.emit(BookEvents.SCRAPING_COMPLETED, {
			chapterId: chapter.id,
			bookId: chapter.book?.id,
			pagesCount: images.length,
		});
	}

	/**
	 * Entrega as imagens raspadas ao destino, já com os resultados do processamento
	 * que chegaram antes ou durante a gravação.
	 */
	async storeScrapedImages(
		pagesPaths: ChapterPageInput[],
		destination: ScrapedImagesDestination,
	): Promise<PageImage[]> {
		const originalPaths = pagesPaths.map((item) =>
			this.toProcessingPath(typeof item === 'string' ? item : item.path),
		);
		const optimizedData = await this.findOptimizedData(originalPaths);
		const images = optimizedData.flatMap(
			(data): PageImage[] =>
				data.parts ?? [
					{
						path: data.path || data.originalPath,
						metadata: data.metadata,
					},
				],
		);

		this.logger.debug(`Gravando ${images.length} páginas raspadas.`);
		await destination.store(images);
		await this.applyLateResults(
			optimizedData
				.filter((data) => !data.path)
				.map((data) => data.originalPath),
			destination,
		);

		const redis = this.redisService.getClient();
		await Promise.all(
			originalPaths.map((path) =>
				redis.del(`pending_optimization:${path}`),
			),
		).catch(() => {});
		return images;
	}

	/**
	 * Normalização robusta: garante que o path usado no Redis comece com 'processing/'
	 * e não tenha prefixos de buckets conhecidos duplicados.
	 */
	private toProcessingPath(path: string): string {
		const lookupPath = path.replace(/^(books|processing)\//, '');
		return lookupPath.startsWith('processing/')
			? lookupPath
			: `processing/${lookupPath}`;
	}

	/** Mapeia os caminhos otimizados se existirem no Redis */
	private findOptimizedData(
		originalPaths: string[],
	): Promise<OptimizedPageData[]> {
		const redis = this.redisService.getClient();
		return Promise.all(
			originalPaths.map(async (originalPath) => {
				const cached = await redis.get(
					`pending_optimization:${originalPath}`,
				);
				if (!cached) return { originalPath };
				try {
					const data = JSON.parse(cached) as Partial<PageImage> & {
						parts?: PageImage[];
					};
					return { originalPath, ...data };
				} catch (_e) {
					return { originalPath };
				}
			}),
		);
	}

	/**
	 * Um resultado que chegou entre a leitura do Redis e a gravação das páginas
	 * não encontrou página para atualizar, e o file-processor não o reenvia.
	 */
	private async applyLateResults(
		originalPaths: string[],
		destination: ScrapedImagesDestination,
	): Promise<void> {
		const results = await this.findOptimizedData(originalPaths);
		const updates = results.flatMap(({ originalPath, path, ...result }) =>
			path ? [{ oldPath: originalPath, newPath: path, ...result }] : [],
		);
		if (updates.length === 0) return;
		await destination.update(updates);
	}
}
