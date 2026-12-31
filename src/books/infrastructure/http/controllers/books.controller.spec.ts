import { I_BOOK_READING_PROGRESS_REPOSITORY } from '@books/application/ports/book-reading-progress-repository.interface';
import { BooksService } from '@books/application/services/books.service';
import { CACHE_MANAGER, CacheModule } from '@nestjs/cache-manager';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';
import { OptionalAuthGuard } from 'src/auth/infrastructure/framework/optional-auth.guard';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import { UserPermissionsService } from 'src/users/application/services/user-permissions.service';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import request from 'supertest';
import { BooksController } from './books.controller';

describe('BooksController', () => {
	let controller: BooksController;
	let booksService: BooksService;

	const mockBooksService = {
		getAllBooks: jest.fn(),
		getRandomBook: jest.fn(),
		getOne: jest.fn(),
		getChapters: jest.fn(),
		getOfflineSyncData: jest.fn(),
		getCovers: jest.fn(),
		getInfos: jest.fn(),
		getBookRelationships: jest.fn(),
		checkBookTitleConflict: jest.fn(),
		findAll: jest.fn(),
		findOne: jest.fn(),
		create: jest.fn(),
		update: jest.fn(),
		remove: jest.fn(),
		search: jest.fn(),
	};

	const mockCacheManager = {
		get: jest.fn(),
		set: jest.fn(),
		del: jest.fn(),
		reset: jest.fn(),
	};

	const mockGuard = {
		canActivate: jest.fn(() => true),
	};

	beforeEach(async () => {
		const module: TestingModule = await Test.createTestingModule({
			controllers: [BooksController],
			providers: [
				{
					provide: BooksService,
					useValue: mockBooksService,
				},
				{
					provide: CACHE_MANAGER,
					useValue: mockCacheManager,
				},
				{
					provide: I_BOOK_READING_PROGRESS_REPOSITORY,
					useValue: { findByBookIds: jest.fn() },
				},
			],
		})
			.overrideGuard(PermissionsGuard)
			.useValue(mockGuard)
			.compile();

		controller = module.get<BooksController>(BooksController);
		booksService = module.get<BooksService>(BooksService);
	});

	it('should be defined', () => {
		expect(controller).toBeDefined();
	});

	it('should have booksService injected', () => {
		expect(booksService).toBeDefined();
	});

	describe('getAllBooks', () => {
		it('should call booksService.getAllBooks with pageOptions', async () => {
			const pageOptions = { page: 1, take: 10 } as any;
			const mockResult = { data: [], meta: {} };
			mockBooksService.getAllBooks.mockResolvedValue(mockResult);

			const result = await controller.getAllBooks(pageOptions);

			expect(booksService.getAllBooks).toHaveBeenCalledWith(
				pageOptions,
				undefined,
				undefined,
				undefined,
			);
			expect(result).toEqual(mockResult);
		});

		it('should pass user maxWeightSensitiveContent when user is provided', async () => {
			const pageOptions = { page: 1, take: 10 } as any;
			const user = {
				maxWeightSensitiveContent: 5,
				contentLanguages: ['en'],
			} as any;
			const mockResult = { data: [], meta: {} };
			mockBooksService.getAllBooks.mockResolvedValue(mockResult);

			await controller.getAllBooks(pageOptions, undefined, user);

			expect(booksService.getAllBooks).toHaveBeenCalledWith(
				pageOptions,
				5,
				undefined,
				'en',
			);
		});
	});

	describe('getRandomBook', () => {
		it('should call booksService.getRandomBook with options', async () => {
			const options = { page: 1, take: 10 } as any;
			const mockBook = { id: '1', title: 'Test Book' };
			mockBooksService.getRandomBook.mockResolvedValue(mockBook);

			const result = await controller.getRandomBook(options);

			expect(booksService.getRandomBook).toHaveBeenCalledWith(
				options,
				undefined,
				undefined,
				undefined,
			);
			expect(result).toEqual(mockBook);
		});
	});

	describe('checkBookTitle', () => {
		it('should call booksService.checkBookTitleConflict with title', async () => {
			const title = 'Test Book';
			const mockResult = { conflict: false };
			mockBooksService.checkBookTitleConflict.mockResolvedValue(
				mockResult,
			);

			const result = await controller.checkBookTitle(title);

			expect(booksService.checkBookTitleConflict).toHaveBeenCalledWith(
				title,
				undefined,
			);
			expect(result).toEqual(mockResult);
		});

		it('should parse alternativeTitles when provided', async () => {
			const title = 'Test Book';
			const alternativeTitles = 'Alt1,Alt2,Alt3';
			mockBooksService.checkBookTitleConflict.mockResolvedValue({
				conflict: false,
			});

			await controller.checkBookTitle(title, alternativeTitles);

			expect(booksService.checkBookTitleConflict).toHaveBeenCalledWith(
				title,
				['Alt1', 'Alt2', 'Alt3'],
			);
		});
	});

	describe('getBook', () => {
		it('should call booksService.getOne with id', async () => {
			const id = 'test-id';
			const mockBook = { id, title: 'Test Book' };
			mockBooksService.getOne.mockResolvedValue(mockBook);

			const result = await controller.getBook(id);

			expect(booksService.getOne).toHaveBeenCalledWith(
				id,
				undefined,
				undefined,
				false,
				undefined,
			);
			expect(result).toEqual(mockBook);
		});

		it('should pass maxWeightSensitiveContent when user is provided', async () => {
			const id = 'test-id';
			const user = {
				maxWeightSensitiveContent: 5,
				contentLanguages: ['en'],
			} as any;
			mockBooksService.getOne.mockResolvedValue({});

			await controller.getBook(id, undefined, user);

			expect(booksService.getOne).toHaveBeenCalledWith(
				id,
				5,
				undefined,
				false,
				'en',
			);
		});
	});

	describe('getBookChapters', () => {
		it('should call booksService.getChapters with id', async () => {
			const id = 'test-id';
			const options = { limit: 200 } as any;
			const mockChapters = {
				data: [{ id: '1', title: 'Chapter 1' }],
				nextCursor: null,
				hasNextPage: false,
			};
			mockBooksService.getChapters.mockResolvedValue(mockChapters);

			const result = await controller.getBookChapters(id, options);

			expect(booksService.getChapters).toHaveBeenCalledWith(
				id,
				options,
				undefined,
				undefined,
			);
			expect(result).toEqual(mockChapters);
		});

		it('should pass userId and maxWeight when user is provided', async () => {
			const id = 'test-id';
			const user = {
				userId: 'user-1',
				maxWeightSensitiveContent: 5,
			} as any;
			const options = { cursor: 'MTA=', limit: 100 } as any;
			mockBooksService.getChapters.mockResolvedValue([]);

			await controller.getBookChapters(id, options, user);

			expect(booksService.getChapters).toHaveBeenCalledWith(
				id,
				options,
				'user-1',
				5,
			);
		});
	});

	describe('getBookCovers', () => {
		it('should call booksService.getCovers with id', async () => {
			const id = 'test-id';
			const mockCovers = [{ id: '1', url: 'cover.jpg' }];
			mockBooksService.getCovers.mockResolvedValue(mockCovers);

			const result = await controller.getBookCovers(id);

			expect(booksService.getCovers).toHaveBeenCalledWith(
				id,
				undefined,
				undefined,
			);
			expect(result).toEqual(mockCovers);
		});
	});

	describe('getBookInfos', () => {
		it('should call booksService.getInfos with id', async () => {
			const id = 'test-id';
			const mockInfos = { views: 100, likes: 50 };
			mockBooksService.getInfos.mockResolvedValue(mockInfos);

			const result = await controller.getBookInfos(id);

			expect(booksService.getInfos).toHaveBeenCalledWith(
				id,
				undefined,
				undefined,
				undefined,
			);
			expect(result).toEqual(mockInfos);
		});
	});

	describe('getBookRelationships', () => {
		it('should call booksService.getBookRelationships with user context', async () => {
			const id = 'book-id';
			const query = { types: ['spin-off'], limit: 10, offset: 0 } as any;
			const user = {
				userId: 'user-1',
				maxWeightSensitiveContent: 5,
			} as any;
			const mockResult = { total: 0, items: [] };
			mockBooksService.getBookRelationships.mockResolvedValue(mockResult);

			const result = await controller.getBookRelationships(
				id,
				query,
				user,
			);

			expect(booksService.getBookRelationships).toHaveBeenCalledWith(
				id,
				query,
				5,
				'user-1',
			);
			expect(result).toEqual(mockResult);
		});
	});

	describe('getOfflineSync', () => {
		it('should call booksService.getOfflineSyncData with id and query', async () => {
			const id = 'book-id';
			const date = new Date();
			const query = { updatedSince: date };
			const mockResult = [{ id: '1', title: 'Chapter 1' }];
			mockBooksService.getOfflineSyncData = jest
				.fn()
				.mockResolvedValue(mockResult);

			const result = await controller.getOfflineSync(id, query, {
				userId: 'user-1',
				maxWeightSensitiveContent: 5,
			} as CurrentUserDto);

			expect(booksService.getOfflineSyncData).toHaveBeenCalledWith(
				id,
				date,
				5,
				'user-1',
			);
			expect(result).toEqual(mockResult);
		});
	});
});

