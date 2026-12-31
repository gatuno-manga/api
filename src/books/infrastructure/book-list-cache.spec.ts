import { AuthorsService } from '@books/application/services/authors.service';
import { BookDataLoaderService } from '@books/application/services/book-dataloader.service';
import { BooksService } from '@books/application/services/books.service';
import { ChapterCommentsService } from '@books/application/services/chapter-comments.service';
import { ChapterService } from '@books/application/services/chapter.service';
import { TagsService } from '@books/application/services/tags.service';
import { BookResolver } from '@books/infrastructure/graphql/resolvers/book.resolver';
import { BooksController } from '@books/infrastructure/http/controllers/books.controller';
import { BookListProgressInterceptor } from '@books/infrastructure/http/interceptors/book-list-progress.interceptor';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { CacheModule } from '@nestjs/cache-manager';
import { INestApplication } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { Keyv } from 'cacheable';
import { OptionalAuthGuard } from 'src/auth/infrastructure/framework/optional-auth.guard';
import { OptionalGqlJwtAuthGuard } from 'src/auth/infrastructure/framework/optional-gql-jwt-auth.guard';
import { PageDto } from 'src/common/pagination/page.dto';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import request from 'supertest';

const UPDATED_AT = '2026-01-02T03:04:05.000Z';

/** Keeps entries as JSON, as Redis does; the in-memory store would keep dates. */
class JsonStore extends Map<string, string> {
	get(key: string) {
		const entry = super.get(key);
		return entry && JSON.parse(entry);
	}

	set(key: string, value: unknown) {
		return super.set(key, JSON.stringify(value));
	}
}

const allow = { canActivate: () => true };

describe('Book list cache', () => {
	let app: INestApplication;
	const getAllBooks = jest.fn();
	const start = Date.now();
	let now: jest.SpyInstance;

	const listByRest = async () =>
		(await request(app.getHttpServer()).get('/books').expect(200)).body
			.data;

	const listByGraphQL = async () => {
		const { body } = await request(app.getHttpServer())
			.post('/graphql')
			.send({ query: '{ books { data { id updatedAt } } }' });
		expect(body.errors).toBeUndefined();
		return body.data.books.data;
	};

	beforeEach(async () => {
		getAllBooks.mockReset().mockImplementation(async () =>
			Object.assign(new PageDto([], undefined as never), {
				data: [{ id: 'b1', updatedAt: new Date(UPDATED_AT) }],
				metadata: { total: 1, page: 1, lastPage: 1 },
			}),
		);
		const unused = [
			ChapterService,
			ChapterCommentsService,
			AuthorsService,
			TagsService,
			BookDataLoaderService,
			MediaUrlService,
		].map((provide) => ({ provide, useValue: {} }));

		const moduleRef = await Test.createTestingModule({
			imports: [
				CacheModule.register({
					isGlobal: true,
					stores: [new Keyv({ store: new JsonStore() })],
				}),
				GraphQLModule.forRoot<ApolloDriverConfig>({
					driver: ApolloDriver,
					autoSchemaFile: true,
				}),
			],
			controllers: [BooksController],
			providers: [
				BookResolver,
				{ provide: BooksService, useValue: { getAllBooks } },
				...unused,
			],
		})
			.overrideGuard(PermissionsGuard)
			.useValue(allow)
			.overrideGuard(OptionalAuthGuard)
			.useValue(allow)
			.overrideGuard(OptionalGqlJwtAuthGuard)
			.useValue(allow)
			.overrideInterceptor(BookListProgressInterceptor)
			.useValue({
				intercept: (_: unknown, next: { handle: () => unknown }) =>
					next.handle(),
			})
			.compile();
		app = moduleRef.createNestApplication();
		await app.init();
		now = jest.spyOn(Date, 'now').mockReturnValue(start);
	});

	afterEach(async () => {
		now.mockRestore();
		await app.close();
	});

	it.each([
		['REST', listByRest],
		['GraphQL', listByGraphQL],
	])(
		'serves the %s list from the cache for three minutes, dates included',
		async (_, list) => {
			const fresh = await list();
			expect(fresh).toEqual([{ id: 'b1', updatedAt: UPDATED_AT }]);

			now.mockReturnValue(start + 179_000);
			expect(await list()).toEqual(fresh);
			expect(getAllBooks).toHaveBeenCalledTimes(1);

			now.mockReturnValue(start + 181_000);
			await list();
			expect(getAllBooks).toHaveBeenCalledTimes(2);
		},
	);
});
