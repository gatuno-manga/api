import { INestApplication } from '@nestjs/common';
import { ContentType } from 'src/books/domain/enums/content-type.enum';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import { SensitiveContent } from 'src/books/infrastructure/database/entities/sensitive-content.entity';
import { AccessPolicyEffectEnum } from 'src/users/domain/enums/access-policy-effect.enum';
import { AccessPolicyScopeEnum } from 'src/users/domain/enums/access-policy-scope.enum';
import { AccessPolicy } from 'src/users/infrastructure/database/entities/access-policy.entity';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { createE2EApp } from './helpers/e2e-app.helper';

jest.setTimeout(180000);

// A book a reader may not open must not be readable through its chapters.
describe('Access to chapters of a restricted book (e2e)', () => {
	let app: INestApplication;
	let dataSource: DataSource;
	let reader: { token: string; userId: string };
	let granted: { token: string; userId: string };
	const sensitiveContentId = uuidv7();
	const openBook = { id: uuidv7(), chapterId: uuidv7() };
	const restrictedBook = { id: uuidv7(), chapterId: uuidv7() };

	const signUp = async () => {
		const email = `e2e-chapter-access-${uuidv7()}@example.com`;
		const password = 'ReaderP@ssw0rd!';
		await request(app.getHttpServer())
			.post('/api/auth/signup')
			.send({ email, password })
			.expect((res) => expect(res.status).toBeLessThan(300));
		const signin = await request(app.getHttpServer())
			.post('/api/auth/signin')
			.set('x-client-platform', 'web')
			.set('x-device-id', `reader-${uuidv7()}`)
			.send({ email, password });
		const token: string = (signin.body.data ?? signin.body).accessToken;
		const userId: string = JSON.parse(
			Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
		).sub;
		return { token, userId };
	};

	const send = (pending: request.Test, token?: string) =>
		token ? pending.set('Authorization', `Bearer ${token}`) : pending;
	const get = (path: string, token?: string) =>
		send(request(app.getHttpServer()).get(`/api${path}`), token);
	const batch = async (token?: string) => {
		const response = await send(
			request(app.getHttpServer())
				.post('/api/chapters/batch/data')
				.send([openBook.chapterId, restrictedBook.chapterId]),
			token,
		);
		return response.body.map(({ id }: { id: string }) => id);
	};
	const graphqlChapter = async (id: string, token?: string) =>
		(
			await send(
				request(app.getHttpServer()).post('/api/graphql').send({
					query: 'query ($id: ID!) { chapter(id: $id) { id } }',
					variables: { id },
				}),
				token,
			)
		).body;

	beforeAll(async () => {
		app = await createE2EApp();
		dataSource = app.get(DataSource);
		reader = await signUp();
		granted = await signUp();

		await dataSource.getRepository(SensitiveContent).save({
			id: sensitiveContentId,
			name: `e2e-${sensitiveContentId}`,
			weight: 18,
		});
		await dataSource.getRepository(Book).save([
			{ id: openBook.id, title: `E2E open ${openBook.id}` },
			{
				id: restrictedBook.id,
				title: `E2E restricted ${restrictedBook.id}`,
				sensitiveContent: [{ id: sensitiveContentId }],
			},
		]);
		await dataSource.getRepository(Chapter).save(
			[openBook, restrictedBook].map(({ id, chapterId }) => ({
				id: chapterId,
				index: 1,
				languageCode: 'en',
				contentType: ContentType.TEXT,
				content: 'text',
				book: { id },
			})),
		);
		await dataSource.getRepository(AccessPolicy).save({
			effect: AccessPolicyEffectEnum.ALLOW,
			scope: AccessPolicyScopeEnum.BOOK,
			targetUserId: granted.userId,
			bookId: restrictedBook.id,
		});
	});

	afterAll(async () => {
		try {
			await dataSource
				?.getRepository(AccessPolicy)
				.delete({ bookId: restrictedBook.id });
			await dataSource
				?.getRepository(Chapter)
				.delete([openBook.chapterId, restrictedBook.chapterId]);
			await dataSource
				?.getRepository(Book)
				.delete([openBook.id, restrictedBook.id]);
			await dataSource
				?.getRepository(SensitiveContent)
				.delete(sensitiveContentId);
			// Best effort: other tables may still reference the users.
			await dataSource
				?.query('DELETE FROM users WHERE id IN (?, ?)', [
					reader?.userId,
					granted?.userId,
				])
				.catch(() => undefined);
		} finally {
			await app?.close();
		}
	});

	it('refuses its chapter to a visitor and to a user below its limit', async () => {
		const path = `/chapters/${restrictedBook.chapterId}`;

		await get(path).expect(403);
		await get(path, reader.token).expect(403);
		await get(`/chapters/${openBook.chapterId}`).expect(200);
	});

	it('serves its chapter to a user who was granted the book', async () => {
		const response = await get(
			`/chapters/${restrictedBook.chapterId}`,
			granted.token,
		);

		expect(response.status).toBe(200);
		expect(response.body.id).toBe(restrictedBook.chapterId);
	});

	it('leaves its chapters out of a batch', async () => {
		expect(await batch()).toEqual([openBook.chapterId]);
		expect(await batch(reader.token)).toEqual([openBook.chapterId]);
		expect((await batch(granted.token)).sort()).toEqual(
			[openBook.chapterId, restrictedBook.chapterId].sort(),
		);
	});

	it('refuses its chapter through GraphQL', async () => {
		const refused = await graphqlChapter(
			restrictedBook.chapterId,
			reader.token,
		);
		const served = await graphqlChapter(
			restrictedBook.chapterId,
			granted.token,
		);

		expect(refused.errors).toHaveLength(1);
		expect(refused.data?.chapter ?? null).toBeNull();
		expect(served.data.chapter.id).toBe(restrictedBook.chapterId);
	});

	it('refuses its offline sync, and syncs it to a user who was granted the book', async () => {
		const path = `/books/${restrictedBook.id}/offline-sync`;

		await get(path, reader.token).expect(403);
		const response = await get(path, granted.token);

		expect(response.status).toBe(200);
		expect(response.body.map(({ id }: { id: string }) => id)).toEqual([
			restrictedBook.chapterId,
		]);
	});

	it('refuses to download it, whole or by chapter', async () => {
		const chapter = `/chapters/${restrictedBook.chapterId}/download`;
		const book = `/books/${restrictedBook.id}/download`;

		await get(chapter, reader.token).expect(403);
		await get(book, reader.token).expect(403);
		await send(
			request(app.getHttpServer()).post(`/api${book}`).send({}),
			reader.token,
		).expect(403);
		// Its chapter has no pages, which is only found out after the check.
		await get(chapter, granted.token).expect(404);
		await get(book, granted.token).expect(404);
	});
});
