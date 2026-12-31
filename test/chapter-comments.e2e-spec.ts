import { INestApplication } from '@nestjs/common';
import { ContentType } from 'src/books/domain/enums/content-type.enum';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { createE2EApp } from './helpers/e2e-app.helper';

jest.setTimeout(180000);

describe('Chapter comments (e2e)', () => {
	let app: INestApplication;
	let dataSource: DataSource;
	let author: { token: string; userId: string };
	let other: { token: string; userId: string };
	const bookId = uuidv7();
	const chapterId = uuidv7();
	const comments = `/api/chapters/${chapterId}/comments`;

	const http = () => request(app.getHttpServer());
	const as = (user: { token: string }, pending: request.Test) =>
		pending.set('Authorization', `Bearer ${user.token}`);
	const write = async (content: string) => {
		const response = await as(
			author,
			http().post(comments).send({ content }),
		).expect(201);
		return `${comments}/${response.body.id}`;
	};
	const signUp = async () => {
		const email = `e2e-comments-${uuidv7()}@example.com`;
		const password = 'ReaderP@ssw0rd!';
		await http()
			.post('/api/auth/signup')
			.send({ email, password })
			.expect((res) => expect(res.status).toBeLessThan(300));
		const signin = await http()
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

	beforeAll(async () => {
		app = await createE2EApp();
		dataSource = app.get(DataSource);
		author = await signUp();
		other = await signUp();
		await dataSource
			.getRepository(Book)
			.save({ id: bookId, title: `E2E comments ${bookId}` });
		await dataSource.getRepository(Chapter).save({
			id: chapterId,
			index: 1,
			languageCode: 'en',
			contentType: ContentType.TEXT,
			content: 'text',
			book: { id: bookId },
		});
	});

	afterAll(async () => {
		try {
			await dataSource?.getRepository(Chapter).delete(chapterId);
			await dataSource?.getRepository(Book).delete(bookId);
			// Best effort: other tables may still reference the users.
			await dataSource
				?.query('DELETE FROM users WHERE id IN (?, ?)', [
					author?.userId,
					other?.userId,
				])
				.catch(() => undefined);
		} finally {
			await app?.close();
		}
	});

	it('lets a user with the default role comment, reply, edit and delete', async () => {
		const comment = await write('first');

		await as(
			other,
			http().post(`${comment}/replies`).send({ content: 'reply' }),
		).expect(201);
		const edited = await as(
			author,
			http().patch(comment).send({ content: 'edited' }),
		).expect(200);
		expect(edited.body.content).toBe('edited');
		await as(author, http().delete(comment)).expect(200);
	});

	it('refuses to edit or delete the comment of someone else', async () => {
		const comment = await write('mine');

		await as(
			other,
			http().patch(comment).send({ content: 'taken' }),
		).expect(403);
		await as(other, http().delete(comment)).expect(403);
	});

	it('refuses a comment from a visitor', async () => {
		await http().post(comments).send({ content: 'hi' }).expect(401);
	});
});
