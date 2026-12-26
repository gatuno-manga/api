import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ReadingProgress } from '@users/infrastructure/database/entities/reading-progress.entity';
import { SaveReadingProgressDto } from '@users/infrastructure/http/dto/reading-progress.dto';
import { And, In, LessThan, MoreThanOrEqual, Repository } from 'typeorm';

/** ProxySQL sends a plain SELECT to a replica; this comment keeps it on the primary. */
export const PRIMARY_READ = 'force_master';

const INSERT_STAMP = 'CURRENT_TIMESTAMP(3)';
/** Database time, and always at least one millisecond after the previous stamp. */
const NEXT_STAMP =
	'GREATEST(CURRENT_TIMESTAMP(3), updatedAt + INTERVAL 1000 MICROSECOND)';

/** One value for every row of a statement, above all their previous stamps. */
const SHARED_STAMP = 'GREATEST(CURRENT_TIMESTAMP(3), :floor)';

export interface WriteOutcome {
	status: 'accepted' | 'conflict';
	row: ReadingProgress;
	written: boolean;
}

type RowContent = Pick<
	ReadingProgress,
	'bookId' | 'pageIndex' | 'totalPages' | 'completed'
>;

@Injectable()
export class ReadingProgressWriter {
	constructor(
		@InjectRepository(ReadingProgress)
		private readonly repository: Repository<ReadingProgress>,
	) {}

	/** Stores the pushed row if it is based on the stamp the stored row has. */
	async accept(
		userId: string,
		pushed: SaveReadingProgressDto,
	): Promise<WriteOutcome> {
		const stored = await this.readStored(userId, pushed.chapterId);
		if (!stored) {
			return this.insert(userId, pushed);
		}

		const base = toMilliseconds(pushed.baseUpdatedAt);
		if (base !== stored.updatedAt.getTime()) {
			return { status: 'conflict', row: stored, written: false };
		}

		const content: RowContent = {
			bookId: pushed.bookId,
			pageIndex: pushed.pageIndex,
			totalPages: pushed.totalPages ?? stored.totalPages,
			completed: pushed.completed ?? stored.completed,
		};
		if (isUnchanged(stored, content)) {
			return { status: 'accepted', row: stored, written: false };
		}

		return this.replace(stored, base, content);
	}

	/**
	 * Soft-deletes the live rows that match, all with one stamp, and returns
	 * them.
	 */
	softDelete(
		where: Pick<ReadingProgress, 'userId'> &
			Partial<Pick<ReadingProgress, 'chapterId' | 'bookId'>>,
	): Promise<ReadingProgress[]> {
		return this.repository.manager.transaction(async (manager) => {
			const rows = await manager.find(ReadingProgress, {
				where,
				lock: { mode: 'pessimistic_write' },
			});
			if (rows.length === 0) {
				return [];
			}

			const ids = rows.map((row) => row.id);
			const newest = Math.max(
				...rows.map((row) => row.updatedAt.getTime()),
			);
			await manager
				.createQueryBuilder()
				.update(ReadingProgress)
				.set({
					deletedAt: () => SHARED_STAMP,
					updatedAt: () => SHARED_STAMP,
				})
				.where({ id: In(ids) })
				.setParameter('floor', new Date(newest + 1))
				.execute();

			return manager.find(ReadingProgress, {
				where: { id: In(ids) },
				withDeleted: true,
			});
		});
	}

	private readStored(
		userId: string,
		chapterId: string,
	): Promise<ReadingProgress | null> {
		return this.repository.findOne({
			where: { userId, chapterId },
			withDeleted: true,
			comment: PRIMARY_READ,
		});
	}

	private async insert(
		userId: string,
		pushed: SaveReadingProgressDto,
	): Promise<WriteOutcome> {
		const { chapterId } = pushed;
		try {
			const row = await this.repository.manager.transaction(
				async (manager) => {
					await manager.insert(ReadingProgress, {
						userId,
						chapterId,
						bookId: pushed.bookId,
						pageIndex: pushed.pageIndex,
						totalPages: pushed.totalPages ?? 0,
						completed: pushed.completed ?? false,
						updatedAt: () => INSERT_STAMP,
					});
					return manager.findOneOrFail(ReadingProgress, {
						where: { userId, chapterId },
					});
				},
			);
			return { status: 'accepted', row, written: true };
		} catch (error) {
			if (!isDuplicateKey(error)) {
				throw error;
			}
			// Another push created the row first.
			return this.conflictWith(userId, chapterId);
		}
	}

	/** The UPDATE decides and writes in one statement: a row that moved on matches nothing. */
	private async replace(
		stored: ReadingProgress,
		base: number,
		content: RowContent,
	): Promise<WriteOutcome> {
		const row = await this.repository.manager.transaction(
			async (manager) => {
				const result = await manager.update(
					ReadingProgress,
					{
						id: stored.id,
						updatedAt: And(
							MoreThanOrEqual(new Date(base)),
							LessThan(new Date(base + 1)),
						),
					},
					{
						...content,
						deletedAt: null,
						updatedAt: () => NEXT_STAMP,
					},
				);
				if (!result.affected) {
					return null;
				}
				// The row stays locked until commit, so this is what was written.
				return manager.findOneOrFail(ReadingProgress, {
					where: { id: stored.id },
				});
			},
		);

		if (!row) {
			return this.conflictWith(stored.userId, stored.chapterId);
		}
		return { status: 'accepted', row, written: true };
	}

	private async conflictWith(
		userId: string,
		chapterId: string,
	): Promise<WriteOutcome> {
		const row = await this.readStored(userId, chapterId);
		if (!row) {
			throw new Error('Reading progress row disappeared during a write');
		}
		return { status: 'conflict', row, written: false };
	}
}

function toMilliseconds(stamp: Date | string | undefined): number {
	return stamp ? new Date(stamp).getTime() : Number.NaN;
}

/** A deleted row is never equal: accepting a row onto it restores it. */
function isUnchanged(stored: ReadingProgress, content: RowContent): boolean {
	return (
		!stored.deletedAt &&
		stored.bookId.toLowerCase() === content.bookId.toLowerCase() &&
		stored.pageIndex === content.pageIndex &&
		stored.totalPages === content.totalPages &&
		stored.completed === content.completed
	);
}

function isDuplicateKey(error: unknown): boolean {
	const code = (error as { driverError?: { code?: string } } | null)
		?.driverError?.code;
	return code === 'ER_DUP_ENTRY';
}
