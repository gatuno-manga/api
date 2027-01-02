import { RedisService } from '@/infrastructure/redis/redis.service';
import { CreateAuthorDto } from '@books/application/dto/create-author.dto';
import { CreateBookDto } from '@books/application/dto/create-book.dto';
import {
	IBookRepository,
	I_BOOK_REPOSITORY,
} from '@books/application/ports/book-repository.interface';
import {
	IChapterCommentRepository,
	I_CHAPTER_COMMENT_REPOSITORY,
} from '@books/application/ports/chapter-comment-repository.interface';
import {
	IChapterRepository,
	I_CHAPTER_REPOSITORY,
} from '@books/application/ports/chapter-repository.interface';
import {
	ICoverRepository,
	I_COVER_REPOSITORY,
} from '@books/application/ports/cover-repository.interface';
import {
	BookContentUpdateService,
	ScrapedChapter,
} from '@books/application/services/book-content-update.service';
import { BookCreationService } from '@books/application/services/book-creation.service';
import { ChapterUpgradeService } from '@books/application/services/chapter-upgrade.service';
import { CoverSelectionService } from '@books/application/services/cover-selection.service';
import {
	ScanGroupService,
	ScrapedScanGroup,
} from '@books/application/services/scan-group.service';
import { DEFAULT_LANGUAGE_CODE } from '@books/domain/constants/chapter.constants';
import { Book } from '@books/domain/entities/book';
import { Cover } from '@books/domain/entities/cover';
import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import {
	ChapterScrapingSharedService,
	UPGRADE_JOB_PREFIX,
} from '@books/infrastructure/jobs/chapter-scraping.shared';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { MediaUrlService } from '@common/services/media-url.service';
import { replaceHtmlUrls } from '@common/utils/html.utils';
import { toProcessedImagePath } from '@common/utils/image.utils';
import { replaceUrl } from '@common/utils/url.utils';
import { Controller, Inject, Logger } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import { KafkaMessage } from 'kafkajs';
import { ImageMetadata } from 'src/common/domain/value-objects/image-metadata.vo';
import { ImageVariant } from 'src/common/domain/value-objects/image-variant.vo';

interface ScrapingBookCompletedPayload {
	jobId?: string;
	job_id?: string;
	bookId?: string;
	book_id?: string;
	targetUrl?: string;
	target_url?: string;
	title?: string;
	description?: string;
	authors?: string[];
	tags?: string[];
	sensitiveContent?: string[];
	chapters:
		| Array<{
				title: string;
				url: string;
				index?: number;
				isFinal?: boolean;
				scanGroups?: ScrapedScanGroup[];
		  }>
		| Record<
				string,
				Array<{
					title: string;
					url: string;
					index?: number;
					isFinal?: boolean;
					languageCode?: string;
					scanGroups?: ScrapedScanGroup[];
				}>
		  >;
	covers: Array<{
		url: string;
		isPrimary?: boolean;
		title?: string;
	}>;
}

interface ChapterCompletedPayload {
	jobId?: string;
	job_id?: string;
	chapterId?: string;
	chapter_id?: string;
	targetUrl?: string;
	target_url?: string;
	pages?: Array<
		string | { originalUrl?: string; original_url?: string; path: string }
	>;
	results?: Array<
		string | { originalUrl?: string; original_url?: string; path: string }
	>;
	images?: Array<
		string | { originalUrl?: string; original_url?: string; path: string }
	>;
}

interface BatchCoversCompletedPayload {
	jobId?: string;
	job_id?: string;
	bookId: string;
	results: Array<
		string | { originalUrl?: string; original_url?: string; path: string }
	>;
}

interface ChapterFailedPayload {
	jobId?: string;
	chapterId?: string;
	error: string;
	message?: string;
}

interface BookFailedPayload {
	jobId?: string;
	/** Ausente quando a falha é de um livro novo, que ainda não existe aqui. */
	bookId?: string;
	error: string;
	message?: string;
}

interface CoversFailedPayload {
	jobId?: string;
	bookId?: string;
	error: string;
	message?: string;
}

