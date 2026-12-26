import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { SelectQueryBuilder } from 'typeorm';
import { FilterStrategy } from './filter-strategy.interface';

/** Characters a host never holds, as `books_search_view` cuts `sites` at them. */
const NOT_IN_A_HOST = /["/:]/;
const REGEXP_METACHARACTERS = /[.*+?^${}()|[\]\\]/g;

export class SitesFilterStrategy implements FilterStrategy {
	canApply(options: BookPageOptionsDto): boolean {
		return !!options.sites && options.sites.length > 0;
	}

	apply(
		queryBuilder: SelectQueryBuilder<Book>,
		options: BookPageOptionsDto,
	): void {
		const hosts = (options.sites ?? [])
			.map(String)
			.filter((site) => !NOT_IN_A_HOST.test(site))
			.map((site) => site.replace(REGEXP_METACHARACTERS, '\\$&'));
		if (hosts.length === 0) {
			queryBuilder.andWhere('1 = 0');
			return;
		}

		// Matched on the JSON text: MySQL 8.4 loses rows when a correlated
		// JSON_TABLE runs inside the derived table TypeORM paginates with.
		queryBuilder.andWhere(
			"REGEXP_LIKE(CAST(book.originalUrl AS CHAR), :siteUrlPattern, 'i')",
			{ siteUrlPattern: `"(https?://)?(${hosts.join('|')})["/:]` },
		);
	}
}
