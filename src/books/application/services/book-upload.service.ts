import * as path from 'node:path';
import { UploadTextContentDto } from '@books/application/dto/upload-text-content.dto';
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
import { ChapterTextSanitizerService } from '@books/application/services/chapter-text-sanitizer.service';
import {
	FORMAT_TO_EXTENSION,
	MIMETYPE_TO_FORMAT,
} from '@books/domain/constants/content-types.constants';
import { COVER_VARIANT_WIDTHS } from '@books/domain/constants/cover.constants';
import { BookEvents } from '@books/domain/constants/events.constant';
import { Chapter } from '@books/domain/entities/chapter';
import { Cover } from '@books/domain/entities/cover';
import { Page } from '@books/domain/entities/page';
import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { DocumentFormat } from '@books/domain/enums/document-format.enum';
import { ExportFormat } from '@books/domain/enums/export-format.enum';
import {
	BadRequestException,
	Inject,
	Injectable,
	NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import pLimit from 'p-limit';
import { Counter, Histogram } from 'prom-client';
import { StorageBucket } from 'src/common/enum/storage-bucket.enum';
import { getImageDimensions } from 'src/common/utils/image.utils';
import { CustomLogger } from 'src/custom.logger';
import { FilesService } from 'src/files/application/services/files.service';

/**
 * Service responsável por upload de capas e páginas de capítulos
 */
@Injectable()
export class BookUploadService {
	private getErrorMessage(error: unknown): string {
		if (
			typeof error === 'object' &&
			error !== null &&
			'message' in error &&
			typeof (error as { message?: unknown }).message === 'string'
		) {
			return (error as { message: string }).message;
		}
		return error instanceof Error ? error.message : String(error);
	}

	constructor(
		@Inject(I_BOOK_REPOSITORY)
		private readonly bookRepository: IBookRepository,
		@Inject(I_COVER_REPOSITORY)
		private readonly coverRepository: ICoverRepository,
		@Inject(I_PAGE_REPOSITORY)
		private readonly pageRepository: IPageRepository,
		@Inject(I_CHAPTER_REPOSITORY)
		private readonly chapterRepository: IChapterRepository,
		private readonly filesService: FilesService,
		private readonly eventEmitter: EventEmitter2,
		private readonly logger: CustomLogger,
		@InjectMetric('file_uploads_total')
		private readonly uploadCounter: Counter,
		@InjectMetric('file_upload_size_bytes')
		private readonly uploadSize: Histogram,
		@InjectMetric('file_upload_duration_seconds')
		private readonly uploadDuration: Histogram,
		private readonly textSanitizer: ChapterTextSanitizerService,
	) {
		this.logger.setContext('BookUploadService');
	}

	/**
	 * Upload de uma única capa para um livro
	 */
	async uploadCover(
		bookId: string,
		file: Express.Multer.File,
		title?: string,
	): Promise<Cover> {
		const startTime = Date.now();

		this.logger.logFileUpload({
			fileName: file.originalname,
			message: 'Starting cover upload',
			metadata: {
				bookId,
				fileSize: file.size,
				mimeType: file.mimetype,
			},
		});

		this.uploadSize.observe({ type: 'cover' }, file.size);

		const book = await this.bookRepository.findById(bookId, ['covers']);

		if (!book) {
			this.logger.warn(
				`Book with id ${bookId} not found`,
				'BookUploadService',
			);
			this.uploadCounter.inc({ type: 'cover', status: 'error' });
			throw new NotFoundException(`Book with id ${bookId} not found`);
		}

		if (!file.mimetype.match(/^image\//)) {
			this.uploadCounter.inc({ type: 'cover', status: 'error' });
			throw new BadRequestException('Only image files are allowed');
		}

		try {
			const extension = path.extname(file.originalname) || '.jpg';

			const dimensions = await getImageDimensions(file.buffer);

			const savedPath = await this.filesService.saveBufferFile(
				file.buffer,
				extension,
				StorageBucket.BOOKS,
				COVER_VARIANT_WIDTHS,
			);

			const cover = this.coverRepository.create({
				title: title || file.originalname,
				url: savedPath,
				metadata: dimensions
					? {
							width: dimensions.width,
							height: dimensions.height,
							sizeBytes: file.size,
							mimeType: file.mimetype,
						}
					: null,
				book: book,
				index: book.covers.length,
				selected: book.covers.length === 0,
			});

			const savedCover = await this.coverRepository.save(cover);

			const duration = Date.now() - startTime;

			this.uploadCounter.inc({ type: 'cover', status: 'success' });
			this.uploadDuration.observe({ type: 'cover' }, duration / 1000);

			this.logger.logFileUpload({
				fileName: file.originalname,
				message: 'Cover uploaded successfully',
				metadata: {
					bookId: book.id,
					bookTitle: book.title,
					coverId: savedCover.id,
					duration,
				},
			});

			this.logger.logPerformance({
				operation: 'cover_upload',
				duration,
				metadata: {
					bookId,
					fileSize: file.size,
				},
			});

			this.eventEmitter.emit(BookEvents.COVER_UPLOADED, {
				bookId: book.id,
				coverId: savedCover.id,
				url: savedPath,
			});

			return savedCover;
		} catch (error: unknown) {
			const duration = Date.now() - startTime;
			this.uploadCounter.inc({ type: 'cover', status: 'error' });
			this.uploadDuration.observe({ type: 'cover' }, duration / 1000);

			const normalizedError =
				error instanceof Error
					? error
					: new Error(this.getErrorMessage(error));

			this.logger.error(normalizedError, 'BookUploadService', {
				bookId,
				fileName: file.originalname,
			});
			throw error;
		}
	}

	/**
	 * Substitui a imagem de uma capa existente
	 */
	async replaceCoverImage(
		bookId: string,
		coverId: string,
		file: Express.Multer.File,
		title?: string,
	): Promise<Cover> {
		const startTime = Date.now();

		this.logger.logFileUpload({
			fileName: file.originalname,
			message: 'Starting cover image replacement',
			metadata: {
				bookId,
				coverId,
				fileSize: file.size,
				mimeType: file.mimetype,
			},
		});

		this.uploadSize.observe({ type: 'cover_replace' }, file.size);

		const cover = await this.coverRepository.findById(coverId, ['book']);

		if (!cover || cover.book.id !== bookId) {
			this.logger.warn(
				`Cover with id ${coverId} not found for book ${bookId}`,
				'BookUploadService',
			);
			this.uploadCounter.inc({ type: 'cover_replace', status: 'error' });
			throw new NotFoundException(
				`Cover with id ${coverId} not found for book ${bookId}`,
			);
		}

		if (!file.mimetype.match(/^image\//)) {
			this.uploadCounter.inc({ type: 'cover_replace', status: 'error' });
			throw new BadRequestException('Only image files are allowed');
		}

		try {
			// Delete old image file if exists
			if (cover.url) {
				try {
					await this.filesService.deleteFile(
						cover.url,
						StorageBucket.BOOKS,
					);
				} catch {
					this.logger.warn(
						`Failed to delete old cover image: ${cover.url}`,
						'BookUploadService',
					);
				}
			}

			const extension = path.extname(file.originalname) || '.jpg';

			const dimensions = await getImageDimensions(file.buffer);

			const savedPath = await this.filesService.saveBufferFile(
				file.buffer,
				extension,
				StorageBucket.BOOKS,
				COVER_VARIANT_WIDTHS,
			);

			cover.url = savedPath;
			cover.metadata = dimensions
				? {
						width: dimensions.width,
						height: dimensions.height,
						sizeBytes: file.size,
						mimeType: file.mimetype,
					}
				: null;
			// Whoever uploads an image over the shown cover chose what to show.
			cover.autoSelected = false;
			if (title !== undefined) {
				cover.title = title;
			}

			const updatedCover = await this.coverRepository.save(cover);

			const duration = Date.now() - startTime;

			this.uploadCounter.inc({
				type: 'cover_replace',
				status: 'success',
			});
			this.uploadDuration.observe(
				{ type: 'cover_replace' },
				duration / 1000,
			);

			this.logger.logFileUpload({
				fileName: file.originalname,
				message: 'Cover image replaced successfully',
				metadata: {
					bookId,
					coverId,
					duration,
				},
			});

			this.eventEmitter.emit(BookEvents.COVER_UPDATED, {
				bookId,
				coverId,
				url: savedPath,
			});

			return updatedCover;
		} catch (error: unknown) {
			const duration = Date.now() - startTime;
			this.uploadCounter.inc({ type: 'cover_replace', status: 'error' });
			this.uploadDuration.observe(
				{ type: 'cover_replace' },
				duration / 1000,
			);

			const normalizedError =
				error instanceof Error
					? error
					: new Error(this.getErrorMessage(error));

			this.logger.error(normalizedError, 'BookUploadService', {
				bookId,
				coverId,
				fileName: file.originalname,
			});
			throw error;
		}
	}

	/**
	 * Upload de múltiplas capas para um livro
	 */
	async uploadMultipleCovers(
		bookId: string,
		files: Express.Multer.File[],
	): Promise<Cover[]> {
		const startTime = Date.now();

		this.logger.log(
			`Uploading ${files.length} covers for book: ${bookId}`,
			'BookUploadService',
		);

		if (files.length === 0) {
			throw new BadRequestException('No files provided');
		}

		if (files.length > 10) {
			throw new BadRequestException('Maximum 10 covers per upload');
		}

		const book = await this.bookRepository.findById(bookId, ['covers']);

		if (!book) {
			this.logger.warn(
				`Book with id ${bookId} not found`,
				'BookUploadService',
			);
			throw new NotFoundException(`Book with id ${bookId} not found`);
		}

		const savedPaths: string[] = [];

		try {
			const limit = pLimit(5);

			const covers = await Promise.all(
				files.map((file, index) =>
					limit(async () => {
						if (!file.mimetype.match(/^image\//)) {
							throw new BadRequestException(
								`File ${file.originalname} is not an image`,
							);
						}

						const extension =
							path.extname(file.originalname) || '.jpg';

						const dimensions = await getImageDimensions(
							file.buffer,
						);

						const savedPath =
							await this.filesService.saveBufferFile(
								file.buffer,
								extension,
								StorageBucket.BOOKS,
								COVER_VARIANT_WIDTHS,
							);
						savedPaths.push(savedPath);

						return this.coverRepository.create({
							title: file.originalname,
							url: savedPath,
							metadata: dimensions
								? {
										width: dimensions.width,
										height: dimensions.height,
										sizeBytes: file.size,
										mimeType: file.mimetype,
									}
								: null,
							book: book,
							index: book.covers.length + index,
							selected: book.covers.length === 0 && index === 0,
						});
					}),
				),
			);

			const savedCovers = await this.coverRepository.saveAll(covers);

			const duration = Date.now() - startTime;

			this.logger.logPerformance({
				operation: 'multiple_covers_upload',
				duration,
				metadata: {
					bookId,
					coversCount: savedCovers.length,
					totalSize: files.reduce((sum, f) => sum + f.size, 0),
				},
			});

			this.logger.log(
				`${savedCovers.length} covers uploaded successfully for book: ${book.title}`,
				'BookUploadService',
			);

			this.eventEmitter.emit(BookEvents.COVERS_UPLOADED, {
				bookId: book.id,
				count: savedCovers.length,
				coverIds: savedCovers.map((c) => c.id),
			});

			return savedCovers;
		} catch (error: unknown) {
			if (savedPaths.length > 0) {
				await Promise.all(
					savedPaths.map((p) =>
						this.filesService
							.deleteFile(p, StorageBucket.BOOKS)
							.catch((e: unknown) =>
								this.logger.warn(
									`Failed to clean up file ${p} after upload error: ${this.getErrorMessage(e)}`,
									'BookUploadService',
								),
							),
					),
				);
			}

			const normalizedError =
				error instanceof Error
					? error
					: new Error(this.getErrorMessage(error));

			this.logger.error(normalizedError, 'BookUploadService', {
				bookId,
				filesCount: files.length,
			});
			throw error;
		}
	}

	/**
	 * Upload de páginas para um capítulo
	 */
	async uploadChapterPages(
		chapterId: string,
		files: Express.Multer.File[],
		indices: number[],
	): Promise<Page[]> {
		const startTime = Date.now();

		this.logger.logChapterProcessing({
			chapterId,
			message: `Starting upload of ${files.length} pages`,
			metadata: {
				filesCount: files.length,
				indicesCount: indices.length,
			},
		});

		if (files.length === 0) {
			throw new BadRequestException('No files provided');
		}

		if (files.length !== indices.length) {
			throw new BadRequestException(
				'Number of files must match number of indices',
			);
		}

		if (files.length > 100) {
			throw new BadRequestException('Maximum 100 pages per upload');
		}

		const uniqueIndices = new Set(indices);
		if (uniqueIndices.size !== indices.length) {
			throw new BadRequestException('Duplicate indices found');
		}

		const chapter = await this.chapterRepository.findById(chapterId, [
			'pages',
			'book',
		]);

		if (!chapter) {
			this.logger.warn(
				`Chapter with id ${chapterId} not found`,
				'BookUploadService',
			);
			throw new NotFoundException(
				`Chapter with id ${chapterId} not found`,
			);
		}

		const existingIndices = chapter.pages.map((p) => p.index);
		const conflictingIndices = indices.filter((i) =>
			existingIndices.includes(i),
		);

		if (conflictingIndices.length > 0) {
			throw new BadRequestException(
				`Pages with indices ${conflictingIndices.join(', ')} already exist`,
			);
		}

		try {
			const pages = await Promise.all(
				files.map(async (file, i) => {
					if (!file.mimetype.match(/^image\//)) {
						throw new BadRequestException(
							`File ${file.originalname} is not an image`,
						);
					}

					const extension = path.extname(file.originalname) || '.jpg';

					const dimensions = await getImageDimensions(file.buffer);

					const savedPath = await this.filesService.saveBufferFile(
						file.buffer,
						extension,
						StorageBucket.BOOKS,
					);

					return this.pageRepository.create({
						index: indices[i],
						path: savedPath,
						metadata: dimensions
							? {
									width: dimensions.width,
									height: dimensions.height,
									sizeBytes: file.size,
									mimeType: file.mimetype,
								}
							: null,
						chapter: chapter,
					});
				}),
			);

			const savedPages = await this.pageRepository.saveAll(pages);
			await this.chapterRepository.update(chapterId, {
				manualPages: true,
			});

			const duration = Date.now() - startTime;

			this.logger.logChapterProcessing({
				chapterId,
				message: 'Pages uploaded successfully',
				metadata: {
					pagesCount: savedPages.length,
					duration,
					bookId: chapter.book?.id,
					totalSize: files.reduce((sum, f) => sum + f.size, 0),
				},
			});

			this.logger.logPerformance({
				operation: 'chapter_pages_upload',
				duration,
				metadata: {
					chapterId,
					pagesCount: savedPages.length,
				},
			});

			this.eventEmitter.emit(BookEvents.PAGES_UPLOADED, {
				chapterId: chapter.id,
				bookId: chapter.book?.id,
				count: savedPages.length,
			});

			return savedPages;
		} catch (error: unknown) {
			const normalizedError =
				error instanceof Error
					? error
					: new Error(this.getErrorMessage(error));

			this.logger.error(normalizedError, 'BookUploadService', {
				chapterId,
				filesCount: files.length,
			});
			throw error;
		}
	}

	// ==================== UPLOAD DE DOCUMENTOS (PDF/EPUB) ====================

	/**
	 * Upload de um documento (PDF/EPUB) para um capítulo
	 * O documento é salvo sem compressão (já são formatos comprimidos)
	 */
	async uploadChapterDocument(
		chapterId: string,
		file: Express.Multer.File,
		title?: string,
	): Promise<Chapter> {
		const startTime = Date.now();

		this.logger.logChapterProcessing({
			chapterId,
			message: `Starting document upload: ${file.originalname}`,
			metadata: {
				fileSize: file.size,
				mimeType: file.mimetype,
			},
		});

		this.uploadSize.observe({ type: 'document' }, file.size);

		const chapter = await this.chapterRepository.findById(chapterId, [
			'book',
		]);

		if (!chapter) {
			this.logger.warn(
				`Chapter with id ${chapterId} not found`,
				'BookUploadService',
			);
			this.uploadCounter.inc({ type: 'document', status: 'error' });
			throw new NotFoundException(
				`Chapter with id ${chapterId} not found`,
			);
		}

		// Detecta formato baseado no mimetype
		const documentFormat = MIMETYPE_TO_FORMAT[file.mimetype];
		if (!documentFormat) {
			this.uploadCounter.inc({ type: 'document', status: 'error' });
			throw new BadRequestException(
				`Tipo de arquivo não suportado: ${file.mimetype}. Use PDF ou EPUB.`,
			);
		}

		try {
			// Deleta documento anterior se existir
			if (chapter.documentPath) {
				try {
					await this.filesService.deleteFile(
						chapter.documentPath,
						StorageBucket.BOOKS,
					);
				} catch {
					this.logger.warn(
						`Falha ao deletar documento anterior: ${chapter.documentPath}`,
						'BookUploadService',
					);
				}
			}

			// Salva o documento (sem compressão - PDF/EPUB já são comprimidos)
			const extension = FORMAT_TO_EXTENSION[documentFormat];
			const savedPath = await this.filesService.saveBufferFile(
				file.buffer,
				extension,
				StorageBucket.BOOKS,
			);

			// Atualiza o capítulo
			chapter.contentType = ContentType.DOCUMENT;
			chapter.documentPath = savedPath;
			chapter.documentFormat = documentFormat;
			chapter.scrapingStatus = null; // Documentos não precisam de scraping

			// Limpa campos não utilizados
			chapter.content = null;
			chapter.contentFormat = null;

			// Atualiza título se fornecido
			if (title) {
				chapter.title = title;
			}

			const savedChapter = await this.chapterRepository.save(chapter);

			// Atualiza formatos disponíveis no livro
			await this.updateBookAvailableFormats(
				chapter.book.id,
				documentFormat,
			);

			const duration = Date.now() - startTime;

			this.uploadCounter.inc({ type: 'document', status: 'success' });
			this.uploadDuration.observe({ type: 'document' }, duration / 1000);

			this.logger.logChapterProcessing({
				chapterId,
				message: 'Document uploaded successfully',
				metadata: {
					documentFormat,
					duration,
					bookId: chapter.book?.id,
					fileSize: file.size,
				},
			});

			this.eventEmitter.emit(BookEvents.DOCUMENT_UPLOADED, {
				chapterId: chapter.id,
				bookId: chapter.book?.id,
				format: documentFormat,
			});

			return savedChapter;
		} catch (error: unknown) {
			const duration = Date.now() - startTime;
			this.uploadCounter.inc({ type: 'document', status: 'error' });
			this.uploadDuration.observe({ type: 'document' }, duration / 1000);

			const normalizedError =
				error instanceof Error
					? error
					: new Error(this.getErrorMessage(error));

			this.logger.error(normalizedError, 'BookUploadService', {
				chapterId,
				fileName: file.originalname,
			});
			throw error;
		}
	}

	// ==================== UPLOAD DE CONTEÚDO TEXTUAL ====================

	/**
	 * Upload de conteúdo textual (Markdown/HTML/Plain) para um capítulo
	 * Usado para Light Novels e conteúdo de texto
	 */
	async uploadChapterTextContent(
		chapterId: string,
		dto: UploadTextContentDto,
	): Promise<Chapter> {
		const startTime = Date.now();

		this.logger.logChapterProcessing({
			chapterId,
			message: 'Starting text content upload',
			metadata: {
				format: dto.format,
				contentLength: dto.content.length,
			},
		});

		const chapter = await this.chapterRepository.findById(chapterId, [
			'book',
		]);

		if (!chapter) {
			this.logger.warn(
				`Chapter with id ${chapterId} not found`,
				'BookUploadService',
			);
			throw new NotFoundException(
				`Chapter with id ${chapterId} not found`,
			);
		}

		const content = this.textSanitizer.sanitize(dto.content, dto.format);

		try {
			// Deleta documento anterior se existir (mudando de DOCUMENT para TEXT)
			if (chapter.documentPath) {
				try {
					await this.filesService.deleteFile(
						chapter.documentPath,
						StorageBucket.BOOKS,
					);
				} catch {
					this.logger.warn(
						`Falha ao deletar documento anterior: ${chapter.documentPath}`,
						'BookUploadService',
					);
				}
			}

			const changes = {
				contentType: ContentType.TEXT,
				content,
				contentFormat: dto.format,
				scrapingStatus: null, // Texto não precisa de scraping
				documentPath: null,
				documentFormat: null,
			};
			// `save` omite as colunas que uma réplica atrasada mostra iguais, e o
			// texto poderia ficar com o formato de outra edição.
			const savedChapter = await this.chapterRepository.updateLocked(
				chapterId,
				() => changes,
			);
			if (!savedChapter) {
				throw new NotFoundException(
					`Chapter with id ${chapterId} not found`,
				);
			}

			await this.bookRepository.touch(chapter.book.id);

			// Atualiza formatos disponíveis no livro
			const exportFormat = this.contentFormatToExportFormat(dto.format);
			await this.updateBookAvailableFormats(
				chapter.book.id,
				exportFormat,
			);

			const duration = Date.now() - startTime;

			this.logger.logChapterProcessing({
				chapterId,
				message: 'Text content uploaded successfully',
				metadata: {
					contentFormat: dto.format,
					duration,
					bookId: chapter.book?.id,
					contentLength: dto.content.length,
				},
			});

			this.eventEmitter.emit(BookEvents.CONTENT_UPLOADED, {
				chapterId: chapter.id,
				bookId: chapter.book?.id,
				format: dto.format,
			});

			return savedChapter;
		} catch (error: unknown) {
			const normalizedError =
				error instanceof Error
					? error
					: new Error(this.getErrorMessage(error));

			this.logger.error(normalizedError, 'BookUploadService', {
				chapterId,
				contentFormat: dto.format,
			});
			throw error;
		}
	}

	// ==================== HELPERS ====================

	/**
	 * Atualiza a lista de formatos disponíveis para um livro
	 */
	private async updateBookAvailableFormats(
		bookId: string,
		newFormat: ExportFormat | DocumentFormat | string,
	): Promise<void> {
		const book = await this.bookRepository.findById(bookId);

		if (!book) return;

		const currentFormats = book.availableFormats || [];
		const formatString = newFormat as ExportFormat;

		if (!currentFormats.includes(formatString)) {
			book.availableFormats = [...currentFormats, formatString];
			await this.bookRepository.save(book);

			this.logger.debug(
				`Updated book ${bookId} availableFormats: ${book.availableFormats.join(', ')}`,
			);
		}
	}

	/**
	 * Converte ContentFormat para ExportFormat
	 */
	private contentFormatToExportFormat(format: ContentFormat): ExportFormat {
		switch (format) {
			case ContentFormat.MARKDOWN:
				return ExportFormat.MARKDOWN;
			case ContentFormat.HTML:
			case ContentFormat.PLAIN:
				// HTML e PLAIN podem ser exportados como PDF
				return ExportFormat.PDF;
			default:
				return ExportFormat.PDF;
		}
	}
}
