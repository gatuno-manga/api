import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserResourcesMapper } from '@users/application/mappers/user-resources.mapper';
import { I_CHAPTER_LOOKUP } from '@users/application/ports/chapter-lookup.interface';
import { I_READING_PROGRESS_WRITER } from '@users/application/ports/reading-progress-writer.interface';
import {
	ReadingProgressChapterNotFoundError,
	ReadingProgressConflictError,
} from '@users/domain/errors/reading-progress.errors';
import { ReadingProgress } from '@users/infrastructure/database/entities/reading-progress.entity';
import { ReadingProgressWriter } from '@users/infrastructure/database/repositories/typeorm-reading-progress.writer';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { ReadingProgressService } from './reading-progress.service';

const userId = 'user-1';
const bookId = '00000000-0000-4000-8000-0000000000b1';
const chapterId = '00000000-0000-4000-8000-0000000000c1';
const otherChapterId = '00000000-0000-4000-8000-0000000000c2';
const unknownChapterId = '00000000-0000-4000-8000-0000000000c9';
const stamp = new Date('2026-01-01T10:00:00.500Z');
const nextStamp = new Date('2026-01-01T10:00:00.900Z');

const storedRow = (changes: Partial<ReadingProgress> = {}) =>
	({
		id: 'row-1',
		userId,
		chapterId,
		bookId,
		pageIndex: 8,
		totalPages: 10,
		completed: true,
		updatedAt: stamp,
		deletedAt: null,
		...changes,
	}) as ReadingProgress;

const pushed = (changes: Record<string, unknown> = {}) => ({
	chapterId,
	bookId,
	pageIndex: 2,
	baseUpdatedAt: stamp,
	...changes,
});

