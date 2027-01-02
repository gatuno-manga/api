import { RedisService } from '@/infrastructure/redis/redis.service';
import {
	IBookRepository,
	I_BOOK_REPOSITORY,
} from '@books/application/ports/book-repository.interface';
import {
	IChapterRepository,
	I_CHAPTER_REPOSITORY,
} from '@books/application/ports/chapter-repository.interface';
import { ListedSource } from '@books/application/ports/chapter-source-repository.interface';
import {
	ICoverRepository,
	I_COVER_REPOSITORY,
} from '@books/application/ports/cover-repository.interface';
import { DEFAULT_LANGUAGE_CODE } from '@books/domain/constants/chapter.constants';
import { Book } from '@books/domain/entities/book';
import { Chapter } from '@books/domain/entities/chapter';
import { Cover } from '@books/domain/entities/cover';
import { PublicationStatus } from '@books/domain/enums/publication-status.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { CoverImageService } from '@books/infrastructure/jobs/cover-image.service';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ClientKafka } from '@nestjs/microservices';
import { WebsiteService } from '@websites/application/services/website.service';
import { normalizeUrl } from 'src/common/utils/url.utils';
import { v7 as uuidv7 } from 'uuid';
import { ChapterSourceService } from './chapter-source.service';
import { CoverSelectionService } from './cover-selection.service';
import { ScanGroupService, ScrapedScanGroup } from './scan-group.service';

export interface ScrapedChapter {
	title?: string;
	url: string;
	index?: number;
	isFinal?: boolean;
	languageCode?: string;
	scanGroups?: ScrapedScanGroup[];
}

export interface ScrapedCover {
	url: string;
	title?: string;
}

interface BookContentUpdateResult {
	newChapters: number;
	newCovers: number;
}

@Injectable()
export class BookContentUpdateService implements OnModuleInit {
	private readonly logger = new Logger(BookContentUpdateService.name);

	constructor(
		@Inject(I_BOOK_REPOSITORY)
		private readonly bookRepository: IBookRepository,
		@Inject(I_CHAPTER_REPOSITORY)
		private readonly chapterRepository: IChapterRepository,
		@Inject(I_COVER_REPOSITORY)
		private readonly coverRepository: ICoverRepository,
		@Inject('SCRAPER_SERVICE')
		private readonly scraperClient: ClientKafka,
		private readonly websiteService: WebsiteService,
		private readonly eventEmitter: EventEmitter2,
		private readonly coverImageService: CoverImageService,
		private readonly redisService: RedisService,
		private readonly scanGroupService: ScanGroupService,
		private readonly coverSelectionService: CoverSelectionService,
		private readonly chapterSourceService: ChapterSourceService,
	) {}

	onModuleInit() {
		// Conecta em background para não bloquear o bootstrap da API
		this.scraperClient.connect().catch((error) => {
			this.logger.error(
				`[BookContentUpdateService] Falha ao conectar ao Scraper Kafka em background: ${error instanceof Error ? error.message : String(error)}`,
			);
		});
	}

	async performUpdate(bookId: string): Promise<BookContentUpdateResult> {
		this.logger.debug(`Processing book content update for: ${bookId}`);

		const book = await this.bookRepository.findById(bookId, [
			'chapters',
			'covers',
		]);

		if (!book) {
			this.logger.warn(`Book ${bookId} not found`);
			throw new NotFoundException(`Book ${bookId} not found`);
		}

		return { newChapters: 0, newCovers: 0 };
	}

