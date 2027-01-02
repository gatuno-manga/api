import { AppConfigService } from '@/infrastructure/app-config/app-config.service';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { ChapterUpgradePage } from '@books/infrastructure/database/entities/chapter-upgrade-page.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Cover } from '@books/infrastructure/database/entities/cover.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { toProcessedImagePath } from '@common/utils/image.utils';
import { locateStoredFile, storedFileId } from '@common/utils/stored-file.util';
import { StoragePort } from '@files/application/ports/storage.port';
import {
	STORED_FILE_REFERENCES_PORT,
	StoredFileReferencesPort,
} from '@files/application/ports/stored-file-references.port';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
	FindOptionsOrder,
	FindOptionsWhere,
	In,
	LessThan,
	MoreThan,
	Not,
	Raw,
	Repository,
} from 'typeorm';

export interface OrphanFile {
	bucket: StorageBucket;
	filename: string;
	size: number;
	lastModified: Date;
	reason: 'no_page_reference' | 'no_cover_reference';
}

export interface MissingFile {
	entityType: 'page' | 'cover';
	entityId: string | number;
	expectedPath: string;
	bookId?: string;
	chapterId?: string;
}

export interface CleanupReport {
	totalFilesScanned: number;
	orphanFilesFound: number;
	filesDeleted: number;
	spaceRecovered: number;
	errors: string[];
	dryRun: boolean;
}

const MEDIA_BUCKETS = [
	StorageBucket.BOOKS,
	StorageBucket.USERS,
	StorageBucket.PROCESSING,
];
/** A text mentions a tall image by the name it has before the split. */
const PART_SUFFIX = /_part\d+(?=\.\w+$)/;
const ORPHAN_BATCH_SIZE = 1000;
const MAX_ORPHANS = 10000;
const DELETED_BATCH_SIZE = 500;
const DELETE_CONCURRENCY = 20;

interface DeletableRow {
	id: string | number;
	deletedAt: Date | null;
}

@Injectable()
export class FileCleanupService {
	private readonly logger = new Logger(FileCleanupService.name);
	private readonly retentionDays: number;

	constructor(
		@InjectRepository(Page)
		private readonly pageRepository: Repository<Page>,
		@InjectRepository(Cover)
		private readonly coverRepository: Repository<Cover>,
		@InjectRepository(Book)
		private readonly bookRepository: Repository<Book>,
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
		@InjectRepository(ChapterUpgradePage)
		private readonly upgradePageRepository: Repository<ChapterUpgradePage>,
		private readonly appConfigService: AppConfigService,
		@Inject('STORAGE_PORT') private readonly storagePort: StoragePort,
		@Inject(STORED_FILE_REFERENCES_PORT)
		private readonly references: StoredFileReferencesPort,
	) {
		this.retentionDays = this.appConfigService.fileCleanup.retentionDays;
	}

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

	/** Deletes the file of a page or cover from the bucket that holds it. */
	async deleteFile(filePath: string): Promise<void> {
		const file = locateStoredFile(filePath, StorageBucket.BOOKS);
		if (!file) return;

		try {
			await this.storagePort.delete(file.key, file.bucket);
			this.logger.log(`File deleted from Storage: ${storedFileId(file)}`);
		} catch (error: unknown) {
			this.logger.error(
				`Error deleting file ${filePath} from Storage:`,
				error,
			);
			throw error;
		}
	}

	async findOrphanFiles(): Promise<OrphanFile[]> {
		this.logger.log(
			'Starting orphan file scan (Storage mode - Batched)...',
		);

		try {
			const orphanFiles: OrphanFile[] = [];
			const keysInTexts = await this.references.findKeysInTexts();

			for await (const batch of this.oldStoredFiles()) {
				orphanFiles.push(
					...(await this.withoutReference(batch, keysInTexts)),
				);
				if (orphanFiles.length >= MAX_ORPHANS) {
					this.logger.warn(
						'Too many orphan files found, truncating list at 10k items for safety.',
					);
					break;
				}
			}

			this.logger.log(`Found ${orphanFiles.length} orphan files`);
			return orphanFiles;
		} catch (error) {
			this.logger.error('Error scanning for orphan files:', error);
			throw error;
		}
	}