describe('ReadingProgressService', () => {
	let service: ReadingProgressService;

	const manager = {
		insert: jest.fn(),
		update: jest.fn(),
		find: jest.fn(),
		findOne: jest.fn(),
		findOneOrFail: jest.fn(),
		createQueryBuilder: jest.fn(),
	};
	const repository = {
		findOne: jest.fn(),
		find: jest.fn(),
		manager: {
			transaction: jest.fn((work) => work(manager)),
		},
	};
	const eventEmitter = { emit: jest.fn() };
	const chapterLookup = { findBookIds: jest.fn() };

	/** What the UPDATE wrote, as the SQL will read it. */
	const writtenValues = () => manager.update.mock.calls[0][2];

	beforeEach(async () => {
		jest.clearAllMocks();
		repository.findOne.mockResolvedValue(storedRow());
		repository.find.mockResolvedValue([]);
		manager.update.mockResolvedValue({ affected: 1 });
		manager.findOneOrFail.mockResolvedValue(
			storedRow({ pageIndex: 2, updatedAt: nextStamp }),
		);
		chapterLookup.findBookIds.mockResolvedValue(
			new Map([
				[chapterId, bookId],
				[otherChapterId, bookId],
			]),
		);

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				ReadingProgressService,
				{
					provide: I_READING_PROGRESS_WRITER,
					useClass: ReadingProgressWriter,
				},
				UserResourcesMapper,
				{ provide: MediaUrlService, useValue: {} },
				{
					provide: getRepositoryToken(ReadingProgress),
					useValue: repository,
				},
				{ provide: EventEmitter2, useValue: eventEmitter },
				{ provide: I_CHAPTER_LOOKUP, useValue: chapterLookup },
			],
		}).compile();

		service = module.get(ReadingProgressService);
	});

	describe('accept rule', () => {
		it('creates the row when the server has none', async () => {
			repository.findOne.mockResolvedValue(null);

			const [result] = await service.pushProgress(userId, [
				pushed({ baseUpdatedAt: undefined }),
			]);

			expect(result.status).toBe('accepted');
			expect(manager.insert).toHaveBeenCalledWith(
				ReadingProgress,
				expect.objectContaining({ totalPages: 0, completed: false }),
			);
		});

		it('accepts a row based on the server stamp and returns the new stamp', async () => {
			const [result] = await service.pushProgress(userId, [pushed()]);

			expect(result.status).toBe('accepted');
			expect(result.progress?.updatedAt).toEqual(nextStamp);
		});

		it('writes only where the stamp still equals the base, to the millisecond', async () => {
			await service.pushProgress(userId, [pushed()]);

			const [, criteria] = manager.update.mock.calls[0];
			const [from, to] = criteria.updatedAt.value;
			expect(from.value).toEqual(stamp);
			expect(to.value).toEqual(new Date(stamp.getTime() + 1));
		});

		it('sets the stamp from the database clock, above the previous one', async () => {
			await service.pushProgress(userId, [pushed()]);

			expect(writtenValues().updatedAt()).toBe(
				'GREATEST(CURRENT_TIMESTAMP(3), updatedAt + INTERVAL 1000 MICROSECOND)',
			);
		});

		it.each([
			[
				'a stamp older than the server row',
				new Date(stamp.getTime() - 1),
			],
			['no base', undefined],
		])('answers conflict for %s and writes nothing', async (_, base) => {
			const [result] = await service.pushProgress(userId, [
				pushed({ baseUpdatedAt: base }),
			]);

			expect(result.status).toBe('conflict');
			expect(result.progress).toMatchObject({ pageIndex: 8 });
			expect(manager.update).not.toHaveBeenCalled();
			expect(manager.insert).not.toHaveBeenCalled();
		});

		it('treats a deleted row as existing', async () => {
			repository.findOne.mockResolvedValue(
				storedRow({ deletedAt: stamp }),
			);

			const [result] = await service.pushProgress(userId, [
				pushed({ baseUpdatedAt: undefined }),
			]);

			expect(result.status).toBe('conflict');
			expect(result.progress?.deleted).toBe(true);
		});

		it('replaces the row whole, also to a lower page and not completed', async () => {
			await service.pushProgress(userId, [pushed({ completed: false })]);

			expect(writtenValues()).toMatchObject({
				pageIndex: 2,
				completed: false,
			});
		});

		it('keeps the stored value of a left-out optional field', async () => {
			await service.pushProgress(userId, [pushed()]);

			expect(writtenValues()).toMatchObject({
				totalPages: 10,
				completed: true,
			});
		});

		it('writes nothing and emits no event for a row equal to the stored one', async () => {
			const [result] = await service.pushProgress(userId, [
				pushed({ pageIndex: 8 }),
			]);

			expect(result).toMatchObject({
				status: 'accepted',
				progress: { updatedAt: stamp },
			});
			expect(manager.update).not.toHaveBeenCalled();
			expect(eventEmitter.emit).not.toHaveBeenCalled();
		});

		it('gives the loser of two writes with the same base a conflict', async () => {
			manager.update.mockResolvedValue({ affected: 0 });

			const [result] = await service.pushProgress(userId, [pushed()]);

			expect(result.status).toBe('conflict');
			expect(eventEmitter.emit).not.toHaveBeenCalled();
		});

		it('gives the loser of two creations a conflict', async () => {
			repository.findOne
				.mockResolvedValueOnce(null)
				.mockResolvedValue(storedRow());
			manager.insert.mockRejectedValueOnce({
				driverError: { code: 'ER_DUP_ENTRY' },
			});

			const [result] = await service.pushProgress(userId, [pushed()]);

			expect(result.status).toBe('conflict');
		});

		it('restores a deleted row accepted with its stamp as base', async () => {
			repository.findOne.mockResolvedValue(
				storedRow({ deletedAt: stamp }),
			);

			await service.pushProgress(userId, [pushed({ pageIndex: 8 })]);

			expect(writtenValues().deletedAt).toBeNull();
		});

		it.each([
			['past', new Date('2000-01-01')],
			['future', new Date('2100-01-01')],
		])('ignores a client updatedAt in the %s', async (_, updatedAt) => {
			await service.saveProgress(userId, {
				...pushed(),
				updatedAt,
			} as never);

			expect(writtenValues().updatedAt()).toContain('CURRENT_TIMESTAMP');
			expect(writtenValues()).not.toHaveProperty('createdAt');
		});
	});

	describe('row results', () => {
		it('answers one result per row, in order, rejecting bad rows alone', async () => {
			const results = await service.pushProgress(userId, [
				pushed({ pageIndex: -1 }),
				pushed({ chapterId: unknownChapterId }),
				pushed({ chapterId: otherChapterId, extra: true }),
				null,
				pushed(),
			]);

			expect(
				results.map(({ index, status, reason }) => ({
					index,
					status,
					reason,
				})),
			).toEqual([
				{ index: 0, status: 'rejected', reason: 'invalid' },
				{ index: 1, status: 'rejected', reason: 'chapter_not_found' },
				{ index: 2, status: 'rejected', reason: 'invalid' },
				{ index: 3, status: 'rejected', reason: 'invalid' },
				{ index: 4, status: 'accepted', reason: undefined },
			]);
			expect(chapterLookup.findBookIds).toHaveBeenCalledTimes(1);
		});

		it.each(['pageIndex', 'totalPages'])(
			'rejects alone a row whose %s does not fit the column',
			async (field) => {
				const results = await service.pushProgress(userId, [
					pushed({ [field]: 2_147_483_648 }),
					pushed({ [field]: 2_147_483_647 }),
				]);

				expect(results.map(({ status }) => status)).toEqual([
					'rejected',
					'accepted',
				]);
			},
		);

		it('rejects a chapter of another book', async () => {
			const [result] = await service.pushProgress(userId, [
				pushed({ bookId: '00000000-0000-4000-8000-0000000000b9' }),
			]);

			expect(result.reason).toBe('chapter_not_found');
		});
	});

	describe('single save', () => {
		it('throws the server row on conflict', async () => {
			const save = service.saveProgress(
				userId,
				pushed({ baseUpdatedAt: undefined }),
			);

			await expect(save).rejects.toMatchObject({
				constructor: ReadingProgressConflictError,
				serverRow: { pageIndex: 8, updatedAt: stamp },
			});
		});

		it('refuses an unknown chapter', async () => {
			const save = service.saveProgress(
				userId,
				pushed({ chapterId: unknownChapterId }),
			);

			await expect(save).rejects.toThrow(
				ReadingProgressChapterNotFoundError,
			);
		});
	});

	describe('pull', () => {
		const lastSyncAt = new Date('2025-12-01T00:00:00.000Z');

		it('filters the server stamp inclusively and includes deleted rows', async () => {
			await service.syncProgress(userId, { progress: [], lastSyncAt });

			const [options] = repository.find.mock.calls[0];
			expect(options.where.updatedAt.type).toBe('moreThanOrEqual');
			expect(options.where.updatedAt.value).toEqual(lastSyncAt);
			expect(options.withDeleted).toBe(true);
		});

		it('hands out the highest stamp of the returned rows as cursor', async () => {
			repository.find.mockResolvedValue([
				storedRow({ updatedAt: stamp }),
				storedRow({ updatedAt: nextStamp }),
			]);

			const result = await service.syncProgress(userId, {
				progress: [],
				lastSyncAt,
			});

			expect(result.cursor).toEqual(nextStamp);
		});

		it.each([
			['the received lastSyncAt', lastSyncAt, lastSyncAt],
			['null without one', undefined, null],
		])('hands out %s when no row is returned', async (_, since, cursor) => {
			const result = await service.syncProgress(userId, {
				progress: [],
				lastSyncAt: since,
			});

			expect(result.cursor).toEqual(cursor);
		});

		it('reads lastSyncAt from the clock before the queries', async () => {
			jest.useFakeTimers({ now: stamp });
			repository.find.mockImplementation(async () => {
				jest.setSystemTime(nextStamp);
				return [];
			});

			const result = await service.syncProgress(userId, {
				progress: [],
			});
			jest.useRealTimers();

			expect(result.lastSyncAt).toEqual(stamp);
		});

		// The cursor may move past the server row of a rejected one, so this
		// answer is the only one that can still bring it.
		it('leaves out only the chapters whose row was answered', async () => {
			await service.syncProgress(userId, {
				progress: [
					pushed(),
					pushed({ chapterId: otherChapterId, pageIndex: -1 }),
				],
				lastSyncAt,
			});

			const [options] = repository.find.mock.calls[0];
			expect(options.where.chapterId.value).toEqual([chapterId]);
			// The primary: a replica may not have what the cursor covers.
			expect(options.comment).toBe('force_master');
		});

		it('lists accepted rows as synced and conflicts with both sides', async () => {
			const stale = pushed({
				chapterId: otherChapterId,
				baseUpdatedAt: undefined,
			});

			const result = await service.syncProgress(userId, {
				progress: [pushed(), stale],
			});

			expect(result.synced).toHaveLength(1);
			expect(result.conflicts).toEqual([
				{ local: stale, remote: result.results[1].progress },
			]);
		});
	});

	describe('delete', () => {
		const execute = jest.fn();
		const query = {
			update: jest.fn().mockReturnThis(),
			set: jest.fn().mockReturnThis(),
			where: jest.fn().mockReturnThis(),
			setParameter: jest.fn().mockReturnThis(),
			execute,
		};

		beforeEach(() => {
			manager.createQueryBuilder.mockReturnValue(query);
		});

		it('stamps all rows of a book alike, above every previous stamp', async () => {
			manager.find
				.mockResolvedValueOnce([
					storedRow(),
					storedRow({ id: 'row-2', updatedAt: nextStamp }),
				])
				.mockResolvedValue([storedRow({ deletedAt: nextStamp })]);

			await service.deleteBookProgress(userId, bookId);

			const values = query.set.mock.calls[0][0];
			expect(values.updatedAt()).toBe(values.deletedAt());
			expect(query.setParameter).toHaveBeenCalledWith(
				'floor',
				new Date(nextStamp.getTime() + 1),
			);
		});

		it('emits the delete with the stamp of the deleted rows', async () => {
			manager.find
				.mockResolvedValueOnce([storedRow()])
				.mockResolvedValue([
					storedRow({ updatedAt: nextStamp, deletedAt: nextStamp }),
				]);

			const rows = await service.deleteProgress(userId, chapterId);

			expect(rows).toEqual([
				expect.objectContaining({
					updatedAt: nextStamp,
					deleted: true,
				}),
			]);
			expect(eventEmitter.emit).toHaveBeenCalledWith(
				'reading.progress.deleted',
				{ userId, chapterId, updatedAt: nextStamp },
			);
		});

		it('emits nothing when no live row matches', async () => {
			manager.find.mockResolvedValue([]);

			await service.deleteProgress(userId, chapterId);

			expect(eventEmitter.emit).not.toHaveBeenCalled();
		});
	});
});
