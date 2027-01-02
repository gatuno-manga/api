import { Cover } from '@books/domain/entities/cover';
import { ImageVariant } from 'src/common/domain/value-objects/image-variant.vo';

export interface ICoverRepository {
	findById(id: string, relations?: string[]): Promise<Cover | null>;
	save(cover: Cover): Promise<Cover>;
	saveAll(covers: Cover[]): Promise<Cover[]>;
	delete(id: string): Promise<void>;
	softDelete(id: string): Promise<void>;
	softRemove(cover: Cover): Promise<void>;
	find(criteria: Partial<Cover>): Promise<Cover[]>;
	findByBookId(bookId: string, comment?: string): Promise<Cover[]>;
	findByBookIds(bookIds: string[]): Promise<Cover[]>;
	create(data: Partial<Cover>): Cover;
	update(criteria: Partial<Cover>, data: Partial<Cover>): Promise<void>;
	updateBatch(
		updates: {
			oldPath: string;
			newPath: string;
			metadata?: unknown;
			originalUrl?: string;
			variants?: ImageVariant[];
		}[],
	): Promise<void>;
	/**
	 * Shows only the cover that `choose` picks from the current ones, unless it
	 * answers `null`. Serialized per book. Answers the id of the new cover.
	 */
	reselect(
		bookId: string,
		choose: (covers: Cover[]) => Cover | null,
	): Promise<string | null>;
	/**
	 * Shows only this cover, as the choice of a person. Answers whether the book
	 * has it.
	 */
	select(bookId: string, coverId: string): Promise<boolean>;
	findStuckCovers(hours: number): Promise<Cover[]>;
}

export const I_COVER_REPOSITORY = 'ICoverRepository';