interface TextMirroringCompletedPayload {
	entityId: string;
	source: 'CHAPTER' | 'COMMENT';
	format: ContentFormat;
	urlMap: Record<string, string>;
}

type MirrorText = (
	content: string | null,
	format?: ContentFormat | null,
) => { content: string } | null;

@Controller()
export class BooksKafkaConsumer {
	private readonly logger = new Logger(BooksKafkaConsumer.name);

	constructor(
		private readonly bookContentUpdateService: BookContentUpdateService,
		private readonly bookCreationService: BookCreationService,
		private readonly scanGroupService: ScanGroupService,
		private readonly coverSelectionService: CoverSelectionService,
		private readonly chapterScrapingShared: ChapterScrapingSharedService,
		private readonly chapterUpgradeService: ChapterUpgradeService,
		private readonly mediaUrlService: MediaUrlService,
		private readonly redisService: RedisService,
		@Inject(I_BOOK_REPOSITORY)
		private readonly bookRepository: IBookRepository,
		@Inject(I_CHAPTER_REPOSITORY)
		private readonly chapterRepository: IChapterRepository,
		@Inject(I_COVER_REPOSITORY)
		private readonly coverRepository: ICoverRepository,
		@Inject(I_CHAPTER_COMMENT_REPOSITORY)
		private readonly commentRepository: IChapterCommentRepository,
	) {}

	private parseMessage<T>(message: KafkaMessage): T | null {
		try {
			if (!message.value) return null;
			const data = JSON.parse(message.value.toString()) as T;
			this.logger.debug(
				`BooksKafkaConsumer: Mensagem Kafka parseada com sucesso: ${typeof data}`,
			);
			return data;
		} catch (error) {
			this.logger.error(
				`Erro ao parsear mensagem Kafka: ${error instanceof Error ? error.message : String(error)}`,
			);
			return null;
		}
	}

	private parseChaptersFromPayload(
		chaptersData: ScrapingBookCompletedPayload['chapters'],
	): ScrapedChapter[] {
		const parsedChapters: ScrapedChapter[] = [];
		if (!chaptersData) return parsedChapters;

		if (Array.isArray(chaptersData)) {
			for (const c of chaptersData) {
				parsedChapters.push({
					title: c.title,
					url: c.url,
					index: c.index,
					isFinal: c.isFinal || false,
					languageCode: DEFAULT_LANGUAGE_CODE,
					scanGroups: c.scanGroups,
				});
			}
		} else if (typeof chaptersData === 'object' && chaptersData !== null) {
			for (const [lang, chapterArray] of Object.entries(chaptersData)) {
				if (Array.isArray(chapterArray)) {
					for (const c of chapterArray) {
						parsedChapters.push({
							title: c.title,
							url: c.url,
							index: c.index,
							isFinal: c.isFinal || false,
							languageCode: c.languageCode || lang,
							scanGroups: c.scanGroups,
						});
					}
				}
			}
		}
		return parsedChapters;
	}

	@EventPattern('scraping.new-book.completed')
	async handleNewBookScrapingCompleted(
		@Payload() messages: KafkaMessage[] | ScrapingBookCompletedPayload,
	) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		this.logger.log(
			`handleNewBookScrapingCompleted: processando ${messageArray.length} mensagens`,
		);

