import { SyncResolver } from './sync.resolver';

describe('SyncResolver', () => {
	const user = { userId: 'user-1' } as never;
	const stamp = new Date('2026-01-01T10:00:00.500Z');
	const row = {
		id: 'row-1',
		bookId: 'book-1',
		chapterId: 'chapter-1',
		pageIndex: 2,
		totalPages: 10,
		completed: false,
		updatedAt: stamp,
		deleted: false,
	};
	const useCase = {
		execute: jest.fn().mockResolvedValue({
			readingProgress: {
				synced: [row],
				results: [{ index: 0, status: 'accepted', progress: row }],
				cursor: stamp,
			},
			savedPages: [],
			comments: [],
			syncedAt: stamp,
		}),
	};
	const resolver = new SyncResolver(useCase as never);

	it('passes the base on, drops the client updatedAt and returns results and cursor', async () => {
		const response = await resolver.sync(user, {
			readingProgress: [
				{
					bookId: 'book-1',
					chapterId: 'chapter-1',
					pageIndex: 2,
					updatedAt: new Date('2000-01-01'),
					baseUpdatedAt: stamp,
				},
			],
		});

		const [sent] = useCase.execute.mock.calls[0][1].readingProgress;
		expect(sent.baseUpdatedAt).toEqual(stamp);
		expect(sent).not.toHaveProperty('updatedAt');
		expect(response.readingProgressCursor).toEqual(stamp);
		expect(response.readingProgressResults).toEqual([
			{
				index: 0,
				status: 'accepted',
				progress: expect.objectContaining({ totalPages: 10 }),
			},
		]);
		expect(response.readingProgress).toHaveLength(1);
	});

	it('passes a null row on, so that only that row is rejected', async () => {
		await resolver.sync(user, { readingProgress: [null as never] });

		const call = useCase.execute.mock.calls.at(-1);
		expect(call[1].readingProgress).toEqual([null]);
	});
});
