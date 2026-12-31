import { BookReadingProgress } from '@books/domain/types/book-reading-progress.types';

export interface IBookReadingProgressRepository {
	/** Progress of the user in every one of `bookIds`, started or not. */
	findByBookIds(
		userId: string,
		bookIds: string[],
	): Promise<Map<string, BookReadingProgress>>;
}

export const I_BOOK_READING_PROGRESS_REPOSITORY =
	'IBookReadingProgressRepository';
