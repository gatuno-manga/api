export interface BookLastChapter {
	id: string;
	title: string | null;
	index: number;
	languageCode: string;
}

/** How far one reader is in one book. */
export interface BookReadingProgress {
	/**
	 * Chapters the reader marked read; the same chapter in several languages
	 * counts once. It can exceed the book's `totalChapters`, which is the count
	 * of the language with most chapters, when languages have different ones.
	 */
	chaptersRead: number;
	/** Chapter whose progress the reader saved last; null when there is none. */
	lastChapter: BookLastChapter | null;
}
