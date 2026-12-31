import { INestApplication } from '@nestjs/common';
import { ContentType } from 'src/books/domain/enums/content-type.enum';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import { ReadingProgress } from 'src/users/infrastructure/database/entities/reading-progress.entity';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { createE2EApp } from './helpers/e2e-app.helper';

jest.setTimeout(180000);

// The server stamp orders reading progress (#178), so it has to be right in
// the database itself, not only in the mocks.
describe('Reading progress stamp (e2e)', () => {
	let app: INestApplication;
	let dataSource: DataSource;
	let token: string;
	let userId: string;
	const bookId = uuidv7();
	const chapterIds = Array.from({ length: 10 }, () => uuidv7());
	const [growId, pullId, raceId, deleteId] = chapterIds;
	const fitIds = chapterIds.slice(4, 7);
	const hiddenIds = chapterIds.slice(7, 9);
	const erasedId = chapterIds[9];
	const deletedBookId = uuidv7();
	const orphanId = uuidv7();

	const server = () => app.getHttpServer();
	const auth = (req: request.Test) =>
		req.set('Authorization', `Bearer ${token}`);
	// Sync routes answer a plain body, the others an envelope.
	const body = (res: request.Response): any =>
		res.body.results || res.body.cursors ? res.body : res.body.data;

	const push = async (
		chapterId: string,
		pageIndex: number,
		baseUpdatedAt?: string,
	) => {
		const response = await auth(
			request(server()).post('/api/sync/push'),
		).send({
			readingProgress: [{ chapterId, bookId, pageIndex, baseUpdatedAt }],
		});
		expect(response.status).toBe(201);
		return body(response).results.readingProgress[0];
	};
	const pull = async (lastSyncAt?: string) => {
		const response = await auth(
			request(server())
				.get('/api/sync/pull')
				.query(lastSyncAt ? { lastSyncAt } : {}),
		);
		expect(response.status).toBe(200);
		const { data, cursors } = body(response);
		return {
			ids: data.readingProgress.map(
				(row: { chapterId: string }) => row.chapterId,
			) as string[],
			cursor: cursors.readingProgress as string,
		};
	};
	const storedStamp = async (chapterId: string) => {
		const runner = dataSource.createQueryRunner('master');
		try {
			const row = await runner.manager.findOneOrFail(ReadingProgress, {
				where: { userId, chapterId },
				withDeleted: true,
			});
			return row.updatedAt.getTime();
		} finally {
			await runner.release();
		}
	};
	const time = (stamp: string) => new Date(stamp).getTime();

	beforeAll(async () => {
		app = await createE2EApp();
		dataSource = app.get(DataSource);

		const email = `e2e-progress-stamp-${uuidv7()}@example.com`;
		const password = 'ReaderP@ssw0rd!';
		await request(server())
			.post('/api/auth/signup')
			.send({ email, password })
			.expect((res) => expect(res.status).toBeLessThan(300));
		const signin = await request(server())
			.post('/api/auth/signin')
			.set('x-client-platform', 'web')
			.set('x-device-id', `reader-${uuidv7()}`)
			.send({ email, password });
		token = (signin.body.data ?? signin.body).accessToken;
		userId = JSON.parse(
			Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
		).sub;

		await dataSource
			.getRepository(Book)
			.save({ id: bookId, title: `E2E progress stamp ${bookId}` });
		await dataSource.getRepository(Chapter).save(
			chapterIds.map((id, index) => ({
				id,
				index: index + 1,
				languageCode: 'en',
				contentType: ContentType.TEXT,
				content: 'text',
				book: { id: bookId },
			})),
		);
		// Deleting a book only soft-deletes it: its chapter stays behind.
		await dataSource
			.getRepository(Book)
			.save({ id: deletedBookId, title: `E2E deleted ${deletedBookId}` });
		await dataSource.getRepository(Chapter).save({
			id: orphanId,
			index: 1,
			languageCode: 'en',
			contentType: ContentType.TEXT,
			content: 'text',
			book: { id: deletedBookId },
		});
		await dataSource.getRepository(Book).softDelete(deletedBookId);
	});

	afterAll(async () => {
		try {
			// reading_progress rows go with the user (ON DELETE CASCADE).
			if (userId) {
				await dataSource
					?.query('DELETE FROM users WHERE id = ?', [userId])
					.catch(() => undefined);
			}
			await dataSource
				?.getRepository(Chapter)
				.delete([...chapterIds, orphanId]);
			await dataSource
				?.getRepository(Book)
				.delete([bookId, deletedBookId]);
		} finally {
			await app?.close();
		}
	});

	it('grows on insert and on quick updates, and is what the client received', async () => {
		const stamps: number[] = [];
		let base: string | undefined;

		for (const pageIndex of [1, 2, 3]) {
			const result = await push(growId, pageIndex, base);
			expect(result.status).toBe('accepted');
			base = result.progress.updatedAt as string;
			expect(await storedStamp(growId)).toBe(time(base));
			stamps.push(time(base));
		}

		expect(stamps[1]).toBeGreaterThan(stamps[0]);
		expect(stamps[2]).toBeGreaterThan(stamps[1]);
	});

	it('returns with the cursor a row written right after the previous pull', async () => {
		const first = await push(pullId, 1);
		const before = await pull();
		await push(pullId, 2, first.progress.updatedAt);

		const after = await pull(before.cursor);

		expect(after.ids).toContain(pullId);
		expect(time(after.cursor)).toBeGreaterThan(time(before.cursor));
	});

	it('accepts only one of two pushes with the same base', async () => {
		const first = await push(raceId, 1);

		const results = await Promise.all([
			push(raceId, 2, first.progress.updatedAt),
			push(raceId, 3, first.progress.updatedAt),
		]);

		expect(results.map((result) => result.status).sort()).toEqual([
			'accepted',
			'conflict',
		]);
	});

	it('grows on soft delete and on restore, which lists the row again', async () => {
		const first = await push(deleteId, 1);

		const deleted = await auth(
			request(server()).delete(
				`/api/users/me/reading-progress/chapter/${deleteId}`,
			),
		);
		const [deletedRow] = deleted.body.data;
		expect(time(deletedRow.updatedAt)).toBeGreaterThan(
			time(first.progress.updatedAt),
		);
		expect(await storedStamp(deleteId)).toBe(time(deletedRow.updatedAt));

		const restored = await auth(
			request(server()).post('/api/users/me/reading-progress'),
		).send({
			chapterId: deleteId,
			bookId,
			pageIndex: 1,
			baseUpdatedAt: deletedRow.updatedAt,
		});

		expect(restored.status).toBe(200);
		expect(time(restored.body.data.updatedAt)).toBeGreaterThan(
			time(deletedRow.updatedAt),
		);
		const all = await auth(
			request(server()).get('/api/users/me/reading-progress'),
		);
		expect(
			all.body.data.map((row: { chapterId: string }) => row.chapterId),
		).toContain(deleteId);
	});

	it('stores the rows around one whose page does not fit the column', async () => {
		const [first, tooLarge, last] = fitIds;

		const response = await auth(
			request(server()).post('/api/sync/push'),
		).send({
			readingProgress: [
				{ chapterId: first, bookId, pageIndex: 1 },
				{ chapterId: tooLarge, bookId, pageIndex: 3_000_000_000 },
				{ chapterId: last, bookId, pageIndex: 1 },
			],
		});

		expect(response.status).toBe(201);
		expect(
			body(response).results.readingProgress.map(
				(row: { status: string }) => row.status,
			),
		).toEqual(['accepted', 'rejected', 'accepted']);
	});

	it('gives back the server row of a chapter whose pushed row was rejected', async () => {
		const [changedElsewhere, valid] = hiddenIds;
		const { cursor } = await pull();
		await push(changedElsewhere, 7);

		const response = await auth(
			request(server()).post('/api/users/me/reading-progress/sync'),
		).send({
			lastSyncAt: cursor,
			progress: [
				{ chapterId: changedElsewhere, bookId, pageIndex: -1 },
				{ chapterId: valid, bookId, pageIndex: 1 },
			],
		});

		const { synced, results } = body(response);
		expect(results[0].status).toBe('rejected');
		expect(synced).toContainEqual(
			expect.objectContaining({
				chapterId: changedElsewhere,
				pageIndex: 7,
			}),
		);
	});

	it('brings a delete to a full sync that sends no progress', async () => {
		const { progress } = await push(erasedId, 1);

		await auth(
			request(server()).delete(
				`/api/users/me/reading-progress/chapter/${erasedId}`,
			),
		);
		const response = await auth(request(server()).post('/api/sync')).send({
			lastSyncAt: progress.updatedAt,
		});

		expect(response.status).toBe(201);
		expect(response.body.readingProgress.synced).toContainEqual(
			expect.objectContaining({ chapterId: erasedId, deleted: true }),
		);
	});

	it('rejects only the row of a deleted book, and 404s its single save', async () => {
		const orphan = {
			chapterId: orphanId,
			bookId: deletedBookId,
			pageIndex: 1,
		};

		const single = await auth(
			request(server()).post('/api/users/me/reading-progress'),
		).send(orphan);
		const mixed = await auth(request(server()).post('/api/sync/push')).send(
			{
				readingProgress: [
					orphan,
					{ ...orphan, chapterId: raceId, bookId },
				],
			},
		);

		expect(single.status).toBe(404);
		expect(mixed.status).toBe(201);
		const [rejected, other] = body(mixed).results.readingProgress;
		expect(rejected).toMatchObject({
			status: 'rejected',
			reason: 'chapter_not_found',
		});
		expect(other.status).not.toBe('rejected');
	});
});