	/**
	 * A recent file may belong to a scrape or an upload whose row is not written
	 * yet, so only files older than the retention are candidates.
	 */
	private async *oldStoredFiles(): AsyncGenerator<OrphanFile[]> {
		const cutoffDate = this.retentionCutoff();
		let batch: OrphanFile[] = [];

		for (const bucket of MEDIA_BUCKETS) {
			for await (const file of this.storagePort.listAllFiles(bucket)) {
				if (file.mtime >= cutoffDate) continue;
				batch.push({
					bucket,
					filename: file.filename,
					size: file.size,
					lastModified: file.mtime,
					reason: 'no_page_reference',
				});
				if (batch.length < ORPHAN_BATCH_SIZE) continue;
				yield batch;
				batch = [];
			}
		}
		if (batch.length > 0) yield batch;
	}

	private async withoutReference(
		files: OrphanFile[],
		keysInTexts: Set<string>,
	): Promise<OrphanFile[]> {
		const unmentioned = files.filter(
			({ filename }) =>
				!keysInTexts.has(filename) &&
				!keysInTexts.has(toProcessedImagePath(filename)) &&
				!keysInTexts.has(filename.replace(PART_SUFFIX, '')),
		);
		const referenced = await this.references.findReferenced(
			unmentioned.map(({ bucket, filename }) => ({
				bucket,
				key: filename,
			})),
		);
		return unmentioned.filter(
			({ bucket, filename }) =>
				!referenced.has(storedFileId({ bucket, key: filename })),
		);
	}

	private retentionCutoff(): Date {
		const cutoffDate = new Date();
		cutoffDate.setDate(cutoffDate.getDate() - this.retentionDays);
		return cutoffDate;
	}

	async cleanupOrphanFiles(dryRun = true): Promise<CleanupReport> {
		this.logger.log(`Starting orphan cleanup (dryRun: ${dryRun})...`);

		const orphanFiles = await this.findOrphanFiles();
		const report: CleanupReport = {
			totalFilesScanned: orphanFiles.length,
			orphanFilesFound: orphanFiles.length,
			filesDeleted: 0,
			spaceRecovered: 0,
			errors: [],
			dryRun,
		};

		if (dryRun) {
			this.logger.log('Dry run - no files will be deleted');
			return report;
		}

		for (const file of orphanFiles) {
			try {
				await this.storagePort.delete(file.filename, file.bucket);
				report.filesDeleted++;
				report.spaceRecovered += file.size;
				this.logger.log(`Deleted orphan file: ${file.filename}`);
			} catch (error: unknown) {
				const errorMsg = `Failed to delete ${file.filename}: ${this.getErrorMessage(error)}`;
				this.logger.error(errorMsg);
				report.errors.push(errorMsg);
			}
		}

		this.logger.log(
			`Cleanup completed: ${report.filesDeleted} files deleted, ${(report.spaceRecovered / 1024 / 1024).toFixed(2)} MB recovered`,
		);
		return report;
	}

	async cleanupOrphansImmediate(): Promise<CleanupReport> {
		this.logger.log('Starting immediate orphan cleanup...');
		return this.cleanupOrphanFiles(false);
	}

	async findMissingFiles(): Promise<MissingFile[]> {
		this.logger.log(
			'Starting missing file check (Batch mode - Parallel Storage Check)...',
		);

		const missingFiles: MissingFile[] = [];
		const dbBatchSize = 1000;
		const storageConcurrency = 50;

		let offset = 0;
		while (true) {
			const pages = await this.pageRepository.find({
				relations: ['chapter', 'chapter.book'],
				take: dbBatchSize,
				skip: offset,
			});

			if (pages.length === 0) break;

			for (let i = 0; i < pages.length; i += storageConcurrency) {
				const chunk = pages.slice(i, i + storageConcurrency);

				await Promise.all(
					chunk.map(async (page) => {
						if (await this.isMissing(page.path)) {
							missingFiles.push({
								entityType: 'page',
								entityId: page.id,
								expectedPath: page.path,
								chapterId: page.chapter?.id,
								bookId: page.chapter?.book?.id,
							});
						}
					}),
				);
			}

			offset += dbBatchSize;
			if (missingFiles.length >= 1000) {
				this.logger.warn(
					'Too many missing files found, truncating report at 1k items.',
				);
				break;
			}
		}

		if (missingFiles.length < 1000) {
			offset = 0;
			while (true) {
				const covers = await this.coverRepository.find({
					relations: ['book'],
					take: dbBatchSize,
					skip: offset,
				});

				if (covers.length === 0) break;

				for (let i = 0; i < covers.length; i += storageConcurrency) {
					const chunk = covers.slice(i, i + storageConcurrency);

					await Promise.all(
						chunk.map(async (cover) => {
							if (await this.isMissing(cover.url)) {
								missingFiles.push({
									entityType: 'cover',
									entityId: cover.id,
									expectedPath: cover.url,
									bookId: cover.book?.id,
								});
							}
						}),
					);
				}

				offset += dbBatchSize;
				if (missingFiles.length >= 1000) break;
			}
		}

		this.logger.log(`Found ${missingFiles.length} missing files`);
		return missingFiles;
	}

