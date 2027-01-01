import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TypeOrmPageRepositoryAdapter } from './typeorm-page-repository.adapter';

describe('TypeOrmPageRepositoryAdapter', () => {
	const shift = {
		update: jest.fn().mockReturnThis(),
		set: jest.fn().mockReturnThis(),
		where: jest.fn().mockReturnThis(),
		andWhere: jest.fn().mockReturnThis(),
		orderBy: jest.fn().mockReturnThis(),
		execute: jest.fn(),
	};
	const chapterRepository = { findOne: jest.fn(), update: jest.fn() };
	const pageRepository = {
		find: jest.fn(),
		findOne: jest.fn(),
		exists: jest.fn(),
		update: jest.fn(),
		insert: jest.fn(),
		save: jest.fn(),
		delete: jest.fn(),
		create: jest.fn((page) => page),
		createQueryBuilder: jest.fn(() => shift),
		manager: {
			transaction: jest.fn((work) =>
				work({
					getRepository: (entity: unknown) =>
						entity === Chapter ? chapterRepository : pageRepository,
				}),
			),
		},
	};
	let adapter: TypeOrmPageRepositoryAdapter;

	const storedPage = (id: number, index: number, path: string) => ({
		id,
		index,
		path,
		metadata: { width: 1, height: 1 },
		chapter: { id: 'chapter-1' },
	});
	const parts = (name: string, count: number) =>
		Array.from({ length: count }, (_, position) => ({
			path: `ab/${name}_part${position + 1}.webp`,
			metadata: { width: 800, height: 1000 + position },
		}));
	const tallUpdate = (name: string, count: number) => ({
		oldPath: `processing/${name}.jpg`,
		newPath: `ab/${name}_part1.webp`,
		parts: parts(name, count),
	});

	beforeEach(async () => {
		jest.clearAllMocks();
		pageRepository.exists.mockResolvedValue(false);
		const module = await Test.createTestingModule({
			providers: [
				TypeOrmPageRepositoryAdapter,
				{ provide: getRepositoryToken(Page), useValue: pageRepository },
			],
		}).compile();
		adapter = module.get(TypeOrmPageRepositoryAdapter);
	});

	// The chapter would otherwise lose a measure that nothing can give back.
	it('keeps the size and the format of the source when our own file is processed again', async () => {
		pageRepository.find.mockResolvedValue([
			{
				...storedPage(1, 1, 'ab/1.webp'),
				metadata: { formatOrigin: 'jpeg', sourceSizeBytes: 900 },
			},
		]);

		await adapter.updateBatch([
			{
				oldPath: 'ab/1.webp',
				newPath: 'ab/1.webp',
				metadata: { formatOrigin: 'webp', sizeBytes: 10 },
			},
		]);

		expect(pageRepository.update).toHaveBeenCalledWith(1, {
			path: 'ab/1.webp',
			metadata: {
				formatOrigin: 'jpeg',
				sizeBytes: 10,
				sourceSizeBytes: 900,
			},
		});
	});

	it('takes the size and the format of a source that was downloaded again', async () => {
		pageRepository.find.mockResolvedValue([
			{
				...storedPage(1, 1, 'ab/1.webp'),
				metadata: { formatOrigin: 'jpeg', sourceSizeBytes: 900 },
			},
		]);
		const metadata = { formatOrigin: 'png', sourceSizeBytes: 700 };

		await adapter.updateBatch([
			{ oldPath: 'ab/1.webp', newPath: 'ab/1.webp', metadata },
		]);

		expect(pageRepository.update).toHaveBeenCalledWith(1, {
			path: 'ab/1.webp',
			metadata,
		});
	});

	describe('updateBatch with the parts of a tall image', () => {
		it('puts the parts in order at the position of the page and moves the later pages', async () => {
			const page = storedPage(7, 2, 'processing/b.jpg');
			pageRepository.find.mockResolvedValue([page]);
			pageRepository.findOne.mockResolvedValue(page);

			await adapter.updateBatch([tallUpdate('b', 3)]);

			const [first, second, third] = parts('b', 3);
			expect(shift.set.mock.calls[0][0].index()).toBe('`index` + 2');
			expect(shift.where).toHaveBeenCalledWith(expect.any(String), {
				chapterId: 'chapter-1',
			});
			expect(shift.andWhere).toHaveBeenCalledWith('`index` > :index', {
				index: 2,
			});
			expect(shift.orderBy).toHaveBeenCalledWith('`index`', 'DESC');
			expect(pageRepository.update).toHaveBeenCalledWith(7, first);
			expect(pageRepository.insert).toHaveBeenCalledWith([
				{ ...second, index: 3, chapter: { id: 'chapter-1' } },
				{ ...third, index: 4, chapter: { id: 'chapter-1' } },
			]);
		});

		it('places the second tall page of a batch after the pages the first one added', async () => {
			pageRepository.find.mockResolvedValue([
				storedPage(1, 1, 'processing/a.jpg'),
				storedPage(2, 2, 'processing/b.jpg'),
			]);
			pageRepository.findOne
				.mockResolvedValueOnce(storedPage(1, 1, 'processing/a.jpg'))
				.mockResolvedValueOnce(storedPage(2, 3, 'processing/b.jpg'));

			await adapter.updateBatch([tallUpdate('a', 2), tallUpdate('b', 2)]);

			expect(shift.andWhere).toHaveBeenLastCalledWith(
				'`index` > :index',
				{ index: 3 },
			);
			expect(pageRepository.insert).toHaveBeenLastCalledWith([
				expect.objectContaining({
					index: 4,
					path: 'ab/b_part2.webp',
				}),
			]);
		});

		it('ignores a page that another delivery already expanded', async () => {
			pageRepository.find.mockResolvedValue([
				storedPage(7, 2, 'processing/b.jpg'),
			]);
			pageRepository.findOne.mockResolvedValue(null);

			await adapter.updateBatch([tallUpdate('b', 2)]);

			expect(pageRepository.findOne).toHaveBeenCalledWith({
				where: { id: 7, path: 'processing/b.jpg' },
			});
			expect(shift.execute).not.toHaveBeenCalled();
			expect(pageRepository.update).not.toHaveBeenCalled();
			expect(pageRepository.insert).not.toHaveBeenCalled();
		});

		it('does not add the parts again to a page that already is the first part', async () => {
			const page = storedPage(7, 2, 'ab/b_part1.webp');
			pageRepository.find.mockResolvedValue([page]);
			pageRepository.findOne.mockResolvedValue(page);
			pageRepository.exists.mockResolvedValue(true);

			await adapter.updateBatch([
				{ ...tallUpdate('b', 2), oldPath: 'ab/b_part1.webp' },
			]);

			expect(pageRepository.exists).toHaveBeenCalledWith({
				where: {
					chapter: { id: 'chapter-1' },
					path: 'ab/b_part2.webp',
				},
				withDeleted: true,
			});
			expect(shift.execute).not.toHaveBeenCalled();
			expect(pageRepository.insert).not.toHaveBeenCalled();
		});

		it('locks the chapter before reading the position of the page', async () => {
			const page = storedPage(7, 2, 'processing/b.jpg');
			pageRepository.find.mockResolvedValue([page]);
			pageRepository.findOne.mockResolvedValue(page);

			await adapter.updateBatch([tallUpdate('b', 2)]);

			expect(chapterRepository.findOne).toHaveBeenCalledWith(
				expect.objectContaining({
					where: { id: 'chapter-1' },
					lock: { mode: 'pessimistic_write' },
				}),
			);
			expect(
				chapterRepository.findOne.mock.invocationCallOrder[0],
			).toBeLessThan(pageRepository.findOne.mock.invocationCallOrder[0]);
		});

		it('matches legacy books/-prefixed page paths and normalizes them on backfill completion', async () => {
			const legacyPage = storedPage(9, 1, 'books/ab/page.webp');
			pageRepository.find.mockResolvedValue([legacyPage]);

			await adapter.updateBatch([
				{
					oldPath: 'ab/page.webp',
					newPath: 'ab/page.webp',
					metadata: { width: 800, height: 1200, pHash: 'abc' },
				},
			]);

			expect(pageRepository.find).toHaveBeenCalledWith(
				expect.objectContaining({
					where: {
						path: expect.objectContaining({
							_value: ['ab/page.webp', 'books/ab/page.webp'],
						}),
					},
				}),
			);
			expect(pageRepository.update).toHaveBeenCalledWith(9, {
				path: 'ab/page.webp',
				metadata: { width: 800, height: 1200, pHash: 'abc' },
			});
		});
	});

	describe('replaceChapterPages', () => {
		it('reuses the rows by position, without keeping metadata of the old image', async () => {
			pageRepository.find.mockResolvedValue([
				storedPage(1, 1, 'ab/old_part1.webp'),
				storedPage(2, 2, 'ab/old_part2.webp'),
			]);

			await adapter.replaceChapterPages('chapter-1', [
				...parts('new', 1),
				{ path: 'processing/c.jpg' },
			]);

			expect(pageRepository.delete).not.toHaveBeenCalled();
			expect(pageRepository.save).toHaveBeenCalledWith([
				expect.objectContaining({
					id: 1,
					index: 1,
					...parts('new', 1)[0],
				}),
				expect.objectContaining({
					id: 2,
					index: 2,
					path: 'processing/c.jpg',
					metadata: null,
				}),
			]);
		});

		// A chapter that keeps the mark would never be compared with other sources.
		it('stops treating the pages as uploaded by a person', async () => {
			pageRepository.find.mockResolvedValue([]);

			await adapter.replaceChapterPages('chapter-1', parts('new', 1));

			expect(chapterRepository.update).toHaveBeenCalledWith('chapter-1', {
				manualPages: false,
			});
		});

		it('recreates the pages, numbered from 1, when the count changed', async () => {
			pageRepository.find.mockResolvedValue([
				storedPage(1, 1, 'ab/old.webp'),
			]);

			await adapter.replaceChapterPages('chapter-1', parts('new', 2));

			expect(pageRepository.delete).toHaveBeenCalledWith({
				chapter: { id: 'chapter-1' },
			});
			expect(pageRepository.save).toHaveBeenCalledWith([
				expect.objectContaining({
					index: 1,
					path: 'ab/new_part1.webp',
				}),
				expect.objectContaining({
					index: 2,
					path: 'ab/new_part2.webp',
				}),
			]);
		});
	});
});