		for (const message of messageArray) {
			const data = this.parseMessage<ScrapingBookCompletedPayload>(
				message as KafkaMessage,
			);
			if (!data) continue;

			const bookId = data.bookId || data.book_id;
			const jobId = data.jobId || data.job_id;

			try {
				const authors: CreateAuthorDto[] = (data.authors || []).map(
					(name) => ({ name }),
				);

				const targetUrl = data.targetUrl || data.target_url || '';

				const chapters = this.parseChaptersFromPayload(data.chapters);

				const dto: CreateBookDto = {
					title: data.title || 'Unknown',
					description: data.description,
					originalUrl: targetUrl ? [targetUrl] : [],
					authors,
					tags: data.tags || [],
					sensitiveContent: data.sensitiveContent || [],
					chapters,
					cover: {
						urlOrigin: targetUrl,
						urlImgs: (data.covers || []).map((c) => ({
							url: c.url,
							title: c.title || 'Cover Image',
						})),
					},
					ignoreConflict: true,
				};

				const book = await this.bookCreationService.createBook(dto);

				this.logger.log(
					`Sucesso ao criar livro ${book.title} (ID: ${book.id}) a partir do scraping (Job: ${jobId || 'N/A'}).`,
				);

				await this.scanGroupService.creditChapters(book.id, chapters);
			} catch (error) {
				this.logger.error(
					`Erro ao processar criação de livro (Job: ${jobId || 'N/A'}): ${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				if (bookId) {
					await this.redisService
						.getClient()
						.del(`lock:scraping:book:${bookId}`);
				}
			}
		}
	}

	@EventPattern('scraping.update-book.completed')
	async handleUpdateBookScrapingCompleted(
		@Payload() messages: KafkaMessage[] | ScrapingBookCompletedPayload,
	) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		this.logger.log(
			`handleUpdateBookScrapingCompleted: processando ${messageArray.length} mensagens`,
		);

		for (const message of messageArray) {
			const data = this.parseMessage<ScrapingBookCompletedPayload>(
				message as KafkaMessage,
			);
			if (!data) continue;

			const bookId = data.bookId || data.book_id;
			const jobId = data.jobId || data.job_id;

			if (!bookId) {
				this.logger.error(
					'Mensagem de scraping de atualização sem bookId!',
				);
				continue;
			}

			try {
				const chapters = this.parseChaptersFromPayload(data.chapters);

				const covers = (data.covers || []).map((c) => ({
					url: c.url,
					title: c.title,
				}));

				await this.bookContentUpdateService.addScrapedChapters(
					bookId,
					chapters,
					covers,
					data.targetUrl || data.target_url,
				);
				this.logger.log(
					`Sucesso ao atualizar conteúdo do livro ${bookId} (Job: ${jobId || 'N/A'}).`,
				);
			} catch (error) {
				this.logger.error(
					`Erro ao processar atualização do livro ${bookId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				await this.redisService
					.getClient()
					.del(`lock:scraping:book:${bookId}`);
			}
		}
	}

	/**
	 * O scraper publica este evento antes de baixar as imagens, então ainda não há
	 * página armazenada para registrar: só `scraping.chapter.completed` grava as
	 * páginas e marca o capítulo como READY.
	 */
	@EventPattern('scraping.chapter.pages_extracted')
	handleChapterPagesExtracted(
		@Payload() messages: KafkaMessage[] | ChapterCompletedPayload,
	) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		for (const message of messageArray) {
			const data = this.parseMessage<ChapterCompletedPayload>(
				message as KafkaMessage,
			);
			if (!data) continue;

			const chapterId = data.chapterId || data.chapter_id;
			const pages = data.images || data.pages || data.results;

			if (!chapterId) {
				this.logger.error('Mensagem de páginas extraídas sem ID!');
				continue;
			}

			this.logger.log(
				`Capítulo ${chapterId}: ${pages?.length ?? 0} páginas extraídas, aguardando o download.`,
			);
		}
	}

	@EventPattern('scraping.chapter.completed')
	async handleChapterScrapingCompleted(
		@Payload() messages: KafkaMessage[] | ChapterCompletedPayload,
	) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		this.logger.debug(
			`handleChapterScrapingCompleted: processando ${messageArray.length} mensagens`,
		);