	/** An external URL is not missing: the storage never had its file. */
	private async isMissing(path: string): Promise<boolean> {
		if (/^https?:/.test(path)) return false;
		const file = locateStoredFile(path, StorageBucket.BOOKS);
		if (!file) return true;
		return !(await this.storagePort.exists(file.key, file.bucket));
	}

	async cleanupOldDeletedFiles(): Promise<CleanupReport> {
		this.logger.log(
			`Cleaning up files deleted more than ${this.retentionDays} days ago...`,
		);

		const report: CleanupReport = {
			totalFilesScanned: 0,
			orphanFilesFound: 0,
			filesDeleted: 0,
			spaceRecovered: 0,
			errors: [],
			dryRun: false,
		};

		await this.removeOldDeleted(
			this.pageRepository,
			'page',
			report,
			async (page) => [page.path],
		);
		await this.removeOldDeleted(
			this.coverRepository,
			'cover',
			report,
			(cover) => this.coverPaths([cover]),
		);
		await this.removeOldDeleted(
			this.chapterRepository,
			'chapter',
			report,
			(chapter) => this.chapterPaths([chapter]),
		);
		await this.removeOldDeleted(
			this.bookRepository,
			'book',
			report,
			(book) => this.bookPaths(book),
		);

		// filesDeleted already tracks the number of files deleted above.
		// orphanFilesFound is reserved for files found in storage without a DB reference
		// (see cleanupOrphanFiles). Do NOT assign filesDeleted to orphanFilesFound here.

		this.logger.log(
			`Cleanup completed: ${report.filesDeleted} files deleted, ${(report.spaceRecovered / 1024 / 1024).toFixed(2)} MB recovered`,
		);
		return report;
	}

	/**
	 * Covers with the same source get the same file, even in different books, so
	 * the file stays while another cover uses it. The older rows write the same
	 * path in other ways, so only the name is compared in the database.
	 */
	private async coverPaths(covers: Cover[]): Promise<string[]> {
		if (covers.length === 0) return [];
		const others = await this.coverRepository.find({
			select: { id: true, url: true },
			where: {
				url: Raw(
					(column) =>
						`SUBSTRING_INDEX(${column}, '/', -1) IN (:...names)`,
					{ names: covers.map(({ url }) => url.split('/').pop()) },
				),
				id: Not(In(covers.map(({ id }) => id))),
			},
			withDeleted: true,
			comment: 'force_master',
		});
		const inUse = new Set(others.map(({ url }) => this.fileIdOf(url)));
		return covers
			.filter(({ url }) => !inUse.has(this.fileIdOf(url)))
			.flatMap(({ url, variants }) => [
				url,
				...(variants ?? []).map(({ path }) => path),
			]);
	}

	private fileIdOf(path: string): string | null {
		const file = locateStoredFile(path, StorageBucket.BOOKS);
		return file && storedFileId(file);
	}

	/**
	 * The database deletes the pages of a chapter with it, in the trash or not, and
	 * the other versions of the chapter.
	 */
	private async chapterPaths(chapters: Chapter[]): Promise<string[]> {
		const chapterIds = chapters.map(({ id }) => id);
		const pages = await this.pageRepository.find({
			where: { chapter: { id: In(chapterIds) } },
			withDeleted: true,
		});
		const versions = await this.upgradePageRepository.find({
			where: { upgrade: { chapterId: In(chapterIds) } },
		});
		const documents = chapters.flatMap(
			({ documentPath }) => documentPath ?? [],
		);
		const images = new Set([...pages, ...versions].map(({ path }) => path));
		return [...documents, ...images];
	}

