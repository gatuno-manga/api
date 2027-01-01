import { Chapter as DomainChapter } from '@books/domain/entities/chapter';
import { Chapter as InfrastructureChapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { TypeOrmChapterRepositoryAdapter } from './typeorm-chapter-repository.adapter';

describe('TypeOrmChapterRepositoryAdapter', () => {
	let adapter: TypeOrmChapterRepositoryAdapter;
	let _repository: jest.Mocked<Repository<InfrastructureChapter>>;

	const mockQueryBuilder = {
		leftJoinAndSelect: jest.fn().mockReturnThis(),
		where: jest.fn().mockReturnThis(),
		andWhere: jest.fn().mockReturnThis(),
		select: jest.fn().mockReturnThis(),
		addSelect: jest.fn().mockReturnThis(),
		orderBy: jest.fn().mockReturnThis(),
		addOrderBy: jest.fn().mockReturnThis(),
		limit: jest.fn().mockReturnThis(),
		getMany: jest.fn(),
		getRawMany: jest.fn(),
		getOne: jest.fn(),
		getRawOne: jest.fn(),
	};

	const mockRepository = {
		findOne: jest.fn(),
		find: jest.fn(),
		save: jest.fn(),
		update: jest.fn(),
		delete: jest.fn(),
		softDelete: jest.fn(),
		softRemove: jest.fn(),
		exists: jest.fn(),
		count: jest.fn(),
		create: jest.fn(),
		merge: jest.fn(),
		createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
	};

	beforeEach(async () => {
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				TypeOrmChapterRepositoryAdapter,
				{
					provide: getRepositoryToken(InfrastructureChapter),
					useValue: mockRepository,
				},
			],
		}).compile();

		adapter = module.get<TypeOrmChapterRepositoryAdapter>(
			TypeOrmChapterRepositoryAdapter,
		);
		_repository = module.get(getRepositoryToken(InfrastructureChapter));
	});

	afterEach(() => {
		jest.clearAllMocks();
	});

	it('should be defined', () => {
		expect(adapter).toBeDefined();
	});

	// Without the mark, a download could replace the pages that a person sent.
	it.each([true, false])(
		'saves whether a person sent the pages: %s',
		async (manualPages) => {
			await adapter.update('1', { manualPages });

			expect(mockRepository.update).toHaveBeenCalledWith('1', {
				manualPages,
			});
		},
	);

	describe('findById', () => {
		it('should return a chapter if found', async () => {
			const infraChapter = {
				id: '1',
				title: 'Chapter 1',
			} as InfrastructureChapter;
			mockRepository.findOne.mockResolvedValue(infraChapter);

			const result = await adapter.findById('1');

			expect(result).toEqual(infraChapter);
			expect(mockRepository.findOne).toHaveBeenCalledWith({
				where: { id: '1' },
				relations: undefined,
			});
		});
	});

	describe('updateLocked', () => {
		const locked = { id: '1', content: 'stored' } as InfrastructureChapter;
		const lockedRepository = { findOne: jest.fn(), update: jest.fn() };
		const manager = { getRepository: () => lockedRepository };
		const locking = new TypeOrmChapterRepositoryAdapter({
			manager: {
				transaction: (run: (manager: unknown) => unknown) =>
					run(manager),
			} as unknown as EntityManager,
		} as Repository<InfrastructureChapter>);

		// Read without the lock, the text could change before it is written.
		it('decides on the chapter it locked and writes in the same transaction', async () => {
			lockedRepository.findOne.mockResolvedValue(locked);
			const change = jest.fn(() => ({ content: 'new' }));

			await locking.updateLocked('1', change);

			expect(lockedRepository.findOne).toHaveBeenNthCalledWith(
				1,
				expect.objectContaining({
					where: { id: '1' },
					lock: { mode: 'pessimistic_write' },
				}),
			);
			expect(change).toHaveBeenCalledWith(
				expect.objectContaining({ content: 'stored' }),
			);
			expect(lockedRepository.update).toHaveBeenCalledWith('1', {
				content: 'new',
			});
		});

		it.each([
			['there is nothing to change', locked],
			['the chapter does not exist', null],
		])('writes nothing when %s', async (_, chapter) => {
			lockedRepository.findOne.mockResolvedValue(chapter);

			expect(await locking.updateLocked('1', () => null)).toBeNull();
			expect(lockedRepository.update).not.toHaveBeenCalled();
		});
	});

	describe('save', () => {
		it('should save and return a chapter', async () => {
			const domainChapter = { title: 'New Chapter' } as DomainChapter;
			mockRepository.save.mockResolvedValue({
				...domainChapter,
				id: '1',
			} as InfrastructureChapter);

			const result = await adapter.save(domainChapter);

			expect(result.id).toBe('1');
			expect(mockRepository.save).toHaveBeenCalledWith(domainChapter);
		});
	});

	describe('findChaptersByBookIdWithCursor', () => {
		it('should return chapters without read status when userId is not provided', async () => {
			const chapters = [
				{ id: '1', index: 1 },
				{ id: '2', index: 2 },
			];
			mockQueryBuilder.getMany.mockResolvedValue(chapters);

			const result = await adapter.findChaptersByBookIdWithCursor(
				'book-1',
				{ limit: 10, order: 'ASC' },
			);

			expect(result).toEqual(chapters);
			expect(mockQueryBuilder.where).toHaveBeenCalledWith(
				'chapter.bookId = :bookId',
				{ bookId: 'book-1' },
			);
			expect(mockQueryBuilder.getMany).toHaveBeenCalled();
		});

		it('should include read status when userId is provided', async () => {
			const chaptersRaw = [
				{ chapter_id: '1', readCount: '1' },
				{ chapter_id: '2', readCount: '0' },
			];
			mockQueryBuilder.getRawMany.mockResolvedValue(chaptersRaw);

			const result = await adapter.findChaptersByBookIdWithCursor(
				'book-1',
				{ limit: 10 },
				'user-1',
			);

			expect(result).toEqual(chaptersRaw);
			expect(mockQueryBuilder.addSelect).toHaveBeenCalled();
			expect(mockQueryBuilder.getRawMany).toHaveBeenCalled();
		});

		it.each([
			['ASC', '>'],
			['DESC', '<'],
		] as const)(
			'should page %s by index, language and id',
			async (order, operator) => {
				mockQueryBuilder.getMany.mockResolvedValue([]);
				const after = { index: 5, languageCode: 'en', id: 'chapter-5' };

				await adapter.findChaptersByBookIdWithCursor('book-1', {
					after,
					order,
				});

				expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
					`(chapter.index ${operator} :afterIndex OR (chapter.index = :afterIndex AND (chapter.languageCode ${operator} :afterLanguageCode OR (chapter.languageCode = :afterLanguageCode AND chapter.id ${operator} :afterId))))`,
					{
						afterIndex: 5,
						afterLanguageCode: 'en',
						afterId: 'chapter-5',
					},
				);
				expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
					'chapter.index',
					order,
				);
				expect(mockQueryBuilder.addOrderBy.mock.calls).toEqual([
					['chapter.languageCode', order],
					['chapter.id', order],
				]);
			},
		);
	});

	describe('findStuckChapters', () => {
		it('should return chapters stuck in processing or error', async () => {
			const chapters = [
				{ id: '1', title: 'Chapter 1' },
			] as InfrastructureChapter[];
			mockQueryBuilder.getMany.mockResolvedValue(chapters);

			const result = await adapter.findStuckChapters(24);

			expect(result).toEqual(chapters);
			expect(mockQueryBuilder.leftJoinAndSelect).toHaveBeenCalledWith(
				'chapter.book',
				'book',
			);
			expect(mockQueryBuilder.where).toHaveBeenCalledWith(
				'chapter.scrapingStatus IN (:...statuses)',
				{ statuses: ['process', 'error'] },
			);
			expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
				'chapter.updatedAt < DATE_SUB(NOW(), INTERVAL :hours HOUR)',
				{ hours: 24 },
			);
			expect(mockQueryBuilder.getMany).toHaveBeenCalled();
		});
	});
});
