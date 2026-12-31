import { I_BOOK_REPOSITORY } from '@books/application/ports/book-repository.interface';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { ChapterRead } from '@books/infrastructure/database/entities/chapter-read.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { ForbiddenException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { UserAccessPolicyService } from 'src/users/application/use-cases/user-access-policy.service';
import { AccessPolicyEffectEnum } from 'src/users/domain/enums/access-policy-effect.enum';
import { AccessPolicyScopeEnum } from 'src/users/domain/enums/access-policy-scope.enum';
import { AccessPolicy } from 'src/users/infrastructure/database/entities/access-policy.entity';
import { User } from 'src/users/infrastructure/database/entities/user.entity';
import { ChapterService } from './chapter.service';

describe('ChapterService', () => {
	let service: ChapterService;
	let chapterRepository: {
		createQueryBuilder: jest.Mock;
		findOne: jest.Mock;
		find: jest.Mock;
		save: jest.Mock;
	};
	let chapterReadRepository: Record<string, jest.Mock>;
	let policies: Partial<AccessPolicy>[];

	const chapter = {
		id: 'chapter-1',
		index: 1,
		languageCode: 'en',
		contentType: ContentType.TEXT,
		book: {
			id: 'book-1',
			title: 'Book',
			totalChapters: 3,
			tags: [],
			sensitiveContent: [],
		},
	};
	const sensitiveChapter = {
		...chapter,
		id: 'chapter-18',
		book: {
			...chapter.book,
			id: 'book-18',
			sensitiveContent: [{ id: 'gore', weight: 18 }],
		},
	};
	const storedChapters = [chapter, sensitiveChapter];
	const findStored = async ({
		where,
	}: { where: { id?: { value: string[] } } }) =>
		storedChapters.filter(
			({ id }) => !where.id || where.id.value.includes(id),
		);

	const queryBuilder = (one: unknown) => {
		const qb: Record<string, jest.Mock> = {};
		for (const method of [
			'leftJoinAndSelect',
			'withDeleted',
			'where',
			'andWhere',
			'orderBy',
			'select',
		]) {
			qb[method] = jest.fn(() => qb);
		}
		qb.getOne = jest.fn().mockResolvedValue(one);
		qb.getMany = jest.fn().mockResolvedValue([]);
		return qb;
	};

	beforeEach(async () => {
		policies = [];
		chapterRepository = {
			createQueryBuilder: jest
				.fn()
				.mockReturnValueOnce(queryBuilder(chapter))
				.mockImplementation(() => queryBuilder(null)),
			findOne: jest.fn(),
			find: jest.fn(findStored),
			save: jest.fn(),
		};
		chapterReadRepository = {
			findOne: jest.fn(),
			create: jest.fn(),
			save: jest.fn(),
			delete: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				ChapterService,
				{
					provide: getRepositoryToken(Chapter),
					useValue: chapterRepository,
				},
				{
					provide: getRepositoryToken(ChapterRead),
					useValue: chapterReadRepository,
				},
				{
					provide: MediaUrlService,
					useValue: { resolveUrl: jest.fn((path: string) => path) },
				},
				{ provide: EventEmitter2, useValue: { emit: jest.fn() } },
				UserAccessPolicyService,
				{
					provide: I_BOOK_REPOSITORY,
					useValue: {
						findById: async (bookId: string) =>
							storedChapters.find(
								({ book }) => book.id === bookId,
							)?.book ?? null,
					},
				},
				{
					provide: getRepositoryToken(User),
					useValue: {
						findOne: async ({ where }: { where: { id: string } }) =>
							where,
					},
				},
				{
					provide: getRepositoryToken(AccessPolicy),
					useValue: {
						createQueryBuilder: () => {
							const qb = queryBuilder(null);
							qb.getMany.mockResolvedValue(policies);
							return qb;
						},
					},
				},
			],
		}).compile();

		service = module.get(ChapterService);
	});

	describe('getChapter', () => {
		it('returns the chapter without writing read state', async () => {
			const markSpy = jest.spyOn(service, 'markChapterAsRead');
			const result = await service.getChapter('chapter-1');
			await new Promise(setImmediate);

			expect(result).toMatchObject({
				id: 'chapter-1',
				bookId: 'book-1',
				bookTitle: 'Book',
			});
			expect(markSpy).not.toHaveBeenCalled();
			expect(chapterReadRepository.findOne).not.toHaveBeenCalled();
			expect(chapterReadRepository.create).not.toHaveBeenCalled();
			expect(chapterReadRepository.save).not.toHaveBeenCalled();
		});
	});

	describe('access to the book of a chapter', () => {
		const bookPolicy = (
			effect: AccessPolicyEffectEnum,
			bookId: string,
		) => ({
			effect,
			scope: AccessPolicyScopeEnum.BOOK,
			bookId,
			targetUserId: 'user-1',
		});
		const readSensitive = (maxWeight?: number, userId?: string) => {
			chapterRepository.createQueryBuilder
				.mockReset()
				.mockReturnValueOnce(queryBuilder(sensitiveChapter))
				.mockImplementation(() => queryBuilder(null));
			return service.getChapter('chapter-18', maxWeight, userId);
		};
		const batchIds = async (maxWeight?: number, userId?: string) =>
			(
				await service.getChaptersBatch(
					['chapter-1', 'chapter-18'],
					maxWeight,
					userId,
				)
			).map(({ id }) => id);

		it('refuses a chapter whose book is too sensitive for a visitor, and leaves it out of a batch', async () => {
			await expect(readSensitive()).rejects.toBeInstanceOf(
				ForbiddenException,
			);
			await expect(batchIds()).resolves.toEqual(['chapter-1']);
		});

		it('refuses the offline sync of the book, before reading its chapters', async () => {
			chapterRepository.createQueryBuilder.mockReset();

			await expect(
				service.getOfflineSyncData('book-18'),
			).rejects.toBeInstanceOf(ForbiddenException);
			expect(chapterRepository.createQueryBuilder).not.toHaveBeenCalled();
		});

		it('syncs the book to a user whose limit covers it', async () => {
			await expect(
				service.getOfflineSyncData('book-18', undefined, 18, 'user-1'),
			).resolves.toEqual([]);
		});

		it('serves it to a user whose limit covers the book', async () => {
			await expect(readSensitive(18, 'user-1')).resolves.toMatchObject({
				id: 'chapter-18',
			});
			await expect(batchIds(18, 'user-1')).resolves.toEqual([
				'chapter-1',
				'chapter-18',
			]);
		});

		it('serves it to a user below the limit who was granted the book', async () => {
			policies = [bookPolicy(AccessPolicyEffectEnum.ALLOW, 'book-18')];

			await expect(readSensitive(0, 'user-1')).resolves.toMatchObject({
				id: 'chapter-18',
			});
			await expect(batchIds(0, 'user-1')).resolves.toContain(
				'chapter-18',
			);
		});

		it('refuses any chapter of a book denied to the user', async () => {
			policies = [bookPolicy(AccessPolicyEffectEnum.DENY, 'book-1')];

			await expect(
				service.getChapter('chapter-1', 99, 'user-1'),
			).rejects.toBeInstanceOf(ForbiddenException);
			await expect(batchIds(99, 'user-1')).resolves.toEqual([
				'chapter-18',
			]);
		});
	});

	describe('reset', () => {
		const exhausted = (id: string) => ({
			id,
			retries: 5,
			failureReportedAt: new Date(),
			scrapingStatus: ScrapingStatus.ERROR,
			book: { id: 'book-1' },
		});
		const withAllAttempts = (id: string) =>
			expect.objectContaining({
				id,
				retries: 0,
				failureReportedAt: null,
				scrapingStatus: ScrapingStatus.PROCESS,
			});

		it('gives a chapter its attempts back', async () => {
			chapterRepository.findOne.mockResolvedValue(exhausted('chapter-1'));

			await service.resetChapter('chapter-1');

			expect(chapterRepository.save).toHaveBeenCalledWith(
				withAllAttempts('chapter-1'),
			);
		});

		it('gives every chapter of a list its attempts back', async () => {
			chapterRepository.find.mockResolvedValue([
				exhausted('chapter-1'),
				exhausted('chapter-2'),
			]);

			await service.resetAllChapters(['chapter-1', 'chapter-2']);

			expect(chapterRepository.save).toHaveBeenCalledWith([
				withAllAttempts('chapter-1'),
				withAllAttempts('chapter-2'),
			]);
		});
	});
});
