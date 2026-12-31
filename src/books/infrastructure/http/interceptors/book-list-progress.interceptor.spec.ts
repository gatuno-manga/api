import { I_BOOK_READING_PROGRESS_REPOSITORY } from '@books/application/ports/book-reading-progress-repository.interface';
import { BooksService } from '@books/application/services/books.service';
import { BooksController } from '@books/infrastructure/http/controllers/books.controller';
import { CacheModule, CacheTTL } from '@nestjs/cache-manager';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OptionalAuthGuard } from 'src/auth/infrastructure/framework/optional-auth.guard';
import { UserAwareCacheInterceptor } from 'src/common/interceptors/user-aware-cache.interceptor';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import request from 'supertest';

describe('BookListProgressInterceptor (GET /books)', () => {
	let app: INestApplication;
	const getAllBooks = jest.fn();
	const findByBookIds = jest.fn();
	const chaptersRead: Record<string, number> = {};

	// Signs the request in as the user named by the x-user header.
	const signInByHeader = {
		canActivate: (context: ExecutionContext) => {
			const incoming = context.switchToHttp().getRequest();
			const userId = incoming.headers['x-user'];
			if (userId) {
				incoming.user = { userId, maxWeightSensitiveContent: 0 };
			}
			return true;
		},
	};

	const listAs = async (userId?: string) => {
		const pending = request(app.getHttpServer()).get('/books');
		if (userId) pending.set('x-user', userId);
		return (await pending.expect(200)).body;
	};

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [CacheModule.register({ isGlobal: true })],
			controllers: [BooksController],
			providers: [
				UserAwareCacheInterceptor,
				{ provide: BooksService, useValue: { getAllBooks } },
				{
					provide: I_BOOK_READING_PROGRESS_REPOSITORY,
					useValue: { findByBookIds },
				},
			],
		})
			.overrideGuard(PermissionsGuard)
			.useValue({ canActivate: () => true })
			.overrideGuard(OptionalAuthGuard)
			.useValue(signInByHeader)
			.compile();

		// Keeps the list cached for the whole test.
		CacheTTL(60_000)(BooksController.prototype.getAllBooks);
		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		jest.clearAllMocks();
		getAllBooks.mockResolvedValue({
			data: [{ id: 'b1' }, { id: 'b2' }],
			metadata: { total: 2 },
		});
		findByBookIds.mockImplementation(
			async (userId: string, bookIds: string[]) =>
				new Map(
					bookIds.map((id) => [
						id,
						{
							chaptersRead: chaptersRead[`${userId}:${id}`] ?? 0,
							lastChapter: null,
						},
					]),
				),
		);
	});

	it('shows a reader what they just read, even when the list comes from the cache', async () => {
		await listAs('reader-1');
		chaptersRead['reader-1:b1'] = 5;

		const body = await listAs('reader-1');

		expect(getAllBooks).toHaveBeenCalledTimes(1);
		expect(body.data[0].readingProgress.chaptersRead).toBe(5);
		expect(body.data[1].readingProgress.chaptersRead).toBe(0);
		expect(body.metadata).toEqual({ total: 2 });
	});

	it('never shows a reader the progress of another', async () => {
		chaptersRead['reader-2:b1'] = 1;
		chaptersRead['reader-3:b1'] = 9;

		const [second, third] = [
			await listAs('reader-2'),
			await listAs('reader-3'),
		];

		expect(second.data[0].readingProgress.chaptersRead).toBe(1);
		expect(third.data[0].readingProgress.chaptersRead).toBe(9);
	});

	it('gives visitors the list unchanged, without looking progress up', async () => {
		const body = await listAs();

		expect(body).toEqual({
			data: [{ id: 'b1' }, { id: 'b2' }],
			metadata: { total: 2 },
		});
		expect(findByBookIds).not.toHaveBeenCalled();
	});

	it('looks the whole page up at once', async () => {
		await listAs('reader-4');

		expect(findByBookIds).toHaveBeenCalledTimes(1);
		expect(findByBookIds).toHaveBeenCalledWith('reader-4', ['b1', 'b2']);
	});
});
