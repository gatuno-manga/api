import { promises as fs } from 'node:fs';
import { PassThrough, Readable, pipeline } from 'node:stream';
import { promisify } from 'node:util';
import {
	BookDownloadFormat,
	DownloadBookBodyDto,
} from '@books/application/dto/download-book-body.dto';
import {
	ChapterDownloadFormat,
	DownloadChapterQueryDto,
} from '@books/application/dto/download-chapter-query.dto';
import { DownloadStrategy } from '@books/application/strategies/download.strategy';
import { PdfStrategy } from '@books/application/strategies/pdf.strategy';
import { PdfsZipStrategy } from '@books/application/strategies/pdfs-zip.strategy';
import { ZipStrategy } from '@books/application/strategies/zip.strategy';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import {
	ForbiddenException,
	Injectable,
	Logger,
	NotFoundException,
	StreamableFile,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { UserAccessPolicyService } from 'src/users/application/use-cases/user-access-policy.service';
import { In, Repository } from 'typeorm';
import { DownloadCacheService } from './download-cache.service';

const pipelineAsync = promisify(pipeline);

@Injectable()
export class DownloadService {
	private readonly logger = new Logger(DownloadService.name);
	private readonly CACHE_THRESHOLD_BYTES: number;

	constructor(
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
		@InjectRepository(Book)
		private readonly bookRepository: Repository<Book>,
		private readonly cacheService: DownloadCacheService,
		private readonly zipStrategy: ZipStrategy,
		private readonly pdfStrategy: PdfStrategy,
		private readonly pdfsZipStrategy: PdfsZipStrategy,
		private readonly configService: AppConfigService,
		private readonly userAccessPolicyService: UserAccessPolicyService,
	) {
		// Converter MB para bytes
		const thresholdMB = this.configService.downloadCacheThresholdMB;
		this.CACHE_THRESHOLD_BYTES = thresholdMB * 1024 * 1024;
		this.logger.log(`Download cache threshold: ${thresholdMB}MB`);
	}

	/**
	 * Download de um capítulo individual
	 */
	async downloadChapter(
		chapterId: string,
		query: DownloadChapterQueryDto,
		maxWeightSensitiveContent = 0,
		userId?: string,
	): Promise<{
		file: StreamableFile;
		fileName: string;
		contentType: string;
	}> {
		this.logger.log(`Downloading chapter ${chapterId} as ${query.format}`);

		// Buscar capítulo com páginas e livro
		const chapter = await this.chapterRepository.findOne({
			where: { id: chapterId },
			relations: ['pages', 'book'],
		});

		if (!chapter?.book) {
			throw new NotFoundException(
				`Chapter with id ${chapterId} not found`,
			);
		}
		await this.findAccessibleBook(
			chapter.book.id,
			maxWeightSensitiveContent,
			userId,
		);

		if (!chapter.pages || chapter.pages.length === 0) {
			throw new NotFoundException(
				`Chapter ${chapterId} has no pages available`,
			);
		}

		// Selecionar estratégia baseada no formato
		const strategy =
			query.format === ChapterDownloadFormat.PDF
				? this.pdfStrategy
				: this.zipStrategy;

		const fileName = this.generateFileName(
			[chapter],
			strategy.getExtension(),
		);

		// Verificar cache usando stream
		const cachedStream = await this.cacheService.getStream(
			[chapterId],
			query.format,
			strategy.getExtension(),
		);

		if (cachedStream) {
			this.logger.log(`Returning cached file for chapter ${chapterId}`);
			return {
				file: new StreamableFile(cachedStream, {
					type: strategy.getContentType(),
					disposition: `attachment; filename="${fileName}"`,
				}),
				fileName,
				contentType: strategy.getContentType(),
			};
		}

		// Estimar tamanho
		const estimatedSize = this.estimateSize([chapter]);
		this.logger.log(
			`Estimated size: ${(estimatedSize / 1024 / 1024).toFixed(2)}MB`,
		);

		// Decidir estratégia: buffer (pequeno) ou streaming (grande)
		if (estimatedSize < this.CACHE_THRESHOLD_BYTES) {
			return this.downloadWithBufferCache(
				[chapter],
				strategy,
				[chapterId],
				query.format,
				fileName,
			);
		}
		return this.downloadWithStreamCache(
			[chapter],
			strategy,
			[chapterId],
			query.format,
			fileName,
		);
	}

	/**
	 * Download de um livro com capítulos selecionados
	 */
	async downloadBook(
		bookId: string,
		dto: DownloadBookBodyDto,
		maxWeightSensitiveContent = 0,
		userId?: string,
	): Promise<{
		file: StreamableFile;
		fileName: string;
		contentType: string;
	}> {
		const requestedIds = dto.chapterIds || [];
		const downloadAll = requestedIds.length === 0;
		this.logger.log(
			`Downloading book ${bookId} with ${downloadAll ? 'all' : requestedIds.length} chapters as ${dto.format}`,
		);

		// Buscar livro
		const book = await this.findAccessibleBook(
			bookId,
			maxWeightSensitiveContent,
			userId,
		);

		// Buscar capítulos (todos ou selecionados)
		let chapters: Chapter[];
		if (downloadAll) {
			// Buscar todos os capítulos do livro
			chapters = await this.chapterRepository.find({
				where: { book: { id: bookId } },
				relations: ['pages'],
				order: { index: 'ASC' },
			});
		} else {
			// Buscar capítulos selecionados
			chapters = await this.chapterRepository.find({
				where: {
					id: In(requestedIds),
					book: { id: bookId },
				},
				relations: ['pages'],
				order: { index: 'ASC' },
			});

			if (chapters.length !== requestedIds.length) {
				this.logger.warn(
					`Requested ${requestedIds.length} chapters, but only ${chapters.length} were found`,
				);
			}
		}

		// Verificar se há páginas
		const totalPages = chapters.reduce(
			(sum, ch) => sum + (ch.pages?.length || 0),
			0,
		);
		if (totalPages === 0) {
			throw new NotFoundException(
				'No pages available for the selected chapters',
			);
		}

		// Determinar estratégia baseada no formato
		let strategy: ZipStrategy | PdfsZipStrategy;
		let formatKey: string;

		if (dto.format === BookDownloadFormat.PDFS_ZIP) {
			// ZIP de PDFs: gerar PDF para cada capítulo e empacotar
			formatKey = 'pdfs_zip';
			strategy = this.pdfsZipStrategy;
			this.logger.log('Using PDFs ZIP strategy');
		} else {
			// ZIP de imagens
			formatKey = 'images_zip';
			strategy = this.zipStrategy;
		}

		// Obter IDs dos capítulos para cache
		const chapterIdsForCache = chapters.map((ch) => ch.id);

		const fileName = this.generateFileName(
			chapters,
			strategy.getExtension(),
			book.title,
		);

		// Verificar cache usando stream
		const cachedStream = await this.cacheService.getStream(
			chapterIdsForCache,
			formatKey,
			strategy.getExtension(),
		);

		if (cachedStream) {
			this.logger.log(`Returning cached file for book ${bookId}`);
			return {
				file: new StreamableFile(cachedStream, {
					type: strategy.getContentType(),
					disposition: `attachment; filename="${fileName}"`,
				}),
				fileName,
				contentType: strategy.getContentType(),
			};
		}

		// Estimar tamanho
		const estimatedSize = this.estimateSize(chapters);
		this.logger.log(
			`Estimated size: ${(estimatedSize / 1024 / 1024).toFixed(2)}MB for ${chapters.length} chapters`,
		);

		// Decidir estratégia: buffer (pequeno) ou streaming (grande)
		if (estimatedSize < this.CACHE_THRESHOLD_BYTES) {
			return this.downloadWithBufferCache(
				chapters,
				strategy,
				chapterIdsForCache,
				formatKey,
				fileName,
			);
		}
		return this.downloadWithStreamCache(
			chapters,
			strategy,
			chapterIdsForCache,
			formatKey,
			fileName,
		);
	}

	private async findAccessibleBook(
		bookId: string,
		maxWeightSensitiveContent: number,
		userId?: string,
	): Promise<Book> {
		const book = await this.bookRepository.findOne({
			where: { id: bookId },
			relations: ['tags', 'sensitiveContent'],
		});

		if (!book) {
			throw new NotFoundException(`Book with id ${bookId} not found`);
		}

		const accessible = await this.userAccessPolicyService.canAccessBook(
			book,
			maxWeightSensitiveContent,
			userId,
		);
		if (!accessible) {
			throw new ForbiddenException(
				`Book with id ${bookId} is blocked by access policy`,
			);
		}

		return book;
	}

	/**
	 * Gera um nome de arquivo descritivo
	 */
	private generateFileName(
		chapters: Chapter[],
		extension: string,
		bookTitle?: string,
	): string {
		if (chapters.length === 1) {
			const chapter = chapters[0];
			const sanitized = this.sanitizeFileName(
				`Cap_${chapter.index}_${chapter.title}`,
			);
			return `${sanitized}.${extension}`;
		}

		const sanitized = this.sanitizeFileName(bookTitle || 'Full_Book');
		return `${sanitized}_${chapters.length}_cap.${extension}`;
	}

	/**
	 * Remove caracteres inválidos de nomes de arquivo
	 */
	private sanitizeFileName(name: string): string {
		const controlChars = `${String.fromCharCode(0)}-${String.fromCharCode(31)}`;
		const controlCharsRegex = new RegExp(
			`[<>:"/\\\\|?*${controlChars}]`,
			'g',
		);
		return name.replace(controlCharsRegex, '_').trim();
	}

	/**
	 * Converte um stream em buffer
	 */
	private async streamToBuffer(stream: Readable): Promise<Buffer> {
		const chunks: Uint8Array[] = [];
		for await (const chunk of stream) {
			chunks.push(Buffer.from(chunk));
		}
		return Buffer.concat(chunks);
	}

	/**
	 * Estima o tamanho do arquivo baseado no tamanho real das páginas (sizeBytes)
	 */
	private estimateSize(chapters: Chapter[]): number {
		let totalBytes = 0;
		const DEFAULT_PAGE_SIZE = 2 * 1024 * 1024; // 2MB fallback

		for (const chapter of chapters) {
			for (const page of chapter.pages || []) {
				// Usa o tamanho real se disponível nos metadados, senão usa o padrão
				totalBytes += page.metadata?.sizeBytes || DEFAULT_PAGE_SIZE;
			}
		}

		// Adiciona 10% de margem de segurança para overhead de compactação/formato
		return Math.ceil(totalBytes * 1.1);
	}

	/**
	 * Download com estratégia de buffer (arquivos pequenos)
	 */
	private async downloadWithBufferCache(
		chapters: Chapter[],
		strategy: DownloadStrategy,
		cacheKey: string[],
		formatKey: string,
		fileName: string,
	): Promise<{
		file: StreamableFile;
		fileName: string;
		contentType: string;
	}> {
		this.logger.log('Using buffer cache strategy');

		// Gerar arquivo
		const bookTitle = chapters[0]?.book?.title || 'Livro';
		const file = await strategy.generate(chapters, bookTitle);

		// Converter para buffer
		const buffer = await this.streamToBuffer(file.getStream());

		// Cachear (fire-and-forget)
		this.cacheService
			.set(cacheKey, formatKey, strategy.getExtension(), buffer)
			.catch((err) =>
				this.logger.error(
					`Cache save failed: ${err instanceof Error ? err.message : String(err)}`,
				),
			);

		// Retornar buffer
		const stream = Readable.from(buffer);
		return {
			file: new StreamableFile(stream, {
				type: strategy.getContentType(),
				disposition: `attachment; filename="${fileName}"`,
			}),
			fileName,
			contentType: strategy.getContentType(),
		};
	}

	/**
	 * Download com estratégia de streaming (arquivos grandes)
	 */
	private async downloadWithStreamCache(
		chapters: Chapter[],
		strategy: DownloadStrategy,
		cacheKey: string[],
		formatKey: string,
		fileName: string,
	): Promise<{
		file: StreamableFile;
		fileName: string;
		contentType: string;
	}> {
		this.logger.log('Using streaming cache strategy');

		// Gerar stream do arquivo
		const bookTitle = chapters[0]?.book?.title || 'Livro';
		const file = await strategy.generate(chapters, bookTitle);
		const sourceStream = file.getStream();

		// Criar streams duplicados: um para cliente, outro para cache
		const toClient = new PassThrough();
		const toCache = new PassThrough();

		// Configurar error handling
		sourceStream.on('error', (err) => {
			this.logger.error(
				`Stream generation failed: ${err instanceof Error ? err.message : String(err)}`,
			);
			toClient.destroy(err);
			toCache.destroy(err);
		});

		// Duplicar stream
		sourceStream.pipe(toClient);
		sourceStream.pipe(toCache);

		// Salvar no cache em background
		this.saveToCacheAsync(
			cacheKey,
			formatKey,
			strategy.getExtension(),
			toCache,
		).catch((err) =>
			this.logger.error(
				`Async cache save failed: ${err instanceof Error ? err.message : String(err)}`,
			),
		);

		// Retornar stream para cliente
		return {
			file: new StreamableFile(toClient, {
				type: strategy.getContentType(),
				disposition: `attachment; filename="${fileName}"`,
			}),
			fileName,
			contentType: strategy.getContentType(),
		};
	}

	/**
	 * Salva stream no cache de forma assíncrona
	 */
	private async saveToCacheAsync(
		cacheKey: string[],
		format: string,
		extension: string,
		stream: Readable,
	): Promise<void> {
		const key = this.cacheService.generateCacheKey(cacheKey, format);
		const filePath = this.cacheService.getCacheFilePath(key, extension);
		const tempPath = `${filePath}.tmp`;

		try {
			// Garantir que o diretório do shard existe
			await this.cacheService.ensureShardDir(key);

			// Criar write stream para arquivo temporário
			const fileStream = (await import('node:fs')).createWriteStream(
				tempPath,
			);

			// Pipeline: stream -> arquivo temporário
			await pipelineAsync(stream, fileStream);

			// Renomear para arquivo final (atômico)
			await fs.rename(tempPath, filePath);

			// Registrar no Redis
			const redisKey = `${this.cacheService.REDIS_PREFIX}${key}`;
			const ttl = this.cacheService.TTL_SECONDS;
			await this.cacheService.redis.set(redisKey, filePath, 'EX', ttl);

			this.logger.log(`Async cache saved: ${key}`);
		} catch (error) {
			// Limpar arquivo temporário se falhou
			await fs.unlink(tempPath).catch(() => {});
			throw error;
		}
	}
}
