import { ReadingProgress } from '@users/infrastructure/database/entities/reading-progress.entity';
import { SaveReadingProgressDto } from '@users/infrastructure/http/dto/reading-progress.dto';

export interface WriteOutcome {
	status: 'accepted' | 'conflict';
	row: ReadingProgress;
	written: boolean;
}

export interface IReadingProgressWriter {
	/** Stores the pushed row if it is based on the stamp the stored row has. */
	accept(
		userId: string,
		pushed: SaveReadingProgressDto,
	): Promise<WriteOutcome>;

	/**
	 * Soft-deletes the live rows that match, all with one stamp, and returns
	 * them.
	 */
	softDelete(
		where: Pick<ReadingProgress, 'userId'> &
			Partial<Pick<ReadingProgress, 'chapterId' | 'bookId'>>,
	): Promise<ReadingProgress[]>;
}

export const I_READING_PROGRESS_WRITER = 'IReadingProgressWriter';
