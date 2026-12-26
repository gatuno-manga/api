import { INestApplication } from '@nestjs/common';
import { ContentType } from 'src/books/domain/enums/content-type.enum';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { createE2EApp } from './helpers/e2e-app.helper';

jest.setTimeout(180000);

// A long book must be readable past its first page: every chapter comes
// exactly once, including chapters that share an index across languages.
describe('Chapter list cursor pagination (e2e)', () => {
	let app: INestApplication;
	let dataSource: DataSource;
	const bookId = uuidv7();
	// 125 indices in two languages, some of them fractional.
	const chapters = Array.from({ length: 250 }, (_, position) => ({
		id: uuidv7(),
		index: Math.floor(position / 2) + 1.1,
		languageCode: position % 2 === 0 ? 'en' : 'pt-BR',
		contentType: ContentType.TEXT,
		content: 'text',
		book: { id: bookId },
	}));
	const ids = chapters.map((chapter) => chapter.id);

	type ChapterPage = {
		data: Array<{ id: string; index: number }>;
		nextCursor: string | null;
		hasNextPage: boolean;
	};

	const getChapters = (query: Record<string, string>) => {
		const search = new URLSearchParams(query).toString();
		return request(app.getHttpServer()).get(
			`/api/books/${bookId}/chapters?${search}`,
		);
	};

	const walk = async (query: Record<string, string>) => {
		const pages: ChapterPage[] = [];
		let cursor: string | null = null;
		do {
			const response = await getChapters({
				...query,
				...(cursor && { cursor }),
			});
			expect(response.status).toBe(200);
			const page: ChapterPage = response.body;
			pages.push(page);
			cursor = page.nextCursor;
		} while (cursor && pages.length < 10);
		return pages;
	};

	beforeAll(async () => {
		app = await createE2EApp();
		dataSource = app.get(DataSource);
		await dataSource
			.getRepository(Book)
			.save({ id: bookId, title: `E2E chapter cursor ${bookId}` });
		await dataSource.getRepository(Chapter).save(chapters);
	});

	afterAll(async () => {
		try {
			await dataSource?.getRepository(Chapter).delete(ids);
			await dataSource?.getRepository(Book).delete(bookId);
		} finally {
			await app?.close();
		}
	});

	it.each(['ASC', 'DESC'])(
		'should serve 250 chapters once in three pages (%s)',
		async (order) => {
			const pages = await walk({ limit: '100', order });

			expect(pages.map((page) => page.hasNextPage)).toEqual([
				true,
				true,
				false,
			]);
			const served = pages.flatMap((page) => page.data);
			expect(served).toHaveLength(250);
			expect(new Set(served.map((chapter) => chapter.id))).toEqual(
				new Set(ids),
			);
			const indices = served.map((chapter) => chapter.index);
			const sorted = [...indices].sort((a, b) => a - b);
			expect(indices).toEqual(
				order === 'ASC' ? sorted : sorted.reverse(),
			);
		},
	);

	// An odd page size ends pages between two languages of one index.
	it('should keep both languages of an index split across pages', async () => {
		const pages = await walk({ limit: '99' });

		const served = pages.flatMap((page) =>
			page.data.map((chapter) => chapter.id),
		);
		expect(served).toHaveLength(250);
		expect(new Set(served)).toEqual(new Set(ids));
	});

	it('should answer 400 to a cursor it cannot continue', async () => {
		const first = await getChapters({ limit: '10' });
		const { nextCursor } = first.body;

		const otherOrder = await getChapters({
			cursor: nextCursor,
			order: 'DESC',
		});
		const oldForm = await getChapters({ cursor: 'MTAw' });

		expect(otherOrder.status).toBe(400);
		expect(oldForm.status).toBe(400);
	});

	it('should page through GraphQL and reject a bad cursor there', async () => {
		const query = `query ($id: ID!, $cursor: String) {
			book(id: $id) {
				chapters(filter: { limit: 100, languageCode: "en", cursor: $cursor }) {
					data { id }
					nextCursor
					hasNextPage
				}
			}
		}`;
		const post = (cursor?: string | null) =>
			request(app.getHttpServer())
				.post('/api/graphql')
				.send({ query, variables: { id: bookId, cursor } });

		const first = (await post()).body.data.book.chapters;
		const second = (await post(first.nextCursor)).body.data.book.chapters;
		const rejected = await post('MTAw');

		expect([first.hasNextPage, second.hasNextPage]).toEqual([true, false]);
		expect([first.data.length, second.data.length]).toEqual([100, 25]);
		expect(rejected.body.errors[0].message).toContain('Invalid cursor');
	});
});
