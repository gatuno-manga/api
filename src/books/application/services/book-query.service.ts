import { MEILI_CLIENT } from '@/infrastructure/meilisearch/meilisearch.constants';
import {
	MeilisearchFilterBuilder,
	SensitiveContentLookup,
} from '@books/application/builders/meilisearch-filter.builder';
import { BookChaptersCursorOptionsDto } from '@books/application/dto/book-chapters-cursor-options.dto';
import {
	BookChapterCursorItemDto,
	BookChaptersCursorPageDto,
} from '@books/application/dto/book-chapters-cursor-page.dto';
import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { ProcessingChaptersOptionsDto } from '@books/application/dto/processing-chapters-options.dto';
import { QueueCoverProcessorDto } from '@books/application/dto/queue-cover-processor.dto';
import { QueueTextProcessingDto } from '@books/application/dto/queue-text-processing.dto';
import {
	IAuthorRepository,
	I_AUTHOR_REPOSITORY,
} from '@books/application/ports/author-repository.interface';
import {
	IBookRepository,
	I_BOOK_REPOSITORY,
} from '@books/application/ports/book-repository.interface';
import {
	IChapterRepository,
	I_CHAPTER_REPOSITORY,
} from '@books/application/ports/chapter-repository.interface';
import {
	ICoverRepository,
	I_COVER_REPOSITORY,
} from '@books/application/ports/cover-repository.interface';
import {
	IPageRepository,
	I_PAGE_REPOSITORY,
} from '@books/application/ports/page-repository.interface';
import {
	ISensitiveContentRepository,
	I_SENSITIVE_CONTENT_REPOSITORY,
} from '@books/application/ports/sensitive-content-repository.interface';
import {
	ITagRepository,
	I_TAG_REPOSITORY,
} from '@books/application/ports/tag-repository.interface';
import { FilterStrategy } from '@books/application/strategies';
import {
	BookListRequest,
	BookListWalk,
	decodeBookListCursor,
	encodeKeysetCursor,
	encodeSearchCursor,
	resolveBookListRequest,
} from '@books/application/utils/book-list-cursor';
import {
	decodeChapterCursor,
	encodeChapterCursor,
	resolveChapterListRequest,
} from '@books/application/utils/chapter-list-cursor';
import { resolveLocalizedField } from '@books/application/utils/localization.utils';
import { LIST_COVER_WIDTH } from '@books/domain/constants/cover.constants';
import { AlternativeTitle } from '@books/domain/entities/alternative-title';
import { AuthorBiography } from '@books/domain/entities/author-biography';
import { Book } from '@books/domain/entities/book';
import { BookDescription } from '@books/domain/entities/book-description';
import { Cover } from '@books/domain/entities/cover';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import {
	AccessContext,
	BookListPosition,
} from '@books/domain/types/criteria.types';
import { InjectQueue } from '@nestjs/bullmq';
import {
	ForbiddenException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { isUUID } from 'class-validator';
import { Meilisearch } from 'meilisearch';
import { ImageMetadata } from 'src/common/domain/value-objects/image-metadata.vo';
import { findSmallestVariantFrom } from 'src/common/domain/value-objects/image-variant.vo';
import { PaginationMode } from 'src/common/enum/pagination-mode.enum';
import { StorageBucket } from 'src/common/enum/storage-bucket.enum';
import { CursorPageDto } from 'src/common/pagination/cursor-page.dto';
import { MetadataPageDto } from 'src/common/pagination/metadata-page.dto';
import { PageDto } from 'src/common/pagination/page.dto';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { toWebsiteHost } from 'src/common/utils/url.utils';
import { UserAccessPolicyService } from 'src/users/application/use-cases/user-access-policy.service';
import { SensitiveContentService } from './sensitive-content.service';

interface RawChapterItem {
	// Campos da entidade
	id?: string;
	title?: string;
	index?: number | string;
	languageCode?: string;
	contentType?: ContentType;
	scrapingStatus?: ScrapingStatus;

	// Campos do getRawMany
	chapter_id?: string;
	chapter_title?: string;
	chapter_index?: string | number;
	chapter_languageCode?: string;
	chapter_contentType?: ContentType;
	chapter_scrapingStatus?: ScrapingStatus;
	readCount?: string | number;
}

/** One cursor page request of the book list, as resolved by `getAllBooks`. */
type CursorQuery = {
	options: BookPageOptionsDto;
	listRequest: BookListRequest;
	accessContext: AccessContext;
	lang?: string;
	limit: number;
};

type QueueJobData = Partial<
	{ bookId: string; chapterId: string } & QueueTextProcessingDto
>;

type BookListItem = Omit<Book, 'covers'> & {
	cover: string | null;
	coverMetadata: ImageMetadata | null;
	coverVariants: { width: number; url: string }[];
};

@Injectable()
export class BookQueryService {
	private readonly logger = new Logger(BookQueryService.name);

	constructor(
		@Inject(I_BOOK_REPOSITORY)
		private readonly bookRepository: IBookRepository,
		@Inject(I_CHAPTER_REPOSITORY)
		private readonly chapterRepository: IChapterRepository,
		@Inject(I_PAGE_REPOSITORY)
		private readonly pageRepository: IPageRepository,
		@Inject(I_TAG_REPOSITORY)
		private readonly tagRepository: ITagRepository,
		@Inject(I_COVER_REPOSITORY)
		private readonly coverRepository: ICoverRepository,
		@Inject(I_AUTHOR_REPOSITORY)
		private readonly authorRepository: IAuthorRepository,
		@Inject(I_SENSITIVE_CONTENT_REPOSITORY)
		private readonly sensitiveContentRepository: ISensitiveContentRepository,
		readonly _sensitiveContentService: SensitiveContentService,
		private readonly mediaUrlService: MediaUrlService,
		@InjectQueue('book-update-queue')
		private readonly bookUpdateQueue: Queue<{ bookId: string }>,
		@InjectQueue('chapter-scraping')
		private readonly chapterScrapingQueue: Queue<string>,
		@InjectQueue('cover-image-queue')
		private readonly coverImageQueue: Queue<QueueCoverProcessorDto>,
		@InjectQueue('fix-chapter-queue')
		private readonly fixChapterQueue: Queue<{ chapterId: string }>,
		@InjectQueue('text-processing-queue')
		private readonly textProcessingQueue: Queue<QueueTextProcessingDto>,
		private readonly userAccessPolicyService: UserAccessPolicyService,
		@Inject(MEILI_CLIENT)
		private readonly meiliClient: Meilisearch,
	) {}

	private async ensureUserCanAccessBook(
		book: Pick<Book, 'id' | 'sensitiveContent' | 'tags'>,
		maxWeightSensitiveContent: number,
		userId?: string,
	) {
		const result = await this.userAccessPolicyService.evaluateAccessForBook(
			{
				userId,
				bookId: book.id,
				bookTagIds: (book.tags || []).map((tag) => tag.id),
				bookSensitiveContentIds: (book.sensitiveContent || []).map(
					(sensitiveContent) => sensitiveContent.id,
				),
				bookSensitiveContentWeights: (book.sensitiveContent || []).map(
					(sensitiveContent) => sensitiveContent.weight,
				),
				baseMaxWeightSensitiveContent: maxWeightSensitiveContent,
			},
		);

		if (result.blocked) {
			throw new ForbiddenException(
				`Book with id ${book.id} is blocked by access policy`,
			);
		}
	}

	private mapBookLocalizations(book: Book, targetLang?: string): Book {
		const lang = targetLang || 'pt-BR';

		// 1. Resolver Título
		const bestTitle = resolveLocalizedField(
			book.alternativeTitles,
			lang,
			book.originalLanguageCode,
			'pt-BR',
			(item: AlternativeTitle) => item.title,
		);
		if (bestTitle) {
			book.title = bestTitle.title;
		}

		// 2. Resolver Descrição
		const bestDesc = resolveLocalizedField(
			book.localizedDescriptions,
			lang,
			book.originalLanguageCode,
			'pt-BR',
			(item: BookDescription) => item.description,
		);
		if (bestDesc) {
			book.description = bestDesc.description;
		}

		// 3. Resolver Biografia dos Autores
		if (book.authors) {
			for (const author of book.authors) {
				const bestBio = resolveLocalizedField(
					author.localizedBiographies,
					lang,
					null,
					'pt-BR',
					(item: AuthorBiography) => item.biography,
				);
				if (bestBio) {
					author.biography = bestBio.biography;
				}
			}
		}

		return book;
	}

	/**
	 * Escolhe a rendition a ser servida na listagem: a menor variante que ainda
	 * fica nítida em um card (LIST_COVER_WIDTH), com fallback para a capa
	 * original quando não há (ex: capas estreitas ou ainda não reprocessadas).
	 */
	private resolveListCover(cover: Cover | null): {
		url: string;
		metadata: ImageMetadata | null;
	} {
		if (!cover) {
			return {
				url: this.mediaUrlService.resolveUrl(null, StorageBucket.BOOKS),
				metadata: null,
			};
		}

		const listVariant = findSmallestVariantFrom(
			cover.variants,
			LIST_COVER_WIDTH,
		);

		if (listVariant) {
			return {
				url: this.mediaUrlService.resolveUrl(
					listVariant.path,
					StorageBucket.BOOKS,
				),
				metadata: listVariant.metadata || cover.metadata,
			};
		}

		return {
			url: this.mediaUrlService.resolveUrl(
				cover.url,
				StorageBucket.BOOKS,
			),
			metadata: cover.metadata,
		};
	}

	private resolveCoverVariants(
		cover: Cover | null,
	): BookListItem['coverVariants'] {
		return (cover?.variants ?? []).map((variant) => ({
			width: variant.width,
			url: this.mediaUrlService.resolveUrl(
				variant.path,
				StorageBucket.BOOKS,
			),
		}));
	}

	async getAllBooks(
		options: BookPageOptionsDto,
		maxWeightSensitiveContent: number,
		userId: string | undefined,
		filterStrategies: FilterStrategy[],
		targetLang?: string,
	): Promise<PageDto<BookListItem> | CursorPageDto<BookListItem>> {
		const isCursorMode =
			options.paginationMode === PaginationMode.CURSOR ||
			Boolean(options.cursor);
		const listRequest = resolveBookListRequest(options);
		const walk = isCursorMode
			? decodeBookListCursor(options.cursor, listRequest)
			: null;

		const accessContext =
			await this.userAccessPolicyService.evaluateListAccessContext({
				userId,
				baseMaxWeightSensitiveContent: maxWeightSensitiveContent,
			});
		const lang = targetLang || options.lang;

		if (walk) {
			const cursorQuery = {
				options,
				listRequest,
				accessContext,
				lang,
				// Normalized once, as the offset search path does, for callers
				// that bypass the DTO defaults.
				limit: options.limit || 20,
			};
			return this.getBooksCursorPage(cursorQuery, filterStrategies, walk);
		}

		// CAMINHO 1: Busca via Meilisearch (quando há termo de pesquisa)
		if (options.search?.trim()) {
			try {
				const limit = options.limit || 20;
				const { ids, total } = await this.searchBookIds(
					options,
					accessContext,
					limit,
					(options.page - 1) * limit,
				);
				const data = await this.loadSearchListItems(
					ids,
					accessContext,
					lang,
				);

				const metadata = new MetadataPageDto();
				metadata.total = total;
				metadata.page = options.page;
				metadata.lastPage = Math.ceil(total / limit);

				return new PageDto(data, metadata);
			} catch (error) {
				this.logSearchFallback(error);
			}
		}

		// CAMINHO 2: Navegação via MySQL (Catálogo ou Fallback)
		const [pageBooks, total] = await this.bookRepository.findWithFilters(
			options,
			accessContext,
			filterStrategies,
		);
		const books = await this.bookRepository.loadListRelations(pageBooks);
		const data = this.toListItems(books, lang);

		const metadata = new MetadataPageDto();
		metadata.total = total;
		metadata.page = options.page;
		metadata.lastPage = Math.ceil(total / options.limit);

		return new PageDto(data, metadata);
	}

	/**
	 * Cursor mode of `getAllBooks`. A search walks the search engine by offset;
	 * when it fails, the MySQL keyset walk takes over from its first page.
	 */
	private async getBooksCursorPage(
		query: CursorQuery,
		filterStrategies: FilterStrategy[],
		walk: BookListWalk,
	): Promise<CursorPageDto<BookListItem>> {
		if (walk.walk === 'keyset') {
			return this.getKeysetCursorPage(
				query,
				filterStrategies,
				walk.after,
			);
		}
		try {
			return await this.getSearchCursorPage(query, walk.offset);
		} catch (error) {
			this.logSearchFallback(error);
			return this.getKeysetCursorPage(query, filterStrategies, null);
		}
	}

	private async getKeysetCursorPage(
		query: CursorQuery,
		filterStrategies: FilterStrategy[],
		after: BookListPosition | null,
	): Promise<CursorPageDto<BookListItem>> {
		const { limit } = query;
		const positioned = await this.bookRepository.findWithFiltersAfter(
			query.options,
			query.accessContext,
			filterStrategies,
			after,
			limit + 1,
		);
		const page = positioned.slice(0, limit);
		const hasNextPage = positioned.length > limit;
		const lastPosition = page[page.length - 1]?.position;
		const nextCursor =
			hasNextPage && lastPosition
				? encodeKeysetCursor(query.listRequest, lastPosition)
				: null;

		const books = await this.bookRepository.loadListRelations(
			page.map((item) => item.book),
		);
		return new CursorPageDto(
			this.toListItems(books, query.lang),
			nextCursor,
			hasNextPage,
		);
	}

	private async getSearchCursorPage(
		query: CursorQuery,
		offset: number,
	): Promise<CursorPageDto<BookListItem>> {
		const { limit } = query;
		const { ids } = await this.searchBookIds(
			query.options,
			query.accessContext,
			limit + 1,
			offset,
		);
		const hasNextPage = ids.length > limit;
		const data = await this.loadSearchListItems(
			ids.slice(0, limit),
			query.accessContext,
			query.lang,
		);
		const nextCursor = hasNextPage
			? encodeSearchCursor(query.listRequest, offset + limit)
			: null;
		return new CursorPageDto(data, nextCursor, hasNextPage);
	}

	private async searchBookIds(
		options: BookPageOptionsDto,
		accessContext: AccessContext,
		limit: number,
		offset: number,
	): Promise<{ ids: string[]; total: number }> {
		await this.ensureIndexHoldsAuthorIds(options);
		const filter = MeilisearchFilterBuilder.build(
			options,
			accessContext,
			await this.lookupSensitiveContent(options, accessContext),
		);

		// Determina ordenação
		const sort: string[] = [];
		if (options.orderBy) {
			sort.push(
				`${options.orderBy}:${(options.order || 'desc').toLowerCase()}`,
			);
		}

		const searchResult = await this.meiliClient
			.index('books')
			.search(options.search, {
				limit,
				offset,
				filter,
				sort: sort.length > 0 ? sort : undefined,
				attributesToRetrieve: ['id'],
			});

		return {
			ids: searchResult.hits.map((hit) => hit.id as string),
			total: searchResult.estimatedTotalHits || 0,
		};
	}

	/**
	 * Documents indexed before `authorIds` existed never match an author filter,
	 * so the search fails over to MySQL until the index is synced again.
	 */
	private async ensureIndexHoldsAuthorIds(
		options: BookPageOptionsDto,
	): Promise<void> {
		if (!options.authors?.length) return;

		const outdated = await this.meiliClient.index('books').search('', {
			filter: 'authorIds NOT EXISTS',
			limit: 1,
			attributesToRetrieve: ['id'],
		});
		if (outdated.hits.length > 0) {
			throw new Error(
				'The books index has documents without authorIds: apply the search view migration and re-sync it',
			);
		}
	}

	/** The index holds sensitive content ids only: names and weights are in MySQL. */
	private async lookupSensitiveContent(
		options: BookPageOptionsDto,
		accessContext: AccessContext,
	): Promise<SensitiveContentLookup> {
		const requested = MeilisearchFilterBuilder.requestedContent(
			options.sensitiveContent,
		);
		return {
			requestedIds: await this.resolveContentIds(requested),
			blockedIds: await this.findBlockedContentIds(accessContext),
		};
	}

	/** As on the list: one id among the values makes all of them ids. */
	private async resolveContentIds(values: string[]): Promise<string[]> {
		if (values.length === 0 || values.some((value) => isUUID(value))) {
			return values;
		}
		const contents = await this.sensitiveContentRepository.findByNames(
			values,
			Number.MAX_SAFE_INTEGER,
		);
		return contents.map((content) => content.id);
	}

	private async findBlockedContentIds(
		accessContext: AccessContext,
	): Promise<string[] | undefined> {
		const allowed = accessContext.allowSensitiveContentIds;
		if (!allowed?.length) return undefined;

		const contents = await this.sensitiveContentRepository.findAll(
			Number.MAX_SAFE_INTEGER,
		);
		return contents
			.filter(
				(content) =>
					content.weight >
						accessContext.effectiveMaxWeightSensitiveContent &&
					!allowed.includes(content.id),
			)
			.map((content) => content.id);
	}

	/** The access rules run again in MySQL, because the index can lag behind it. */
	private async loadSearchListItems(
		ids: string[],
		accessContext: AccessContext,
		lang?: string,
	): Promise<BookListItem[]> {
		const searchBooks = await this.bookRepository.findByIdsPreservingOrder(
			ids,
			accessContext,
		);
		const books = await this.bookRepository.loadListRelations(searchBooks);
		return this.toListItems(books, lang);
	}

	private toListItems(books: Book[], lang?: string): BookListItem[] {
		return books.map((b) => {
			const mappedBook = this.mapBookLocalizations(b, lang);
			const selectedCover = mappedBook.covers?.[0] || null;
			const listCover = this.resolveListCover(selectedCover);
			return {
				...mappedBook,
				cover: listCover.url,
				coverMetadata: listCover.metadata,
				coverVariants: this.resolveCoverVariants(selectedCover),
			} as BookListItem;
		});
	}

	private logSearchFallback(error: unknown): void {
		this.logger.error(
			`Search path failed, falling back to MySQL: ${error instanceof Error ? error.message : String(error)}`,
		);
	}

	async getRandomBook(
		options: BookPageOptionsDto,
		maxWeightSensitiveContent: number,
		userId: string | undefined,
		filterStrategies: FilterStrategy[],
		_targetLang?: string,
	): Promise<{ id: string }> {
		const accessContext =
			await this.userAccessPolicyService.evaluateListAccessContext({
				userId,
				baseMaxWeightSensitiveContent: maxWeightSensitiveContent,
			});

		const book = await this.bookRepository.findRandom(
			options,
			accessContext,
			filterStrategies,
		);
		if (!book) throw new NotFoundException('No books found');
		return { id: book.id };
	}

	async getOne(
		id: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
		forceMaster = false,
		targetLang?: string,
	) {
		const book = await this.bookRepository.findByIdWithDetails(
			id,
			forceMaster ? 'force_master' : undefined,
		);
		if (!book) throw new NotFoundException('Book not found');

		await this.ensureUserCanAccessBook(
			book,
			maxWeightSensitiveContent,
			userId,
		);

		const mappedBook = this.mapBookLocalizations(book, targetLang);

		const { covers, ...rest } = mappedBook;
		const selectedCover = covers?.[0] || null;

		return {
			...rest,
			cover: this.mediaUrlService.resolveUrl(
				selectedCover?.url || null,
				StorageBucket.BOOKS,
			),
			coverMetadata: selectedCover?.metadata || null,
			coverVariants: this.resolveCoverVariants(selectedCover),
		};
	}

	async getChapters(
		id: string,
		options: BookChaptersCursorOptionsDto,
		userid?: string,
		maxWeightSensitiveContent = 0,
	): Promise<BookChaptersCursorPageDto> {
		const book = await this.bookRepository.findById(id, [
			'sensitiveContent',
			'tags',
		]);
		if (!book) throw new NotFoundException('Book not found');

		await this.ensureUserCanAccessBook(
			book,
			maxWeightSensitiveContent,
			userid,
		);

		const listRequest = resolveChapterListRequest(options);
		const after = decodeChapterCursor(options.cursor, listRequest);
		const limit = options.limit || 200;

		const rawChapters =
			(await this.chapterRepository.findChaptersByBookIdWithCursor(
				id,
				{
					limit: limit + 1,
					order: listRequest.order,
					after,
					languageCode: options.languageCode,
				},
				userid,
			)) as RawChapterItem[];

		const hasNextPage = rawChapters.length > limit;
		const data = hasNextPage ? rawChapters.slice(0, limit) : rawChapters;

		const mappedData: BookChapterCursorItemDto[] = data.map((item) => {
			const isRaw = !!userid;
			return {
				id: (isRaw ? item.chapter_id : item.id) as string,
				title: (isRaw ? item.chapter_title : item.title) as string,
				index: isRaw ? Number(item.chapter_index) : Number(item.index),
				languageCode: (isRaw
					? item.chapter_languageCode
					: item.languageCode) as string,
				contentType: (isRaw
					? item.chapter_contentType
					: item.contentType) as ContentType,
				scrapingStatus:
					(isRaw
						? item.chapter_scrapingStatus
						: item.scrapingStatus) ?? null,
				read: isRaw ? Number(item.readCount) > 0 : undefined,
			};
		});

		let nextCursor: string | null = null;
		if (hasNextPage && mappedData.length > 0) {
			const lastItem = mappedData[mappedData.length - 1];
			nextCursor = encodeChapterCursor(listRequest, lastItem);
		}

		const availableLanguages =
			await this.chapterRepository.findAvailableLanguagesByBookId(id);

		return new BookChaptersCursorPageDto(
			mappedData,
			nextCursor,
			hasNextPage,
			availableLanguages,
		);
	}

	async getCovers(
		id: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		const book = await this.bookRepository.findById(id, [
			'sensitiveContent',
			'tags',
			'covers',
		]);
		if (!book) throw new NotFoundException('Book not found');

		await this.ensureUserCanAccessBook(
			book,
			maxWeightSensitiveContent,
			userId,
		);

		return book.covers
			?.sort((a, b) => a.index - b.index)
			.map((cover) =>
				Object.assign(cover, {
					url: this.mediaUrlService.resolveUrl(
						cover.url,
						StorageBucket.BOOKS,
					),
					coverVariants: this.resolveCoverVariants(cover),
				}),
			);
	}

	async getInfos(
		id: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
		targetLang?: string,
	) {
		const book = await this.bookRepository.findById(id, [
			'sensitiveContent',
			'tags',
			'authors',
			'covers',
			'localizedDescriptions',
			'alternativeTitles',
			'authors.localizedBiographies',
		]);
		if (!book) throw new NotFoundException('Book not found');

		await this.ensureUserCanAccessBook(
			book,
			maxWeightSensitiveContent,
			userId,
		);

		const mappedBook = this.mapBookLocalizations(book, targetLang);

		if (mappedBook.covers) {
			mappedBook.covers.sort((a, b) => a.index - b.index);
			for (const cover of mappedBook.covers) {
				cover.url = this.mediaUrlService.resolveUrl(
					cover.url,
					StorageBucket.BOOKS,
				);
			}
		}

		return mappedBook;
	}

	async verifyBook(idBook: string) {
		const exists = await this.bookRepository.exists(idBook);
		if (!exists) throw new NotFoundException('Book not found');

		const chapters =
			await this.chapterRepository.findChaptersWithError(idBook);
		return { numberOfChapters: chapters.length, errorChapters: [] };
	}

	async getProcessBook() {
		const books = await this.bookRepository.findAllInProcess();
		return { books, totalChapters: 0, processingChapters: 0 };
	}

	/** The chapters that wait for the scraper, which no queue of the API holds. */
	async getProcessingChapters({
		page,
		limit,
		site,
	}: ProcessingChaptersOptionsDto) {
		const [chapters, counts] = await Promise.all([
			this.chapterRepository.findInProcess(page, limit, site),
			this.chapterRepository.countInProcessBySite(),
		]);
		const total = counts
			.filter((item) => !site || item.site === site)
			.reduce((sum, { count }) => sum + count, 0);

		return {
			data: chapters.map(
				({ id, title, index, originalUrl, updatedAt, book }) => ({
					id,
					title,
					index: Number(index),
					bookId: book.id,
					bookTitle: book.title,
					site: originalUrl ? toWebsiteHost(originalUrl) : null,
					updatedAt,
				}),
			),
			metadata: {
				page,
				total,
				lastPage: Math.ceil(total / limit) || 1,
			},
			sites: counts,
		};
	}

	async getDashboardOverview() {
		const [books, chapters, pages, tags, _authors, _sensitiveContent] =
			await Promise.all([
				this.bookRepository.count(),
				this.chapterRepository.count(),
				this.pageRepository.count(),
				this.tagRepository.count({}),
				this.authorRepository.count
					? this.authorRepository.count({})
					: Promise.resolve(0), // Stub
				this.sensitiveContentRepository.count
					? this.sensitiveContentRepository.count({})
					: Promise.resolve(0), // Stub
			]);

		return {
			books,
			chapters,
			pages,
			tags,
			authors: 0,
			sensitiveContent: 0,
		};
	}

	async getQueueStats() {
		const getStats = async (queue: Queue) => {
			const [counts, jobs] = await Promise.all([
				queue.getJobCounts(),
				queue.getJobs(['active', 'waiting', 'delayed'], 0, 10, true),
			]);

			const jobsWithState = await Promise.all(
				(jobs as Job<QueueJobData>[]).map(async (job) => ({
					job,
					state: await job.getState(),
				})),
			);

			const mapJob = ({ job }: { job: Job<QueueJobData> }) => ({
				id: job.id,
				bookId: job.data?.bookId || null,
				chapterId:
					job.data?.chapterId ||
					(job.data?.source === 'CHAPTER' && job.data.entityId) ||
					null,
			});

			return {
				name: queue.name,
				counts: {
					waiting: counts.waiting,
					active: counts.active,
					completed: counts.completed,
					failed: counts.failed,
					delayed: counts.delayed,
				},
				activeJobs: jobsWithState
					.filter((j) => j.state === 'active')
					.map(mapJob),
				pendingJobs: jobsWithState
					.filter(
						(j) =>
							j.state === 'waiting' ||
							j.state === 'prioritized' ||
							j.state === 'delayed',
					)
					.map(mapJob),
			};
		};

		return Promise.all([
			getStats(this.bookUpdateQueue),
			getStats(this.chapterScrapingQueue),
			getStats(this.coverImageQueue),
			getStats(this.fixChapterQueue),
			getStats(this.textProcessingQueue),
		]);
	}

	async getStuckEntities(hours: number) {
		const [chapters, covers] = await Promise.all([
			this.chapterRepository.findStuckChapters(hours),
			this.coverRepository.findStuckCovers(hours),
		]);
		return { chapters, covers };
	}

	async getBooksWithCoverIssues(page: number, limit: number) {
		const [books, total] =
			await this.bookRepository.findBooksWithCoverIssues(page, limit);

		const mappedBooks = books.map((book) => {
			const b = this.mapBookLocalizations(book);
			return {
				...b,
				cover: null,
				coverMetadata: null,
				coverVariants: [],
			} as unknown as BookListItem;
		});

		return new PageDto(mappedBooks, {
			page,
			total,
			lastPage: Math.ceil(total / limit) || 1,
		});
	}
}
