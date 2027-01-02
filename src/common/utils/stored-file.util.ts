import { StorageBucket } from '@common/enum/storage-bucket.enum';

export interface StoredFile {
	bucket: StorageBucket;
	key: string;
}

const PROCESSING_PREFIX = `${StorageBucket.PROCESSING}/`;

/**
 * Finds the bucket and the key of a path saved in the database. A path that
 * starts with "processing/" is still in the staging bucket, whatever `bucket`
 * says. Answers `null` for what the storage does not hold, as an external URL.
 */
export function locateStoredFile(
	path: string | null | undefined,
	bucket: StorageBucket,
): StoredFile | null {
	if (!path || /^(null|undefined|http)/.test(path)) return null;

	const cleanPath = path.replace(/^\/?(api\/)?data\//, '').replace(/^\//, '');

	if (cleanPath.startsWith(PROCESSING_PREFIX)) {
		return {
			bucket: StorageBucket.PROCESSING,
			key: cleanPath.slice(PROCESSING_PREFIX.length),
		};
	}

	const key = cleanPath.startsWith(`${bucket}/`)
		? cleanPath.slice(bucket.length + 1)
		: cleanPath;
	// "capas/" is a legacy prefix that the objects do not have.
	return { bucket, key: key.replace(/^capas\//, '') };
}

export function storedFileId({ bucket, key }: StoredFile): string {
	return `${bucket}/${key}`;
}
