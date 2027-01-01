import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { DataSource } from 'typeorm';
import { TypeOrmStoredFileReferencesAdapter } from './typeorm-stored-file-references.adapter';

const { BOOKS, USERS, PROCESSING } = StorageBucket;

describe('TypeOrmStoredFileReferencesAdapter', () => {
	let stored: Record<string, string[]>;
	let service: TypeOrmStoredFileReferencesAdapter;

	beforeEach(() => {
		stored = {};
		const query = jest.fn(async (sql: string, [value]: unknown[]) => {
			const [, table] = sql.match(/FROM `(\w+)`/) ?? [];
			const values = stored[table] ?? [];
			if (Array.isArray(value) && value.length === 0) {
				throw new Error('MySQL refuses IN ()');
			}
			return Array.isArray(value)
				? values
						.filter((path) =>
							value.includes(path.replace(/^.*\/|\.\w+$/g, '')),
						)
						.map((path) => ({ path }))
				: values
						.map((text, index) => ({
							id: `${index}`.padStart(4, '0'),
							text,
						}))
						.filter(({ id }) => id > (value as string))
						.slice(0, 200);
		});
		service = new TypeOrmStoredFileReferencesAdapter({
			query,
		} as unknown as DataSource);
	});

	it.each([
		['pages', 'ab/1.webp', BOOKS],
		['pages', '/data/ab/1.webp', BOOKS],
		['covers', 'books/ab/1.webp', BOOKS],
		['covers', 'capas/ab/1.webp', BOOKS],
		['covers', '/api/data/books/capas/ab/1.webp', BOOKS],
		['chapters', 'ab/1.webp', BOOKS],
		['collections', 'ab/1.webp', BOOKS],
		['chapter_upgrade_pages', 'ab/1.webp', BOOKS],
		['user_images', 'ab/1.webp', USERS],
	])(
		'encontra a referência de %s gravada como %s',
		async (table, path, bucket) => {
			stored[table] = [path];

			const referenced = await service.findReferenced([
				{ bucket, key: 'ab/1.webp' },
				{ bucket, key: 'ab/2.webp' },
			]);

			expect([...referenced]).toEqual([`${bucket}/ab/1.webp`]);
		},
	);

	// Every old file of a batch may be mentioned in a text.
	it('não consulta o banco sem arquivos para procurar', async () => {
		expect((await service.findReferenced([])).size).toBe(0);
	});

	it('não confunde o mesmo nome em outro bucket', async () => {
		stored.user_images = ['ab/1.webp'];

		const referenced = await service.findReferenced([
			{ bucket: BOOKS, key: 'ab/1.webp' },
		]);

		expect(referenced.size).toBe(0);
	});

	it.each(['processing/ab/1.jpg', 'ab/1.webp'])(
		'protege a fonte em processamento quando a linha guarda %s',
		async (path) => {
			stored.pages = [path];

			const referenced = await service.findReferenced([
				{ bucket: PROCESSING, key: 'ab/1.jpg' },
			]);

			expect([...referenced]).toEqual(['processing/ab/1.jpg']);
		},
	);

	// The source is deleted once it is processed: these are the only copies.
	it('protege as partes e os tamanhos menores quando a linha ainda guarda a fonte', async () => {
		stored.pages = ['processing/ab/1.jpg'];
		const keys = ['ab/1_part1.webp', 'ab/1_part12.webp', 'ab/1_w320.webp'];

		const referenced = await service.findReferenced(
			[...keys, 'ab/2_part1.webp', 'cd/1_part1.webp'].map((key) => ({
				bucket: BOOKS,
				key,
			})),
		);

		expect([...referenced]).toEqual(keys.map((key) => `books/${key}`));
	});

	it('não protege a parte que uma linha já processada deixou de usar', async () => {
		stored.pages = ['ab/1.webp'];

		const referenced = await service.findReferenced([
			{ bucket: BOOKS, key: 'ab/1_part2.webp' },
		]);

		expect(referenced.size).toBe(0);
	});

	it('protege o arquivo final quando um texto ainda guarda a fonte', async () => {
		stored.user_book_customizations = [
			'https://files.site/processing/ab/1.jpg',
		];

		expect([...(await service.findKeysInTexts())]).toContain('ab/1.webp');
	});

	it('protege o arquivo final quando a linha ainda guarda a fonte', async () => {
		stored.collections = ['processing/ab/1.jpg'];

		const referenced = await service.findReferenced([
			{ bucket: BOOKS, key: 'ab/1.webp' },
		]);

		expect([...referenced]).toEqual(['books/ab/1.webp']);
	});

	it.each([
		'covers',
		'chapters',
		'chapter_comments',
		'collections',
		'user_book_customizations',
	])('lê as chaves dos textos e das URLs de %s', async (table) => {
		stored[table] = ['https://files.site/books/ab/1.webp'];

		expect([...(await service.findKeysInTexts())]).toEqual(['ab/1.webp']);
	});

	// Every image of the texts that are not read would become an orphan.
	it('lê os textos além do primeiro lote', async () => {
		stored.chapters = Array.from(
			{ length: 450 },
			(_, index) => `<img src="/books/ab/${index}.webp">`,
		);

		expect((await service.findKeysInTexts()).size).toBe(450);
	});

	it('lê as chaves dentro de variantes e de textos', async () => {
		stored.covers = ['[{"path": "ab/1_320.webp", "width": 320}]'];
		stored.chapters = [
			'<img src="https://cdn.site/api/data/books/cd/019f-aa_part2.webp">',
		];

		expect([...(await service.findKeysInTexts())]).toEqual([
			'ab/1_320.webp',
			'cd/019f-aa_part2.webp',
		]);
	});
});
