import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { toProcessedImagePath } from '@common/utils/image.utils';
import {
	StoredFile,
	locateStoredFile,
	storedFileId,
} from '@common/utils/stored-file.util';
import { StoredFileReferencesPort } from '@files/application/ports/stored-file-references.port';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

interface ReferenceColumn {
	table: string;
	column: string;
	/** Bucket of a path that has no bucket prefix. */
	bucket: StorageBucket;
	/** The rows that count, when not all of them do. */
	condition?: string;
}

const PATH_COLUMNS: ReferenceColumn[] = [
	{ table: 'pages', column: 'path', bucket: StorageBucket.BOOKS },
	{ table: 'covers', column: 'url', bucket: StorageBucket.BOOKS },
	{ table: 'chapters', column: 'documentPath', bucket: StorageBucket.BOOKS },
	{ table: 'collections', column: 'coverUrl', bucket: StorageBucket.BOOKS },
	{
		table: 'chapter_upgrade_pages',
		column: 'path',
		bucket: StorageBucket.BOOKS,
		// The closed ones are history: their files are the ones to delete.
		condition:
			"upgradeId IN (SELECT id FROM chapter_upgrades WHERE status <> 'closed')",
	},
	{ table: 'user_images', column: 'path', bucket: StorageBucket.USERS },
];

/** Columns that hold public URLs inside a longer value. */
const TEXT_COLUMNS = [
	{ table: 'covers', column: 'variants', id: 'id' },
	{ table: 'chapters', column: 'content', id: 'id' },
	{ table: 'chapter_comments', column: 'content', id: 'id' },
	{ table: 'collections', column: 'coverUrl', id: 'id' },
	{
		table: 'user_book_customizations',
		column: 'customCoverUrl',
		id: "CONCAT(userId, ':', bookId)",
	},
];

/** The `<shard>/<uuid>.<extension>` key that the API and the scraper create. */
const KEY_PATTERN = /[0-9a-z]{2}\/[0-9a-z][\w-]*\.[a-z0-9]+/gi;
const TEXT_BATCH_SIZE = 200;
/** Added by the file-processor to the parts and the smaller sizes of an image. */
const DERIVED_FILE_SUFFIX = /_(part|w)\d+$/;

@Injectable()
export class TypeOrmStoredFileReferencesAdapter
	implements StoredFileReferencesPort
{
	constructor(private readonly dataSource: DataSource) {}

	async findReferenced(files: StoredFile[]): Promise<Set<string>> {
		const referenced = new Set<string>();
		if (files.length === 0) return referenced;

		const wanted = files.map((file) => ({
			id: storedFileId(file),
			candidates: [...this.withProcessedFile(file), this.sourceOf(file)],
		}));
		const found = await this.findInPathColumns(
			wanted.flatMap(({ candidates }) => candidates),
		);
		for (const { id, candidates } of wanted) {
			if (candidates.some((file) => found.has(storedFileId(file)))) {
				referenced.add(id);
			}
		}
		return referenced;
	}

	async findKeysInTexts(): Promise<Set<string>> {
		const keys = new Set<string>();
		for (const source of TEXT_COLUMNS) {
			await this.collectKeys(source, keys);
		}
		return keys;
	}

	/**
	 * The row may already refer to the final file while its source waits in
	 * "processing", as with the images of a text.
	 */
	private withProcessedFile(file: StoredFile): StoredFile[] {
		if (file.bucket !== StorageBucket.PROCESSING) return [file];
		const key = toProcessedImagePath(file.key);
		return [
			file,
			{ bucket: StorageBucket.BOOKS, key },
			{ bucket: StorageBucket.USERS, key },
		];
	}

	/**
	 * The file in "processing" that became this one, without its extension, which
	 * the processing changes. A tall image becomes several files.
	 */
	private sourceOf({ key }: StoredFile): StoredFile {
		return {
			bucket: StorageBucket.PROCESSING,
			key: key
				.replace(/\.[a-z0-9]+$/i, '')
				.replace(DERIVED_FILE_SUFFIX, ''),
		};
	}

	private async findInPathColumns(files: StoredFile[]): Promise<Set<string>> {
		const found = new Set<string>();
		const names = [...new Set(files.map(({ key }) => this.nameOf(key)))];

		for (const { table, column, bucket, condition } of PATH_COLUMNS) {
			// The prefixes of the older rows vary, so only the name is compared here.
			const rows: { path: string }[] = await this.dataSource.query(
				`/* force_master */ SELECT \`${column}\` AS path FROM \`${table}\` WHERE SUBSTRING_INDEX(SUBSTRING_INDEX(\`${column}\`, '/', -1), '.', 1) IN (?)${condition ? ` AND ${condition}` : ''}`,
				[names],
			);
			for (const { path } of rows) {
				const file = locateStoredFile(path, bucket);
				if (!file) continue;
				found.add(storedFileId(file));
				if (file.bucket === StorageBucket.PROCESSING) {
					found.add(storedFileId(this.sourceOf(file)));
				}
			}
		}
		return found;
	}

	/** The name without the extension, which the processing changes. */
	private nameOf(key: string): string {
		return key.slice(key.lastIndexOf('/') + 1).split('.')[0];
	}

	private async collectKeys(
		{ table, column, id }: (typeof TEXT_COLUMNS)[number],
		keys: Set<string>,
	): Promise<void> {
		let lastId = '';
		while (true) {
			const rows: { id: string; text: string }[] =
				await this.dataSource.query(
					`/* force_master */ SELECT ${id} AS id, CAST(\`${column}\` AS CHAR) AS text FROM \`${table}\` WHERE \`${column}\` IS NOT NULL AND ${id} > ? ORDER BY ${id} LIMIT ${TEXT_BATCH_SIZE}`,
					[lastId],
				);
			for (const { text } of rows) {
				for (const [key] of text.matchAll(KEY_PATTERN)) {
					keys.add(key).add(toProcessedImagePath(key));
				}
			}
			if (rows.length < TEXT_BATCH_SIZE) return;
			lastId = rows[rows.length - 1].id;
		}
	}
}
