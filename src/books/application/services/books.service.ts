import { MEILI_CLIENT } from '@/infrastructure/meilisearch/meilisearch.constants';
import { BookChaptersCursorOptionsDto } from '@books/application/dto/book-chapters-cursor-options.dto';
import { BookChaptersCursorPageDto } from '@books/application/dto/book-chapters-cursor-page.dto';
import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { BookRelationshipsQueryDto } from '@books/application/dto/book-relationships-query.dto';
import { CreateBookRelationshipDto } from '@books/application/dto/create-book-relationship.dto';
import { CreateBookDto } from '@books/application/dto/create-book.dto';
import { OrderChaptersDto } from '@books/application/dto/order-chapters.dto';
import { OrderCoversDto } from '@books/application/dto/order-covers.dto';
import { ProcessingChaptersOptionsDto } from '@books/application/dto/processing-chapters-options.dto';
import { ScrapeCoverDto } from '@books/application/dto/scrape-cover.dto';
import { UpdateBookRelationshipDto } from '@books/application/dto/update-book-relationship.dto';
import { UpdateBookDto } from '@books/application/dto/update-book.dto';
import { UpdateChapterDto } from '@books/application/dto/update-chapter.dto';
import { UploadCoverDto } from '@books/application/dto/upload-cover.dto';
import {
	AuthorsFilterStrategy,
	ExcludeTagsFilterStrategy,
	FilterStrategy,
	IdFilterStrategy,
	PublicationFilterStrategy,
	SearchFilterStrategy,
	SensitiveContentFilterStrategy,
	SitesFilterStrategy,
	TagsFilterStrategy,
	TypeFilterStrategy,
} from '@books/application/strategies';
import { Book } from '@books/domain/entities/book';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Meilisearch } from 'meilisearch';
import { ImageMetadata } from 'src/common/domain/value-objects/image-metadata.vo';
import { CursorPageDto } from 'src/common/pagination/cursor-page.dto';
import { PageDto } from 'src/common/pagination/page.dto';
import { BookBookRelationshipService } from './book-book-relationship.service';
import { BookCreationService } from './book-creation.service';
import { BookQueryService } from './book-query.service';
import { BookRelationshipService } from './book-relationship.service';
import { BookUpdateService } from './book-update.service';
import { ChapterManagementService } from './chapter-management.service';
import { ChapterService } from './chapter.service';

/**
 * BooksService refatorado - agora atua como orquestrador (Facade)
 * delegando responsabilidades para serviços especializados
 */
@Injectable()
export class BooksService {
	logger = new Logger(BooksService.name);
	readonly filterStrategies: FilterStrategy[];

	constructor(
		private readonly bookCreationService: BookCreationService,
		private readonly bookUpdateService: BookUpdateService,
		private readonly bookQueryService: BookQueryService,
		private readonly chapterManagementService: ChapterManagementService,
		private readonly chapterService: ChapterService,
		private readonly bookRelationshipService: BookRelationshipService,
		private readonly bookBookRelationshipService: BookBookRelationshipService,
		@Inject(MEILI_CLIENT) private readonly meiliClient: Meilisearch,
	) {
		this.filterStrategies = [
			new IdFilterStrategy(),
			new TypeFilterStrategy(),
			new SearchFilterStrategy(),
			new TagsFilterStrategy(),
			new ExcludeTagsFilterStrategy(),
			new PublicationFilterStrategy(),
			new AuthorsFilterStrategy(),
			new SensitiveContentFilterStrategy(),
			new SitesFilterStrategy(),
		];
	}

	// ==================== CRIAÇÃO ====================

	async createBook(dto: CreateBookDto) {
		return this.bookCreationService.createBook(dto);
	}

	async autoCreateBook(url: string) {
		return this.bookCreationService.autoCreateBook(url);
	}

	async checkBookTitleConflict(
		title: string,
		alternativeTitles: string[] = [],
	) {
		return this.bookCreationService.checkBookTitleConflict(
			title,
			alternativeTitles,
		);
	}

	// ==================== ATUALIZAÇÃO ====================

	async updateBook(id: string, dto: UpdateBookDto) {
		return this.bookUpdateService.updateBook(id, dto);
	}

	async selectCover(idBook: string, idCover: string) {
		return this.bookUpdateService.selectCover(idBook, idCover);
	}

	async updateCover(
		idBook: string,
		idCover: string,
		dto: { title?: string },
	) {
		return this.bookUpdateService.updateCover(idBook, idCover, dto);
	}

	async manualUploadCover(
		idBook: string,
		file: Express.Multer.File,
		dto: UploadCoverDto,
	) {
		return this.bookUpdateService.manualUploadCover(idBook, file, dto);
	}

	async scrapeCover(idBook: string, dto: ScrapeCoverDto) {
		return this.bookUpdateService.scrapeCover(idBook, dto);
	}

	async orderCovers(idBook: string, dto: OrderCoversDto[]) {
		return this.bookUpdateService.orderCovers(idBook, dto);
	}

	async fixCover(idBook: string, idCover: string) {
		return this.bookUpdateService.fixCover(idBook, idCover);
	}

	async fixBookCovers(idBook: string) {
		return this.bookUpdateService.fixBookCovers(idBook);
	}