	async requestUpdateViaScraper(
		bookId: string,
	): Promise<{ dispatched: boolean; urlsProcessed: number }> {
		this.logger.log(
			`Requesting update via scraper microservice: ${bookId}`,
		);

		const book = await this.bookRepository.findById(bookId, []);
		if (!book) {
			throw new NotFoundException(`Book ${bookId} not found`);
		}

		if (!book.originalUrl || book.originalUrl.length === 0) {
			this.logger.warn(`Book ${book.title} has no original URL`);
			return { dispatched: false, urlsProcessed: 0 };
		}

		const redis = this.redisService.getClient();
		const lockKey = `lock:scraping:book:${bookId}`;
		const isLocked = await redis.set(lockKey, 'true', 'EX', 300, 'NX');

		if (!isLocked) {
			this.logger.warn(
				`Scraping already in progress for book ${bookId} (locked)`,
			);
			return { dispatched: false, urlsProcessed: 0 };
		}

		let urlsProcessed = 0;
		for (const bookUrl of book.originalUrl) {
			try {
				const host = new URL(bookUrl).hostname;
				const websiteConfig = await this.websiteService.getByUrl(host);

				if (!websiteConfig) {
					this.logger.warn(
						`No scraping configuration found for website: ${host}`,
					);
					continue;
				}

				if (!websiteConfig.isActive) {
					this.logger.warn(
						`Website ${host} is inactive for scraping. Skipping update.`,
					);
					continue;
				}

				const jobId = uuidv7();
				const payload = {
					jobId,
					bookId: book.id,
					targetUrl: bookUrl,
					websiteId: websiteConfig.id,
					uploadTarget: {
						bucket: StorageBucket.PROCESSING,
					},
				};

				this.scraperClient.emit(
					'scraping.update-book.requested',
					payload,
				);
				urlsProcessed++;
			} catch (error) {
				this.logger.warn(
					`Error requesting scrape from URL ${bookUrl}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}

		if (urlsProcessed === 0) {
			await redis.del(lockKey);
		}

		return { dispatched: urlsProcessed > 0, urlsProcessed };
	}

	public async syncChapters(
		book: Book,
		scrapedChapters: ScrapedChapter[],
		alreadyCreatedChapters: Chapter[] = [],
	): Promise<Chapter[]> {
		const existingUrls = new Set([
			...book.chapters.map((ch) => normalizeUrl(ch.originalUrl)),
			...alreadyCreatedChapters.map((ch) => normalizeUrl(ch.originalUrl)),
			...(await this.findAlternativeUrls(book, scrapedChapters)),
		]);

		const newChapters = scrapedChapters.filter(
			(ch) => !existingUrls.has(normalizeUrl(ch.url)),
		);

		if (newChapters.length === 0) {
			this.logger.debug('No new chapters found');
			return [];
		}

		this.logger.log(`Found ${newChapters.length} new chapters`);

		const existingChapters = [
			// This query only returns the chapters in the default language.
			...(await this.chapterRepository.findByBookId(book.id)),
			...book.chapters,
			...alreadyCreatedChapters,
		];
		const existingIndexesByLang =
			this.getExistingChapterIndexes(existingChapters);

		const chaptersToCreate: Chapter[] = [];
		const listed: ScrapedChapter[] = [];
		for (const scraped of newChapters) {
			const lang = scraped.languageCode || DEFAULT_LANGUAGE_CODE;
			let existingIndexes = existingIndexesByLang.get(lang);
			if (!existingIndexes) {
				existingIndexes = new Set();
				existingIndexesByLang.set(lang, existingIndexes);
			}
			const scrapedIndex = this.parseIndex(scraped);

			if (
				typeof scrapedIndex === 'number' &&
				!Number.isNaN(scrapedIndex) &&
				existingIndexes.has(scrapedIndex)
			) {
				this.logger.debug(
					`Skipping chapter ${scraped.title} - index ${scrapedIndex} already exists`,
				);
				listed.push({ ...scraped, index: scrapedIndex });
				continue;
			}

			const nextIndex = this.determineNextChapterIndex(
				{ ...scraped, index: scrapedIndex },
				existingIndexes,
			);

			if (nextIndex % 1 !== 0) {
				this.logger.warn(
					`Chapter ${scraped.title} (${scraped.url}) has a fractional index: ${nextIndex}`,
				);
			}

			const chapter = this.chapterRepository.create({
				title: scraped.title || `Capítulo ${nextIndex}`,
				originalUrl: normalizeUrl(scraped.url),
				index: nextIndex,
				isFinal: scraped.isFinal ?? false,
				languageCode: scraped.languageCode || DEFAULT_LANGUAGE_CODE,
				book: book,
				scrapingStatus: ScrapingStatus.PROCESS,
			});

			chaptersToCreate.push(chapter);
			existingIndexes.add(nextIndex);
			listed.push({ ...scraped, index: scrapedIndex });
		}

		let createdChapters: Chapter[] = [];
		if (chaptersToCreate.length > 0) {
			createdChapters =
				await this.chapterRepository.saveAll(chaptersToCreate);

			// Atualiza a data do último capítulo adicionado
			await this.bookRepository.update(book.id, {
				lastChapterAddedAt: new Date(),
			});
			book.lastChapterAddedAt = new Date();

			this.emitUpdateEvents(book, createdChapters, 0);
		}

		await this.keepListed(
			[...existingChapters, ...createdChapters],
			listed,
		);

		return createdChapters;
	}

	private parseIndex({ index }: ScrapedChapter): number | undefined {
		return typeof index === 'string' ? Number.parseFloat(index) : index;
	}

	/**
	 * The pages that already are alternatives of a chapter. One whose website
	 * corrected its index belongs to another chapter, so it stops being one, but
	 * only once no chapter uses it: the index would be lost with the row.
	 */
	private async findAlternativeUrls(
		book: Book,
		scrapedChapters: ScrapedChapter[],
	): Promise<string[]> {
		// A website may list one page for two chapters.
		const indexesByUrl = new Map<string, number[]>();
		for (const scraped of scrapedChapters) {
			const index = this.parseIndex(scraped);
			if (index === undefined || !Number.isFinite(index)) continue;
			const url = normalizeUrl(scraped.url);
			indexesByUrl.set(url, [...(indexesByUrl.get(url) ?? []), index]);
		}
		const currentUrls = new Set(
			book.chapters.map(({ originalUrl }) => normalizeUrl(originalUrl)),
		);
		const isCorrected = ({ url, listedIndex }: ListedSource) => {
			if (currentUrls.has(normalizeUrl(url))) return false;
			const indexes = indexesByUrl.get(normalizeUrl(url));
			if (listedIndex === null || !indexes) return false;
			return !indexes.includes(listedIndex);
		};

		const sources = await this.chapterSourceService.findByBookId(book.id);
		await this.chapterSourceService.forget(sources.filter(isCorrected));
		return sources
			.filter((source) => !isCorrected(source))
			.map(({ url }) => normalizeUrl(url));
	}

	/** The page of a new chapter too, whose index its website may correct. */
	private async keepListed(
		chapters: Chapter[],
		listed: ScrapedChapter[],
	): Promise<void> {
		const positionOf = ({
			languageCode,
			index,
		}: Pick<ScrapedChapter, 'languageCode' | 'index'>) =>
			`${languageCode || DEFAULT_LANGUAGE_CODE}:${Number(index)}`;
		const idByPosition = new Map(
			chapters.map((chapter) => [positionOf(chapter), chapter.id]),
		);

		await this.chapterSourceService.keepListed(
			listed.flatMap((scraped) => {
				const chapterId = idByPosition.get(positionOf(scraped));
				if (!chapterId) return [];
				return [
					{
						chapterId,
						url: normalizeUrl(scraped.url),
						listedIndex: Number(scraped.index),
						scanGroups: scraped.scanGroups ?? null,
					},
				];
			}),
		);
	}

	private getExistingChapterIndexes(
		chapters: Chapter[],
	): Map<string, Set<number>> {
		const map = new Map<string, Set<number>>();

		for (const ch of chapters) {
			const lang = ch.languageCode || DEFAULT_LANGUAGE_CODE;
			if (!map.has(lang)) map.set(lang, new Set());
			map.get(lang)?.add(Number(ch.index));
		}

		return map;
	}

	private determineNextChapterIndex(
		scrapedChapter: ScrapedChapter,
		existingIndexes: Set<number>,
	): number {
		if (
			typeof scrapedChapter.index === 'number' &&
			!Number.isNaN(scrapedChapter.index)
		) {
			return scrapedChapter.index;
		}

		let index = 1;
		while (existingIndexes.has(index)) {
			index++;
		}
		return index;
	}

	public async syncCovers(
		book: Book,
		scrapedCovers: ScrapedCover[],
		sourceUrl: string,
	): Promise<number> {
		if (scrapedCovers.length === 0) {
			return 0;
		}

		const existingUrls = new Set(
			book.covers
				.filter((c) => c.originalUrl)
				.map((c) => normalizeUrl(c.originalUrl as string)),
		);

		let newCoversCount = 0;

		for (const scrapedCover of scrapedCovers) {
			try {
				const normalizedUrl = normalizeUrl(scrapedCover.url);

				if (existingUrls.has(normalizedUrl)) {
					this.logger.debug(
						`Cover already exists (URL match): ${scrapedCover.url}`,
					);
					await this.fillSourceUrl(book, normalizedUrl, sourceUrl);
					continue;
				}

				const cover = new Cover();
				Object.assign(cover, {
					url: normalizedUrl,
					originalUrl: normalizedUrl,
					sourceUrl,
					title:
						scrapedCover.title || `Capa ${book.covers.length + 1}`,
					index: book.covers.length,
					selected: book.covers.length === 0,
					autoSelected: book.covers.length === 0,
					book: book,
					scrapingStatus: ScrapingStatus.PROCESS,
				});

				const savedCover = await this.coverRepository.save(cover);
				book.covers.push(savedCover);
				existingUrls.add(normalizedUrl);
				newCoversCount++;

				await this.coverImageService.addCoverToQueue(
					book.id,
					sourceUrl,
					[{ url: normalizedUrl, title: savedCover.title }],
				);

				this.logger.debug(
					`Added new cover for book ${book.title}: ${scrapedCover.title || scrapedCover.url}`,
				);
			} catch (error) {
				this.logger.warn(
					`Failed to process cover ${scrapedCover.url}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}

		if (newCoversCount > 0) {
			this.logger.log(
				`Added ${newCoversCount} new covers to book: ${book.title}`,
			);
			this.emitUpdateEvents(book, [], newCoversCount);
		}

		return newCoversCount;
	}

	/** The covers that are older than `sourceUrl` learn it from the next update. */
	private async fillSourceUrl(
		book: Book,
		coverUrl: string,
		sourceUrl: string,
	): Promise<void> {
		const cover = book.covers.find(
			({ originalUrl }) =>
				originalUrl && normalizeUrl(originalUrl) === coverUrl,
		);
		if (!cover || cover.sourceUrl) return;

		await this.coverRepository.update({ id: cover.id }, { sourceUrl });
	}

	private emitUpdateEvents(
		book: Book,
		newChapters: Chapter[],
		newCoversCount: number,
	): void {
		if (newChapters.length > 0) {
			this.eventEmitter.emit('chapters.updated', newChapters);
		}

		this.eventEmitter.emit('book.new-chapters', {
			bookId: book.id,
			newChaptersCount: newChapters.length,
			chapters: newChapters.map((ch) => ({
				id: ch.id,
				title: ch.title,
				index: ch.index,
				isFinal: ch.isFinal,
			})),
			newCoversCount: newCoversCount,
		});

		this.logger.log(
			`Added ${newChapters.length} new chapters and ${newCoversCount} covers to book: ${book.title}`,
		);
	}

	async addScrapedChapters(
		bookId: string,
		scrapedChapters: ScrapedChapter[],
		scrapedCovers: ScrapedCover[],
		sourceUrl?: string,
	): Promise<void> {
		const book = await this.bookRepository.findById(
			bookId,
			['chapters', 'covers'],
			'force_master',
		);
		if (!book) {
			throw new NotFoundException(`Book ${bookId} not found`);
		}

		await this.syncChapters(book, scrapedChapters);

		await this.syncCovers(
			book,
			scrapedCovers,
			sourceUrl || book.originalUrl?.[0] || '',
		);
		await this.coverSelectionService.selectPreferred(bookId);

		await this.scheduleNextScrape(book);

		await this.scanGroupService.creditChapters(bookId, scrapedChapters);
	}

	private async scheduleNextScrape(book: Book): Promise<void> {
		const now = new Date();
		let nextScrapeAt: Date | null = new Date(now);
		let completedCheckCount = book.completedCheckCount || 0;
		let autoUpdate = book.autoUpdate;

		if (
			book.publicationStatus === PublicationStatus.COMPLETED ||
			book.publicationStatus === PublicationStatus.CANCELLED
		) {
			if (completedCheckCount < 3) {
				nextScrapeAt.setMonth(nextScrapeAt.getMonth() + 1);
			} else if (completedCheckCount < 6) {
				nextScrapeAt.setMonth(nextScrapeAt.getMonth() + 3);
			} else {
				nextScrapeAt = null;
				autoUpdate = false;
			}
			completedCheckCount++;
		} else {
			const daysSinceLastChapter = book.lastChapterAddedAt
				? (now.getTime() - book.lastChapterAddedAt.getTime()) /
					(1000 * 60 * 60 * 24)
				: 0;

			if (daysSinceLastChapter <= 30) {
				nextScrapeAt.setDate(nextScrapeAt.getDate() + 3);
			} else {
				nextScrapeAt.setDate(nextScrapeAt.getDate() + 7);
			}
		}

		// Jitter: Adiciona distribuição aleatória ao longo do dia para evitar "clumping" (vários livros no mesmo minuto)
		if (nextScrapeAt !== null) {
			const randomHour = Math.floor(Math.random() * 24);
			const randomMinute = Math.floor(Math.random() * 60);
			nextScrapeAt.setHours(randomHour, randomMinute, 0, 0);
		}

		await this.bookRepository.update(book.id, {
			nextScrapeAt,
			completedCheckCount,
			autoUpdate,
		});
	}
}
