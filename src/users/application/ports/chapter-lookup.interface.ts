export interface IChapterLookup {
	/**
	 * Book of each existing chapter, keyed by chapter id. Both ids come back
	 * in lower case; a chapter that does not exist has no entry.
	 */
	findBookIds(chapterIds: string[]): Promise<Map<string, string>>;
}

export const I_CHAPTER_LOOKUP = 'IChapterLookup';
