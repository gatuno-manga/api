import { StoredFile } from '@common/utils/stored-file.util';

/** Knows every place of the database that refers to a file of the storage. */
export interface StoredFileReferencesPort {
	/**
	 * Answers the ids (see `storedFileId`) of the files that a row refers to. Rows
	 * in the trash count, because they can still be restored.
	 */
	findReferenced(files: StoredFile[]): Promise<Set<string>>;
	/** Answers the keys written inside texts and JSON, whatever their bucket. */
	findKeysInTexts(): Promise<Set<string>>;
}

export const STORED_FILE_REFERENCES_PORT = 'STORED_FILE_REFERENCES_PORT';