	async toggleAutoUpdate(idBook: string, enabled: boolean) {
		return this.bookUpdateService.toggleAutoUpdate(idBook, enabled);
	}

	async resendBookUpdatedEvent(idBook: string) {
		return this.bookUpdateService.resendBookUpdatedEvent(idBook);
	}

	// ==================== CONSULTA ====================

	async getAllBooks(
		options: BookPageOptionsDto,
		maxWeightSensitiveContent = 0,
		userId?: string,
		targetLang?: string,
	): Promise<
		| PageDto<
				Omit<Book, 'covers'> & {
					cover: string | null;
					coverMetadata: ImageMetadata | null;
				}
		  >
		| CursorPageDto<
				Omit<Book, 'covers'> & {
					cover: string | null;
					coverMetadata: ImageMetadata | null;
				}
		  >
	> {
		return this.bookQueryService.getAllBooks(
			options,
			maxWeightSensitiveContent,
			userId,
			this.filterStrategies,
			targetLang,
		);
	}

	async getRandomBook(
		options: BookPageOptionsDto,
		maxWeightSensitiveContent = 0,
		userId?: string,
		targetLang?: string,
	): Promise<{ id: string }> {
		return this.bookQueryService.getRandomBook(
			options,
			maxWeightSensitiveContent,
			userId,
			this.filterStrategies,
			targetLang,
		);
	}

	async getOne(
		id: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
		forceMaster = false,
		targetLang?: string,
	) {
		return this.bookQueryService.getOne(
			id,
			maxWeightSensitiveContent,
			userId,
			forceMaster,
			targetLang,
		);
	}

	async getChapters(
		id: string,
		options: BookChaptersCursorOptionsDto,
		userid?: string,
		maxWeightSensitiveContent = 0,
	): Promise<BookChaptersCursorPageDto> {
		return this.bookQueryService.getChapters(
			id,
			options,
			userid,
			maxWeightSensitiveContent,
		);
	}

	async getOfflineSyncData(
		idBook: string,
		updatedSince?: Date,
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		return this.chapterService.getOfflineSyncData(
			idBook,
			updatedSince,
			maxWeightSensitiveContent,
			userId,
		);
	}

	async getCovers(
		id: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		return this.bookQueryService.getCovers(
			id,
			maxWeightSensitiveContent,
			userId,
		);
	}

	async getInfos(
		id: string,
		maxWeightSensitiveContent = 0,
		userId?: string,
		targetLang?: string,
	) {
		return this.bookQueryService.getInfos(
			id,
			maxWeightSensitiveContent,
			userId,
			targetLang,
		);
	}

	async verifyBook(idBook: string) {
		return this.bookQueryService.verifyBook(idBook);
	}

	async getDashboardOverview() {
		return this.bookQueryService.getDashboardOverview();
	}

	async getProcessBook() {
		return this.bookQueryService.getProcessBook();
	}

	async getProcessingChapters(options: ProcessingChaptersOptionsDto) {
		return this.bookQueryService.getProcessingChapters(options);
	}

	async getQueueStats() {
		return this.bookQueryService.getQueueStats();
	}

	async getStuckEntities(hours: number) {
		return this.bookQueryService.getStuckEntities(hours);
	}

	async getBooksWithCoverIssues(page: number, limit: number) {
		return this.bookQueryService.getBooksWithCoverIssues(page, limit);
	}

	// ==================== GERENCIAMENTO DE CAPÍTULOS ====================

	async updateChapter(idBook: string, dto: UpdateChapterDto[]) {
		return this.chapterManagementService.updateChapters(idBook, dto);
	}

	async orderChapters(idBook: string, chapters: OrderChaptersDto[]) {
		return this.chapterManagementService.orderChapters(idBook, chapters);
	}

	async fixBook(idBook: string) {
		await this.bookUpdateService.fixBookCovers(idBook);
		return this.chapterManagementService.fixBookChapters(idBook);
	}

	async resetBook(idBook: string) {
		return this.chapterManagementService.resetBookChapters(idBook);
	}

	// ==================== RELACIONAMENTOS ====================

	async createBookRelationship(
		idBook: string,
		dto: CreateBookRelationshipDto,
	) {
		return this.bookBookRelationshipService.createRelationship(idBook, dto);
	}

	async updateBookRelationship(
		idBook: string,
		idRelationship: string,
		dto: UpdateBookRelationshipDto,
	) {
		return this.bookBookRelationshipService.updateRelationship(
			idBook,
			idRelationship,
			dto,
		);
	}

	async deleteBookRelationship(idBook: string, idRelationship: string) {
		return this.bookBookRelationshipService.deleteRelationship(
			idBook,
			idRelationship,
		);
	}

	async getBookRelationships(
		idBook: string,
		query: BookRelationshipsQueryDto,
		maxWeightSensitiveContent = 0,
		userId?: string,
	) {
		return this.bookBookRelationshipService.listRelationships(
			idBook,
			query,
			maxWeightSensitiveContent,
			userId,
		);
	}

	async findOrCreateSensitiveContent(sensitiveContentNames: string[]) {
		return this.bookRelationshipService.findOrCreateSensitiveContent(
			sensitiveContentNames,
		);
	}
}