		for (const message of messageArray) {
			const data = this.parseMessage<ChapterCompletedPayload>(
				message as KafkaMessage,
			);
			if (!data) continue;

			const chapterId = data.chapterId || data.chapter_id;
			const jobId = data.jobId || data.job_id;
			const pages = data.images || data.pages || data.results;

			if (jobId?.startsWith(UPGRADE_JOB_PREFIX)) {
				await this.handleUpgradeAnswer(jobId, (upgradeId) =>
					this.chapterUpgradeService.receivePages(
						upgradeId,
						Array.isArray(pages) ? pages : [],
					),
				);
				continue;
			}

			if (!chapterId) {
				this.logger.error('Mensagem de scraping de capítulo sem ID!');
				continue;
			}

			if (!pages || !Array.isArray(pages)) {
				this.logger.error(
					`Erro: Capítulo ${chapterId} finalizado sem páginas no payload!`,
				);
				continue;
			}

			try {
				if (pages.length === 0) {
					const reason = 'Nenhuma imagem encontrada no capítulo';
					this.logger.error(
						`Scraping do capítulo ${chapterId} falhou: ${reason}`,
					);
					await this.chapterScrapingShared.failSource(
						chapterId,
						reason,
					);
					continue;
				}

				await this.chapterScrapingShared.finalizeChapterScraping(
					chapterId,
					pages,
					jobId,
				);
				this.logger.log(
					`Sucesso ao finalizar scraping do capítulo ${chapterId}.`,
				);
			} catch (error) {
				this.logger.error(
					`Erro ao processar finalização do capítulo ${chapterId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				await this.chapterScrapingShared.releasePendingRequest(
					chapterId,
					jobId,
				);
			}
		}
	}

	/**
	 * A resposta ao pedido de uma segunda versão nunca segue o caminho normal, que
	 * trocaria as páginas do capítulo sem comparar.
	 */
	private async handleUpgradeAnswer(
		jobId: string,
		answer: (upgradeId: string) => Promise<void>,
	): Promise<void> {
		try {
			await answer(jobId.slice(UPGRADE_JOB_PREFIX.length));
		} catch (error) {
			this.logger.error(
				`Erro ao processar a resposta do pedido ${jobId}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	@EventPattern('scraping.covers.completed')
	async handleCoversScrapingCompleted(
		@Payload() messages: KafkaMessage[] | BatchCoversCompletedPayload,
	) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		this.logger.log(
			`handleCoversScrapingCompleted: processando ${messageArray.length} mensagens`,
		);

		for (const message of messageArray) {
			const data = this.parseMessage<BatchCoversCompletedPayload>(
				message as KafkaMessage,
			);
			if (!data) continue;

			const { bookId, results } = data;
			const jobId = data.jobId || data.job_id;

			try {
				const allCovers = await this.coverRepository.findByBookId(
					bookId,
					'force_master',
				);
				const processingCovers = allCovers.filter(
					(c) => c.scrapingStatus === ScrapingStatus.PROCESS,
				);

				const redis = this.redisService.getClient();

				const originalUrls = await this.findCoverUrls(jobId);

				for (let i = 0; i < results.length; i++) {
					const resultItem = results[i];
					const isObject =
						typeof resultItem === 'object' && resultItem !== null;
					const pathValue = isObject
						? (resultItem as { path?: string }).path
						: (resultItem as string);
					const payloadOriginalUrl = isObject
						? (
								resultItem as {
									originalUrl?: string;
									original_url?: string;
								}
							).originalUrl ||
							(
								resultItem as {
									originalUrl?: string;
									original_url?: string;
								}
							).original_url
						: undefined;

					// Prioritize mapping by originalUrl provided in payload, then fallback to Redis cached array
					const originalUrl = payloadOriginalUrl || originalUrls[i];
					let cover: Cover | undefined;

					if (originalUrl) {
						cover = processingCovers.find(
							(c) => c.originalUrl === originalUrl,
						);
					}

					// Fallback based on order (dangerous if length mismatch or out of order)
					if (!cover && !originalUrl) {
						cover = processingCovers[i];
					}

					if (!cover) continue;

					if (pathValue) {
						let path: string = pathValue;

						// Normalização robusta: garante que o path usado no Redis comece com 'processing/'
						let lookupPath = path.replace(
							/^(books|processing)\//,
							'',
						);
						if (!lookupPath.startsWith('processing/')) {
							lookupPath = `processing/${lookupPath}`;
						}

						path = lookupPath;

						const cacheKey = `pending_optimization:${lookupPath}`;

						const cached = await redis.get(cacheKey);
						if (cached) {
							try {
								const optimized = JSON.parse(cached) as {
									path: string;
									metadata?: ImageMetadata;
									variants?: ImageVariant[];
								};
								path = optimized.path;
								if (optimized?.metadata) {
									cover.metadata = optimized.metadata;
								}
								if (optimized?.variants) {
									cover.variants = optimized.variants;
								}
							} catch (_e) {
								this.logger.warn(
									`Erro ao parsear cache de otimização para capa: ${path}`,
								);
							}
						}

						cover.url = path;
					}
					cover.scrapingStatus = ScrapingStatus.READY;
					cover.failureReportedAt = null;
					// Not the whole cover: a person may have selected another one
					// since it was read.
					await this.coverRepository.update(
						{ id: cover.id },
						{
							url: cover.url,
							metadata: cover.metadata,
							variants: cover.variants,
							scrapingStatus: cover.scrapingStatus,
							failureReportedAt: cover.failureReportedAt,
						},
					);
				}

				await this.coverSelectionService.selectPreferred(bookId);

				this.logger.log(
					`Sucesso ao processar lote de capas para livro ${bookId}.`,
				);

				// Cleanup do cache de otimização
				for (const resultItem of results) {
					const pathValue =
						typeof resultItem === 'object' && resultItem !== null
							? (resultItem as { path?: string }).path
							: (resultItem as string);
					if (!pathValue) continue;
					let lookupPath = pathValue.replace(
						/^(books|processing)\//,
						'',
					);
					if (!lookupPath.startsWith('processing/')) {
						lookupPath = `processing/${lookupPath}`;
					}
					await redis
						.del(`pending_optimization:${lookupPath}`)
						.catch(() => {});
				}
			} catch (error) {
				this.logger.error(
					`Erro ao processar lote de capas para livro ${bookId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				await this.redisService
					.getClient()
					.del(`lock:scraping:book:${bookId}`);
			}
		}
	}

	/** The covers that a job asked for: another job may be working on the others. */
	private async findCoverUrls(jobId?: string): Promise<string[]> {
		if (!jobId) return [];
		const cachedUrls = await this.redisService
			.getClient()
			.get(`job_covers:${jobId}`);
		if (!cachedUrls) return [];
		try {
			return JSON.parse(cachedUrls);
		} catch {
			this.logger.warn(`Failed to parse job_covers:${jobId}`);
			return [];
		}
	}

	@EventPattern('scraping.covers.failed')
	async handleCoversScrapingFailed(@Payload() messages: KafkaMessage[]) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		for (const message of messageArray) {
			const data = this.parseMessage<CoversFailedPayload>(message);
			if (!data) continue;

			const { jobId, bookId } = data;

			this.logger.error(
				`Scraping de capas do livro ${bookId || 'desconhecido'} falhou (Job: ${jobId || 'N/A'}): ${data.message || data.error}`,
			);

			// O TypeORM ignora um critério undefined: sem o bookId, o update
			// marcaria como ERROR as capas em PROCESS de todos os livros.
			if (!bookId) continue;

			try {
				const pending = {
					book: { id: bookId } as Book,
					scrapingStatus: ScrapingStatus.PROCESS,
				};
				const urls = await this.findCoverUrls(jobId);
				const failed =
					urls.length > 0
						? urls.map((originalUrl) => ({
								...pending,
								originalUrl,
							}))
						: [pending];
				for (const criteria of failed) {
					await this.coverRepository.update(criteria, {
						scrapingStatus: ScrapingStatus.ERROR,
					});
				}
			} catch (error) {
				this.logger.error(
					`Erro ao marcar erro em capas para livro ${bookId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				await this.redisService
					.getClient()
					.del(`lock:scraping:book:${bookId}`);
			}
		}
	}

	@EventPattern('scraping.chapter.failed')
	async handleChapterScrapingFailed(@Payload() messages: KafkaMessage[]) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		for (const message of messageArray) {
			const data = this.parseMessage<ChapterFailedPayload>(message);
			if (!data) continue;

			const { chapterId, jobId } = data;
			const reason = data.message || data.error;

			if (jobId?.startsWith(UPGRADE_JOB_PREFIX)) {
				await this.handleUpgradeAnswer(jobId, (upgradeId) =>
					this.chapterUpgradeService.fail(upgradeId, reason),
				);
				continue;
			}

			if (!chapterId) {
				this.logger.error(
					`Mensagem de falha de capítulo sem ID! Motivo: ${reason}`,
				);
				continue;
			}

			this.logger.error(
				`Scraping do capítulo ${chapterId} falhou: ${reason}`,
			);

			try {
				await this.chapterScrapingShared.failSource(chapterId, reason);
			} catch (error) {
				this.logger.error(
					`Erro ao marcar falha do capítulo ${chapterId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				await this.chapterScrapingShared.releasePendingRequest(
					chapterId,
					jobId,
				);
			}
		}
	}

	@EventPattern('scraping.book.failed')
	async handleBookScrapingFailed(@Payload() messages: KafkaMessage[]) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		for (const message of messageArray) {
			const data = this.parseMessage<BookFailedPayload>(message);
			if (!data) continue;

			const { jobId, bookId } = data;

			this.logger.error(
				`Scraping do livro ${bookId || 'novo'} falhou (Job: ${jobId || 'N/A'}): ${data.message || data.error}`,
			);

			if (!bookId) continue;

			await this.redisService
				.getClient()
				.del(`lock:scraping:book:${bookId}`);
		}
	}

	@EventPattern('scraping.images.completed')
	async handleTextMirroringCompleted(
		@Payload() messages: KafkaMessage[] | TextMirroringCompletedPayload,
	) {
		const messageArray = Array.isArray(messages) ? messages : [messages];

		this.logger.log(
			`handleTextMirroringCompleted: processando ${messageArray.length} mensagens`,
		);

		for (const message of messageArray) {
			const data = this.parseMessage<TextMirroringCompletedPayload>(
				message as KafkaMessage,
			);
			if (!data) continue;

			const { entityId, source, format, urlMap } = data;

			try {
				const internalUrlMap = new Map<string, string>();
				for (const [originalUrl, rawPath] of Object.entries(urlMap)) {
					// O file-processor apaga o arquivo de "processing/" ao concluir
					// e nada reescreve o texto depois: grava já o destino final.
					const internalUrl = this.mediaUrlService.resolveUrl(
						toProcessedImagePath(rawPath),
						StorageBucket.BOOKS,
					);
					internalUrlMap.set(originalUrl, internalUrl);
				}

				const mirror: MirrorText = (content, currentFormat) =>
					this.mirrorText(
						content,
						currentFormat ?? format,
						internalUrlMap,
					);
				const isUpdated =
					source === 'CHAPTER'
						? await this.mirrorChapter(entityId, mirror)
						: await this.mirrorComment(entityId, mirror);

				if (!isUpdated) {
					this.logger.warn(
						`Nenhuma URL de imagem substituída em ${source}: ${entityId}`,
					);
					continue;
				}

				this.logger.log(
					`Sucesso ao processar URLs de imagens para ${source}: ${entityId}`,
				);
			} catch (error) {
				this.logger.error(
					`Erro ao processar URLs de imagens para ${source} ${entityId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
	}

	private async mirrorChapter(
		id: string,
		mirror: MirrorText,
	): Promise<boolean> {
		const chapter = await this.chapterRepository.updateLocked(
			id,
			// The format may have changed since the request: replaced as
			// Markdown, sanitized HTML could gain an attribute.
			({ content, contentFormat }) => mirror(content, contentFormat),
		);
		return chapter !== null;
	}

	private async mirrorComment(
		id: string,
		mirror: MirrorText,
	): Promise<boolean> {
		const comment = await this.commentRepository.findById(id);
		const change = mirror(comment?.content ?? null);
		if (!change) return false;
		await this.commentRepository.update(id, change);
		return true;
	}

	/** Answers `null` when no URL of the text was mirrored. */
	private mirrorText(
		content: string | null,
		format: ContentFormat,
		urls: ReadonlyMap<string, string>,
	): { content: string } | null {
		if (!content) return null;
		const mirrored = this.replaceMirroredUrls(content, format, urls);
		return mirrored === content ? null : { content: mirrored };
	}

	private replaceMirroredUrls(
		content: string,
		format: ContentFormat,
		urls: ReadonlyMap<string, string>,
	): string {
		if (format === ContentFormat.HTML) {
			return replaceHtmlUrls(content, urls);
		}
		return [...urls].reduce(
			(text, [original, internal]) =>
				replaceUrl(text, original, internal),
			content,
		);
	}
}
