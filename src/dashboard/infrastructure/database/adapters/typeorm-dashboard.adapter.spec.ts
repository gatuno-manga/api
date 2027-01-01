import { SensitiveContentFilter } from '@/dashboard/application/dto/dashboard-filter.dto';
import { Author } from '@books/infrastructure/database/entities/author.entity';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { SensitiveContent } from '@books/infrastructure/database/entities/sensitive-content.entity';
import { Tag } from '@books/infrastructure/database/entities/tags.entity';
import { User } from '@users/infrastructure/database/entities/user.entity';
import { DataSource, Repository, SelectQueryBuilder } from 'typeorm';
import { TypeOrmDashboardAdapter } from './typeorm-dashboard.adapter';

describe('TypeOrmDashboardAdapter', () => {
	let adapter: TypeOrmDashboardAdapter;
	let sentQueries: string[];

	const rowsOf = (sql: string): unknown[] => {
		if (sql.includes('GROUP BY `book`.`scrapingStatus`')) {
			return [
				{ status: 'ready', count: '7' },
				{ status: 'error', count: '2' },
			];
		}
		if (sql.includes('GROUP BY `chapter`.`scrapingStatus`')) {
			return [
				{ status: 'ready', count: '40' },
				{ status: null, count: '5' },
			];
		}
		return [];
	};

	const pagesQuery = () =>
		sentQueries.find((sql) => sql.includes('FROM `pages`'));

	beforeAll(async () => {
		// Never connected: only builds the SQL.
		const dataSource = new DataSource({
			type: 'mysql',
			database: 'gatuno',
			entities: [`${__dirname}/../../../../**/*.entity.ts`],
		});
		await (
			dataSource as unknown as { buildMetadatas(): Promise<void> }
		).buildMetadatas();
		adapter = new TypeOrmDashboardAdapter(
			dataSource.getRepository(Book),
			dataSource.getRepository(Chapter),
			dataSource.getRepository(User),
			dataSource.getRepository(Page),
			dataSource.getRepository(Tag),
			dataSource.getRepository(Author),
			dataSource.getRepository(SensitiveContent),
		);
	});

	beforeEach(() => {
		sentQueries = [];
		jest.spyOn(Repository.prototype, 'count').mockResolvedValue(3);
		jest.spyOn(
			SelectQueryBuilder.prototype,
			'getRawMany',
		).mockImplementation(async function (this: SelectQueryBuilder<Book>) {
			const sql = this.getQuery();
			sentQueries.push(sql);
			return rowsOf(sql);
		});
		jest.spyOn(
			SelectQueryBuilder.prototype,
			'getRawOne',
		).mockImplementation(async function (this: SelectQueryBuilder<Book>) {
			sentQueries.push(this.getQuery());
			return { count: '900' };
		});
	});

	afterEach(() => jest.restoreAllMocks());

	it('should total books and chapters over every status, including chapters that have none', async () => {
		const { counts, status } = await adapter.getOverviewStats();

		expect(counts.books).toBe(9);
		expect(counts.chapters).toBe(45);
		expect(status.chapters).toContainEqual({ status: 'UNKNOWN', count: 5 });
	});

	it('should count pages without DISTINCT, which takes too long on millions of pages', async () => {
		const { counts } = await adapter.getOverviewStats();

		expect(counts.pages).toBe(900);
		expect(pagesQuery()).toContain('SELECT COUNT(*) AS `count`');
	});

	it('should leave out the pages of deleted chapters and books', async () => {
		await adapter.getOverviewStats();

		for (const alias of ['page', 'chapter', 'book']) {
			expect(pagesQuery()).toContain(
				`\`${alias}\`.\`deletedAt\` IS NULL`,
			);
		}
	});

	it.each([
		[SensitiveContentFilter.EXCLUDE, /WHERE.* NOT EXISTS \(/],
		[SensitiveContentFilter.ONLY, /WHERE(?!.*NOT EXISTS).* EXISTS \(/],
	])(
		'should apply the "%s" sensitive content filter to every book statistic',
		async (sensitiveContent, condition) => {
			await adapter.getOverviewStats({ sensitiveContent });

			expect(sentQueries).toHaveLength(5);
			for (const sql of sentQueries) expect(sql).toMatch(condition);
		},
	);

	it('should count as "safe" the books in no sensitive category', async () => {
		await adapter.getOverviewStats();

		expect(sentQueries.find((sql) => sql.includes("'safe'"))).toMatch(
			/LEFT JOIN .* LEFT JOIN `sensitive_content` `sc`/,
		);
	});

	it.each([
		[['gore'], /EXISTS \(.*`?sc`?\.`?name`? IN/, /NOT EXISTS/],
		[['safe'], /NOT EXISTS \(/, / OR /],
	])(
		'should count the top tags only over the books in %j',
		async (sensitiveContent, expected, unexpected) => {
			await adapter.getTopTags(sensitiveContent);

			expect(sentQueries).toHaveLength(1);
			expect(sentQueries[0]).toMatch(expected);
			expect(sentQueries[0]).not.toMatch(unexpected);
		},
	);

	it('should add the safe books to the ones of the chosen categories', async () => {
		await adapter.getTopTags(['safe', 'gore']);

		expect(sentQueries[0]).toMatch(/EXISTS \(.*\) OR NOT EXISTS \(/);
	});
});
