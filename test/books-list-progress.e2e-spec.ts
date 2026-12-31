import { INestApplication } from '@nestjs/common';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import { ReadingProgress } from 'src/users/infrastructure/database/entities/reading-progress.entity';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { createE2EApp } from './helpers/e2e-app.helper';

jest.setTimeout(180000);

type ListedBook = {
	id: string;
	readingProgress?: {
		chaptersRead: number;
		lastChapter: { id: string; index: number } | null;
	} | null;
};

// A list shows how far the signed-in reader is in each book (#190).
describe('Reading progress in the book list (e2e)', () => {
	let app: INestApplication;
	let dataSource: DataSource;
	const suffix = uuidv7();
	const [startedId, untouchedId, deletedChapterId] = [
		uuidv7(),
		uuidv7(),
		uuidv7(),
	];
	const bookIds = [startedId, untouchedId, deletedChapterId];
	const chapters = {
		first: uuidv7(),
		firstInEnglish: uuidv7(),
		half: uuidv7(),
		deleted: uuidv7(),
		latestDeleted: uuidv7(),
		progressDeleted: uuidv7(),
	};
	let reader: { token: string; id: string };
	let otherReader: { token: string; id: string };

	const server = () => app.getHttpServer();

	const signUp = async (name: string) => {
		const email = `e2e-list-progress-${name}-${suffix}@example.com`;
		const password = 'ReaderP@ssw0rd!';
		await request(server())
			.post('/api/auth/signup')
			.send({ email, password })
			.expect((res) => expect(res.status).toBeLessThan(300));
		const signin = await request(server())
			.post('/api/auth/signin')
			.set('x-client-platform', 'web')
			.set('x-device-id', `${name}-${suffix}`)
			.send({ email, password });
		const token: string = (signin.body.data ?? signin.body).accessToken;
		const { sub } = JSON.parse(
			Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
		);
		return { token, id: sub as string };
	};

	const list = async (
		token?: string,
		ids: string[] = bookIds,
	): Promise<Map<string, ListedBook>> => {
		const pending = request(server()).get('/api/books').query({ ids });
		if (token) pending.set('Authorization', `Bearer ${token}`);
		const { body } = await pending.expect(200);
		return new Map(body.data.map((book: ListedBook) => [book.id, book]));
	};

	const listByGraphql = async (token?: string) => {
		const pending = request(server())
			.post('/api/graphql')
			.send({
				query: `query ($ids: [ID!]) { books(filter: { ids: $ids }) { data {
					id readingProgress { chaptersRead lastChapter { id index } }
				} } }`,
				variables: { ids: bookIds },
			});
		if (token) pending.set('Authorization', `Bearer ${token}`);
		const { body } = await pending.expect(200);
		expect(body.errors).toBeUndefined();
		return new Map<string, ListedBook>(
			body.data.books.data.map((book: ListedBook) => [book.id, book]),
		);
	};

	const saveProgress = (
		userId: string,
		bookId: string,
		chapterId: string,
		updatedAt: string,
	) =>
		dataSource.query(
			'INSERT INTO reading_progress (id, userId, bookId, chapterId, pageIndex, updatedAt) VALUES (?, ?, ?, ?, 1, ?)',
			[uuidv7(), userId, bookId, chapterId, updatedAt],
		);

	const markRead = (userId: string, chapterId: string) =>
		dataSource.query(
			'INSERT INTO chapters_read (userId, chapterId) VALUES (?, ?)',
			[userId, chapterId],
		);

	beforeAll(async () => {
		app = await createE2EApp();
		dataSource = app.get(DataSource);
		reader = await signUp('reader');
		otherReader = await signUp('other');

		await dataSource
			.getRepository(Book)
			.save(bookIds.map((id) => ({ id, title: `E2E progress ${id}` })));
		await dataSource.getRepository(Chapter).save([
			{
				id: chapters.first,
				index: 1,
				languageCode: 'pt-BR',
				book: { id: startedId },
			},
			{
				id: chapters.firstInEnglish,
				index: 1,
				languageCode: 'en',
				book: { id: startedId },
			},
			{
				id: chapters.half,
				index: 1.5,
				languageCode: 'pt-BR',
				book: { id: startedId },
			},
			{
				id: chapters.latestDeleted,
				index: 3,
				languageCode: 'pt-BR',
				book: { id: startedId },
			},
			{
				id: chapters.progressDeleted,
				index: 4,
				languageCode: 'pt-BR',
				book: { id: startedId },
			},
			{
				id: chapters.deleted,
				index: 1,
				languageCode: 'pt-BR',
				book: { id: deletedChapterId },
			},
		]);

		for (const chapterId of [
			chapters.first,
			chapters.firstInEnglish,
			chapters.half,
			chapters.latestDeleted,
			chapters.deleted,
		]) {
			await markRead(reader.id, chapterId);
		}
		await markRead(otherReader.id, chapters.first);
		await saveProgress(
			reader.id,
			startedId,
			chapters.half,
			'2026-01-02 10:00:00',
		);
		await saveProgress(
			reader.id,
			startedId,
			chapters.first,
			'2026-01-01 10:00:00',
		);
		await saveProgress(
			reader.id,
			deletedChapterId,
			chapters.deleted,
			'2026-01-01 10:00:00',
		);
		// None of these may hide the progress in chapters.half: a later chapter
		// that was deleted, later progress the reader deleted, and progress
		// that names another book.
		await saveProgress(
			reader.id,
			startedId,
			chapters.latestDeleted,
			'2026-01-03 10:00:00',
		);
		await saveProgress(
			reader.id,
			startedId,
			chapters.progressDeleted,
			'2026-01-04 10:00:00',
		);
		await dataSource
			.getRepository(ReadingProgress)
			.softDelete({ chapterId: chapters.progressDeleted });
		await saveProgress(
			reader.id,
			untouchedId,
			chapters.firstInEnglish,
			'2026-01-05 10:00:00',
		);
		await dataSource
			.getRepository(Chapter)
			.softDelete([chapters.deleted, chapters.latestDeleted]);
	});

	afterAll(async () => {
		if (dataSource) {
			await dataSource
				.getRepository(ReadingProgress)
				.delete({ userId: reader.id });
			await dataSource.getRepository(Book).delete(bookIds);
			await dataSource.query('DELETE FROM users WHERE id IN (?, ?)', [
				reader.id,
				otherReader.id,
			]);
		}
		if (app) await app.close();
	});

	const expected = {
		// Chapter 1 was read in two languages and counts once.
		started: {
			chaptersRead: 2,
			lastChapter: expect.objectContaining({
				id: chapters.half,
				index: 1.5,
			}),
		},
		nothing: { chaptersRead: 0, lastChapter: null },
	};

	it.each([
		['REST', list],
		['GraphQL', listByGraphql],
	])(
		'brings the progress of the reader in each book over %s',
		async (_, fetchList) => {
			const books = await fetchList(reader.token);

			expect(books.get(startedId)?.readingProgress).toEqual(
				expected.started,
			);
			expect(books.get(untouchedId)?.readingProgress).toEqual(
				expected.nothing,
			);
			expect(books.get(deletedChapterId)?.readingProgress).toEqual(
				expected.nothing,
			);
		},
	);

	it.each([
		['REST', list],
		['GraphQL', listByGraphql],
	])(
		'keeps the progress of one reader from another over %s',
		async (_, fetchList) => {
			await fetchList(reader.token);

			const books = await fetchList(otherReader.token);

			expect(books.get(startedId)?.readingProgress).toEqual({
				chaptersRead: 1,
				lastChapter: null,
			});
		},
	);

	it('leaves the progress out for visitors', async () => {
		await list(reader.token);

		const restBook = (await list()).get(startedId);
		const graphqlBook = (await listByGraphql()).get(startedId);

		expect(restBook).toBeDefined();
		expect(restBook).not.toHaveProperty('readingProgress');
		expect(graphqlBook?.readingProgress).toBeNull();
	});

	const progressQueries = async (ids: string[]) => {
		const logQuery = jest.spyOn(dataSource.logger, 'logQuery');
		await list(reader.token, ids);
		const queries = logQuery.mock.calls
			.map(([sql]) => sql)
			.filter((sql) => /chapters_read|reading_progress/.test(sql));
		logQuery.mockRestore();
		return queries;
	};

	it('uses the same number of queries for one book and for many', async () => {
		expect(await progressQueries([startedId])).toHaveLength(2);
		expect(await progressQueries(bookIds)).toHaveLength(2);
	});

	it('reads the progress from the master, not from a lagging replica', async () => {
		for (const sql of await progressQueries(bookIds)) {
			// The prefix ProxySQL matches in database/proxy/docker-entrypoint.sh
			expect(sql).toMatch(/^\/\* force_master \*\//);
		}
	});
});