	/** The database deletes the covers and the chapters of a book with it. */
	private async bookPaths({ id }: Book): Promise<string[]> {
		const where = { book: { id } };
		const covers = await this.coverRepository.find({
			where,
			withDeleted: true,
		});
		const chapters = await this.chapterRepository.find({
			// Without the text of every chapter of the book.
			select: { id: true, documentPath: true },
			where,
			withDeleted: true,
		});
		return [
			...(await this.coverPaths(covers)),
			...(await this.chapterPaths(chapters)),
		];
	}

	/**
	 * Removes the rows that left the trash period, with their files. The cursor
	 * passes over a row that fails, which the next run tries again.
	 */
	private async removeOldDeleted<Row extends DeletableRow>(
		repository: Repository<Row>,
		entityType: string,
		report: CleanupReport,
		pathsOf: (row: Row) => Promise<string[]>,
	): Promise<void> {
		const cutoffDate = this.retentionCutoff();
		let lastId: Row['id'] | undefined;

		while (true) {
			const rows = await repository.find({
				where: {
					deletedAt: LessThan(cutoffDate),
					...(lastId === undefined ? {} : { id: MoreThan(lastId) }),
				} as FindOptionsWhere<Row>,
				order: { id: 'ASC' } as FindOptionsOrder<Row>,
				withDeleted: true,
				take: DELETED_BATCH_SIZE,
			});
			if (rows.length === 0) return;
			lastId = rows[rows.length - 1].id;

			for (let i = 0; i < rows.length; i += DELETE_CONCURRENCY) {
				await Promise.all(
					rows.slice(i, i + DELETE_CONCURRENCY).map(async (row) => {
						const { id } = row;
						try {
							await this.assertRemovable(repository, id);
							const paths = await pathsOf(row);
							report.totalFilesScanned += paths.length;
							for (const path of paths) {
								await this.deleteStoredFile(path, report);
							}
							await repository.remove(row);
						} catch (error: unknown) {
							const errorMsg = `Failed to delete ${entityType} ${id}: ${this.getErrorMessage(error)}`;
							this.logger.error(errorMsg);
							report.errors.push(errorMsg);
						}
					}),
				);
			}
		}
	}

	/**
	 * A foreign key can refuse the removal, as for a book that is a favorite. The
	 * row would then stay without its files, which do not come back.
	 */
	private async assertRemovable<Row extends DeletableRow>(
		{ manager, target }: Repository<Row>,
		id: Row['id'],
	): Promise<void> {
		const queryRunner = manager.connection.createQueryRunner();
		try {
			await queryRunner.startTransaction();
			await queryRunner.manager.delete(target, id);
		} finally {
			if (queryRunner.isTransactionActive) {
				await queryRunner.rollbackTransaction();
			}
			await queryRunner.release();
		}
	}

	private async deleteStoredFile(
		path: string,
		report: CleanupReport,
	): Promise<void> {
		const file = locateStoredFile(path, StorageBucket.BOOKS);
		if (!file) return;
		if (!(await this.storagePort.exists(file.key, file.bucket))) return;

		const stats = await this.storagePort.getStats(file.key, file.bucket);
		await this.storagePort.delete(file.key, file.bucket);
		report.filesDeleted++;
		report.spaceRecovered += stats.size;
	}

	async getStorageStatistics(): Promise<{
		totalFiles: number;
		totalSize: number;
		totalSizeMB: string;
		referencedPages: number;
		referencedCovers: number;
		deletedPages: number;
		deletedCovers: number;
		retentionDays: number;
	}> {
		this.logger.log(
			'Calculating storage statistics (S3 Streaming mode)...',
		);

		let totalSize = 0;
		let fileCount = 0;

		for (const bucket of MEDIA_BUCKETS) {
			for await (const file of this.storagePort.listAllFiles(bucket)) {
				totalSize += file.size;
				fileCount++;
			}
		}

		const pages = await this.pageRepository.count();
		const covers = await this.coverRepository.count();
		const deletedPages =
			(await this.pageRepository.count({ withDeleted: true })) - pages;
		const deletedCovers =
			(await this.coverRepository.count({ withDeleted: true })) - covers;

		return {
			totalFiles: fileCount,
			totalSize: totalSize,
			totalSizeMB: (totalSize / 1024 / 1024).toFixed(2),
			referencedPages: pages,
			referencedCovers: covers,
			deletedPages,
			deletedCovers,
			retentionDays: this.retentionDays,
		};
	}
}
