import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { ChapterSource } from '@books/infrastructure/database/entities/chapter-source.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { Repository } from 'typeorm';
import { TypeOrmChapterSourceRepositoryAdapter } from './typeorm-chapter-source-repository.adapter';

describe('TypeOrmChapterSourceRepositoryAdapter', () => {
	const leaving = 'https://a.test/1';
	const source = { url: 'https://b.test/1', specificSelector: '.b' };
	const query = {
		relation: jest.fn().mockReturnThis(),
		of: jest.fn().mockReturnThis(),
		loadMany: jest.fn(),
		delete: jest.fn().mockReturnThis(),
		from: jest.fn().mockReturnThis(),
		where: jest.fn().mockReturnThis(),
		insert: jest.fn().mockReturnThis(),
		into: jest.fn().mockReturnThis(),
		values: jest.fn().mockReturnThis(),
		orIgnore: jest.fn().mockReturnThis(),
		execute: jest.fn(),
	};
	const chapters = {
		findOne: jest.fn(),
		update: jest.fn(),
		createQueryBuilder: () => query,
	};
	const pages = { find: jest.fn() };
	const books = { findOne: jest.fn() };
	const sources = {
		upsert: jest.fn(),
		update: jest.fn(),
		find: jest.fn(),
		delete: jest.fn(),
	};
	const repositories = new Map<unknown, unknown>([
		[Chapter, chapters],
		[Page, pages],
		[Book, books],
		[ChapterSource, sources],
	]);
	const manager = {
		getRepository: (entity: unknown) => repositories.get(entity),
		createQueryBuilder: () => query,
		transaction: (work: (manager: unknown) => unknown) => work(manager),
	};
	const adapter = new TypeOrmChapterSourceRepositoryAdapter({
		...sources,
		manager,
	} as unknown as Repository<ChapterSource>);

	const switchSource = () =>
		adapter.switchTo({
			chapterId: 'c1',
			fromUrl: leaving,
			source,
			scanGroupIds: ['g2'],
		} as Parameters<typeof adapter.switchTo>[0]);

	beforeEach(() => {
		jest.clearAllMocks();
		query.loadMany.mockResolvedValue([
			{ id: 'g1', name: 'Group', url: null },
		]);
		chapters.findOne.mockResolvedValue({
			id: 'c1',
			originalUrl: leaving,
			specificSelector: '.a',
			scrapingStatus: ScrapingStatus.ERROR,
			retries: 0,
			book: { id: 'b1' },
		});
		pages.find.mockResolvedValue([]);
		books.findOne.mockResolvedValue({ originalUrl: [leaving] });
	});

	describe('switchTo', () => {
		// The row may exist since the failure, without what a return needs.
		it('keeps the selector and the credits of the source it leaves, and its failure', async () => {
			expect(await switchSource()).toBe(true);

			const [kept] = sources.upsert.mock.calls[0];
			expect(kept).toEqual({
				chapterId: 'c1',
				url: leaving,
				specificSelector: '.a',
				scanGroups: [{ name: 'Group', url: null }],
			});
			expect(chapters.update).toHaveBeenCalledWith('c1', {
				originalUrl: source.url,
				specificSelector: '.b',
			});
			expect(query.values).toHaveBeenCalledWith([
				{ chapterId: 'c1', scanGroupId: 'g2' },
			]);
		});

		// A DELETE by chapter, or of no row, locks a gap that another switch needs.
		it('removes only the credits that leave, by their whole key', async () => {
			await switchSource();

			expect(query.where).toHaveBeenCalledTimes(1);
			expect(query.where).toHaveBeenCalledWith(
				expect.stringContaining('scanGroupId IN'),
				{ chapterId: 'c1', removed: ['g1'] },
			);
		});

		it.each([
			['had no credits', [], 1],
			['keeps the same credits', [{ id: 'g2', name: 'Group' }], 0],
		])(
			'removes nothing when the chapter %s',
			async (_case, previous, inserts) => {
				query.loadMany.mockResolvedValue(previous);

				await switchSource();

				expect(query.delete).not.toHaveBeenCalled();
				expect(query.insert).toHaveBeenCalledTimes(inserts);
			},
		);

		// Two jobs would otherwise read the same source and both leave it.
		it('locks the chapter before it decides', async () => {
			await switchSource();

			expect(chapters.findOne).toHaveBeenCalledWith(
				expect.objectContaining({
					lock: { mode: 'pessimistic_write' },
				}),
			);
		});

		it.each([
			['another job already switched', { originalUrl: source.url }],
			[
				'the download finished meanwhile',
				{
					originalUrl: leaving,
					scrapingStatus: ScrapingStatus.READY,
				},
			],
		])('changes nothing when %s', async (_case, chapter) => {
			chapters.findOne.mockResolvedValue(chapter);

			expect(await switchSource()).toBe(false);
			expect(chapters.update).not.toHaveBeenCalled();
		});
	});

	// The next attempt uses another source because of this date.
	it('records when a source failed', async () => {
		await adapter.markFailed('c1', leaving);

		expect(sources.upsert).toHaveBeenCalledWith(
			{ chapterId: 'c1', url: leaving, failedAt: expect.any(Date) },
			['chapterId', 'url'],
		);
	});

	it('forgets the failures of a chapter that was downloaded, by their key', async () => {
		sources.find.mockResolvedValueOnce([{ id: 's1' }, { id: 's2' }]);
		await adapter.clearFailures('c1');
		expect(sources.update).toHaveBeenCalledWith(['s1', 's2'], {
			failedAt: null,
		});

		sources.update.mockClear();
		sources.find.mockResolvedValueOnce([]);
		await adapter.clearFailures('c1');
		expect(sources.update).not.toHaveBeenCalled();
	});

	// TypeORM refuses a delete without criteria, and most updates remove nothing.
	it('asks nothing of the database when there is nothing to remove', async () => {
		await adapter.remove([]);
		expect(sources.delete).not.toHaveBeenCalled();

		await adapter.remove(['s1']);
		expect(sources.delete).toHaveBeenCalledWith(['s1']);
	});

	// MySQL answers "10.00000", which would differ from the 10 of every list.
	it('answers the index of the list as a number', async () => {
		sources.find.mockResolvedValue([
			{ id: 's1', url: leaving, listedIndex: '10.50000' },
			{ id: 's2', url: source.url, listedIndex: null },
		]);

		expect(await adapter.findByBookId('b1')).toEqual([
			{ id: 's1', url: leaving, listedIndex: 10.5 },
			{ id: 's2', url: source.url, listedIndex: null },
		]);
	});

	describe('findFirstDownload', () => {
		it('answers the websites of the book for a chapter never tried', async () => {
			expect(await adapter.findFirstDownload('c1')).toEqual({
				id: 'c1',
				originalUrl: leaving,
				bookUrls: [leaving],
			});
		});

		it('reads from the master, which already has a chapter just created', async () => {
			await adapter.findFirstDownload('c1');

			for (const read of [chapters.findOne, pages.find, books.findOne]) {
				expect(read).toHaveBeenCalledWith(
					expect.objectContaining({ comment: 'force_master' }),
				);
				expect(read.mock.calls[0][0]).not.toHaveProperty('relations');
			}
			expect(pages.find.mock.calls[0][0]).not.toHaveProperty('take');
		});

		it('answers null for a chapter that was tried or has pages', async () => {
			pages.find.mockResolvedValue([{ id: 1 }]);
			expect(await adapter.findFirstDownload('c1')).toBeNull();

			chapters.findOne.mockResolvedValue({
				retries: 1,
				book: { id: 'b1' },
			});
			pages.find.mockResolvedValue([]);
			expect(await adapter.findFirstDownload('c1')).toBeNull();
		});
	});
});
