import { Cover as DomainCover } from '@books/domain/entities/cover';
import { Cover as InfrastructureCover } from '@books/infrastructure/database/entities/cover.entity';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TypeOrmCoverRepositoryAdapter } from './typeorm-cover-repository.adapter';

describe('TypeOrmCoverRepositoryAdapter', () => {
	let adapter: TypeOrmCoverRepositoryAdapter;
	let _repository: jest.Mocked<Repository<InfrastructureCover>>;

	const mockQueryBuilder = {
		leftJoinAndSelect: jest.fn().mockReturnThis(),
		where: jest.fn().mockReturnThis(),
		andWhere: jest.fn().mockReturnThis(),
		getMany: jest.fn(),
	};

	const mockRepository = {
		find: jest.fn(),
		save: jest.fn(),
		update: jest.fn(),
		delete: jest.fn(),
		create: jest.fn().mockReturnValue({}),
		createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
		manager: {
			transaction: (work: (manager: unknown) => unknown) =>
				work({ getRepository: () => mockRepository }),
		},
	};

	beforeEach(async () => {
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TypeOrmCoverRepositoryAdapter,
				{
					provide: getRepositoryToken(InfrastructureCover),
					useValue: mockRepository,
				},
			],
		}).compile();

		adapter = module.get<TypeOrmCoverRepositoryAdapter>(
			TypeOrmCoverRepositoryAdapter,
		);
		_repository = module.get(getRepositoryToken(InfrastructureCover));
	});

	afterEach(() => {
		jest.clearAllMocks();
	});

	describe('findStuckCovers', () => {
		it('should return covers stuck in processing or error', async () => {
			const covers = [
				{ id: '1', title: 'Cover 1' },
			] as InfrastructureCover[];
			mockQueryBuilder.getMany.mockResolvedValue(covers);

			const result = await adapter.findStuckCovers(24);

			expect(result).toEqual(covers);
			expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
				'cover.book',
				'book',
			);
			expect(mockQueryBuilder.where).toHaveBeenCalledWith(
				'cover.scrapingStatus IN (:...statuses)',
				{ statuses: ['process', 'error'] },
			);
			expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
				'cover.updatedAt < DATE_SUB(NOW(), INTERVAL :hours HOUR)',
				{ hours: 24 },
			);
			expect(mockQueryBuilder.getMany).toHaveBeenCalled();
		});
	});

	describe('updateBatch', () => {
		it('matches legacy books/-prefixed cover URLs and normalizes them on backfill completion', async () => {
			const legacyCover = {
				id: 'cover-1',
				url: 'books/ab/uuid.webp',
			} as InfrastructureCover;
			mockRepository.find.mockResolvedValue([legacyCover]);

			const variants = [
				{
					width: 300,
					path: 'ab/uuid_w300.webp',
					metadata: { width: 300, height: 450, sizeBytes: 1024 },
				},
			];

			await adapter.updateBatch([
				{
					oldPath: 'ab/uuid.webp',
					newPath: 'ab/uuid.webp',
					metadata: { width: 800, height: 1200, pHash: 'abc' },
					variants,
				},
			]);

			expect(mockRepository.find).toHaveBeenCalledWith(
				expect.objectContaining({
					where: [
						{
							url: expect.objectContaining({
								_value: ['ab/uuid.webp', 'books/ab/uuid.webp'],
							}),
						},
					],
				}),
			);
			expect(mockRepository.update).toHaveBeenCalledWith('cover-1', {
				url: 'ab/uuid.webp',
				metadata: { width: 800, height: 1200, pHash: 'abc' },
				variants,
			});
		});

		const variant = (path: string, width: number) => ({
			width,
			path: `${path}_w${width}.webp`,
		});

		it.each(['ab/uuid.webp', 'books/ab/uuid.webp'])(
			'keeps the variants already stored for %s when only the missing ones are generated',
			async (url) => {
				mockRepository.find.mockResolvedValue([
					{
						id: 'cover-1',
						url,
						variants: [
							variant('ab/uuid', 600),
							variant('ab/uuid', 300),
						],
					},
				]);

				await adapter.updateBatch([
					{
						oldPath: 'ab/uuid.webp',
						newPath: 'ab/uuid.webp',
						variants: [
							variant('ab/uuid', 150),
							variant('ab/uuid', 75),
						],
					},
				]);

				expect(mockRepository.update).toHaveBeenCalledWith('cover-1', {
					url: 'ab/uuid.webp',
					variants: [600, 300, 150, 75].map((width) =>
						variant('ab/uuid', width),
					),
				});
			},
		);

		it('drops the variants of the previous image when the cover gets a new one', async () => {
			mockRepository.find.mockResolvedValue([
				{
					id: 'cover-1',
					url: 'ab/old.webp',
					originalUrl: 'https://source/cover.jpg',
					variants: [variant('ab/old', 600), variant('ab/old', 300)],
				},
			]);

			await adapter.updateBatch([
				{
					oldPath: 'processing/cd/new.jpg',
					newPath: 'cd/new.webp',
					originalUrl: 'https://source/cover.jpg',
					variants: [variant('cd/new', 150)],
				},
			]);

			expect(mockRepository.update).toHaveBeenCalledWith('cover-1', {
				url: 'cd/new.webp',
				variants: [variant('cd/new', 150)],
			});
		});
	});

	describe('choice of the cover', () => {
		const rows = () => [
			{ id: 'shown', selected: true, autoSelected: true },
			{ id: 'other', selected: false, autoSelected: false },
		];

		/** Keeps the rows, with the two criteria that the choice uses. */
		function keepRows() {
			const covers = rows();
			mockRepository.find.mockResolvedValue(covers);
			mockRepository.update.mockImplementation(
				async (criteria: any, data: object) => {
					const isTarget = (id: string) =>
						typeof criteria === 'string'
							? id === criteria
							: id !== criteria.id.value;
					for (const cover of covers) {
						if (isTarget(cover.id)) Object.assign(cover, data);
					}
				},
			);
			return covers;
		}

		it('shows one cover, as an automatic choice', async () => {
			const covers = keepRows();

			const id = await adapter.reselect('book-1', (all) => all[1]);

			expect(id).toBe('other');
			expect(covers).toEqual([
				{ id: 'shown', selected: false, autoSelected: false },
				{ id: 'other', selected: true, autoSelected: true },
			]);
			// Without the book, every other book would lose its cover.
			expect(mockRepository.update).toHaveBeenCalledWith(
				expect.objectContaining({ book: { id: 'book-1' } }),
				{ selected: false, autoSelected: false },
			);
		});

		// The next update would otherwise replace the cover that the person chose.
		it('keeps the choice of a person when two covers are selected', async () => {
			const covers = keepRows();
			Object.assign(covers[1], { selected: true, autoSelected: false });

			await adapter.reselect('book-1', (all) => all[1]);

			expect(covers[0].selected).toBe(false);
			expect(covers[1]).toMatchObject({
				selected: true,
				autoSelected: false,
			});
		});

		// Without the lock, two choices at once leave two covers selected, or none.
		it.each<[string, () => Promise<unknown>]>([
			['reselect', () => adapter.reselect('book-1', (all) => all[1])],
			['select', () => adapter.select('book-1', 'other')],
		])('locks the covers of the book in %s', async (_name, choose) => {
			keepRows();

			await choose();

			expect(mockRepository.find).toHaveBeenCalledWith(
				expect.objectContaining({
					where: { book: { id: 'book-1' } },
					lock: { mode: 'pessimistic_write' },
				}),
			);
		});

		// Selecting the shown cover is how a person protects it.
		it('makes the shown cover the choice of a person', async () => {
			const covers = keepRows();

			expect(await adapter.select('book-1', 'shown')).toBe(true);
			expect(covers[0]).toEqual({
				id: 'shown',
				selected: true,
				autoSelected: false,
			});
		});

		it('changes nothing for a cover that the book does not have', async () => {
			const covers = keepRows();

			expect(await adapter.select('book-1', 'gone')).toBe(false);
			expect(covers).toEqual(rows());
		});
	});

	describe('save', () => {
		it('stores that the failure of a reset cover can be reported again', async () => {
			await adapter.save({
				id: 'cover-1',
				retries: 0,
				failureReportedAt: null,
			} as DomainCover);

			expect(mockRepository.update).toHaveBeenCalledWith(
				'cover-1',
				expect.objectContaining({
					retries: 0,
					failureReportedAt: null,
				}),
			);
		});

		it('stores the page of the cover and who chose it', async () => {
			const origin = {
				sourceUrl: 'https://b.test/manga',
				autoSelected: false,
			};

			await adapter.save({ id: 'cover-1', ...origin } as DomainCover);

			expect(mockRepository.update).toHaveBeenCalledWith(
				'cover-1',
				expect.objectContaining(origin),
			);
		});
	});
});