describe('BooksController permissions', () => {
	let app: INestApplication;
	const userPermissionsService = {
		getPermissions: jest.fn(),
		getGuestPermissions: jest.fn(),
	};
	const booksService = {
		getOfflineSyncData: jest.fn(async () => []),
		getInfos: jest.fn(async () => ({})),
	};

	// Signs the request in as the user named by the x-user header.
	const signInByHeader = {
		canActivate: (context: ExecutionContext) => {
			const incoming = context.switchToHttp().getRequest();
			const userId = incoming.headers['x-user'];
			if (userId) incoming.user = { userId };
			return true;
		},
	};
	const get = (path: string) =>
		request(app.getHttpServer()).get(`/books/book-1/${path}`);

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [CacheModule.register({ isGlobal: true })],
			controllers: [BooksController],
			providers: [
				{ provide: BooksService, useValue: booksService },
				{
					provide: I_BOOK_READING_PROGRESS_REPOSITORY,
					useValue: { findByBookIds: jest.fn() },
				},
				{
					provide: UserPermissionsService,
					useValue: userPermissionsService,
				},
			],
		})
			.overrideGuard(OptionalAuthGuard)
			.useValue(signInByHeader)
			.compile();
		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		userPermissionsService.getPermissions.mockResolvedValue([]);
		userPermissionsService.getGuestPermissions.mockResolvedValue([
			PermissionsEnum.BOOKS_VIEW,
		]);
	});

	it('should let a user sync offline with a permission that guests do not have', async () => {
		userPermissionsService.getPermissions.mockResolvedValue([
			PermissionsEnum.SYNC_ALL,
		]);

		await get('offline-sync').set('x-user', 'user-1').expect(200);
		await get('offline-sync').expect(403);
	});

	it('should refuse a book to a user who lost the permission, even while guests have it', async () => {
		await get('infos').set('x-user', 'user-1').expect(403);
		await get('infos').expect(200);
	});
});
