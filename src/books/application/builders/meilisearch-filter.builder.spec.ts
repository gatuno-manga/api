import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { AccessContext } from '@books/domain/types/criteria.types';
import { FilterLogic } from 'src/common/enum/filter-logic.enum';
import { FilterOperator } from 'src/common/enum/filter-operator.enum';
import {
	MeilisearchFilterBuilder,
	SensitiveContentLookup,
} from './meilisearch-filter.builder';

describe('MeilisearchFilterBuilder', () => {
	it('should build a simple filter with type', () => {
		const options = new BookPageOptionsDto();
		options.type = ['manga'] as any; // Simplified for test
		const accessContext: AccessContext = {
			effectiveMaxWeightSensitiveContent: 0,
		};

		const filter = MeilisearchFilterBuilder.build(options, accessContext);
		expect(filter).toContain('type = "manga"');
	});

	it('should combine multiple user filters with security context', () => {
		const options = new BookPageOptionsDto();
		options.sites = ['hiper.cool', 'manganato.com'];
		options.tags = ['tag-1', 'tag-2'];

		const accessContext: AccessContext = {
			effectiveMaxWeightSensitiveContent: 2,
			denyTagIds: ['forbidden-tag'],
		};

		const filter = MeilisearchFilterBuilder.build(options, accessContext);

		expect(filter).toContain(
			'(sites = "hiper.cool" OR sites = "manganato.com")',
		);
		expect(filter).toContain('(tagIds = "tag-1" AND tagIds = "tag-2")');
		expect(filter).toContain('NOT maxSensitiveWeight > 2');
		expect(filter).toContain('NOT (tagIds = "forbidden-tag")');
	});

	it('should handle blockedAll state', () => {
		const options = new BookPageOptionsDto();
		const accessContext: AccessContext = {
			blockedAll: true,
			effectiveMaxWeightSensitiveContent: 0,
		};

		const filter = MeilisearchFilterBuilder.build(options, accessContext);
		expect(filter).toBe('id = "__NONE__"');
	});

	it('should handle complex security exclusions', () => {
		const options = new BookPageOptionsDto();
		const accessContext: AccessContext = {
			effectiveMaxWeightSensitiveContent: 5,
			denyBookIds: ['book-1', 'book-2'],
			denySensitiveContentIds: ['sc-1'],
		};

		const filter = MeilisearchFilterBuilder.build(options, accessContext);

		expect(filter).toContain('NOT maxSensitiveWeight > 5');
		expect(filter).toContain('NOT (id = "book-1" OR id = "book-2")');
		expect(filter).toContain('NOT (sensitiveContentIds = "sc-1")');
	});

	describe('same meaning as the list without a search term', () => {
		const access: AccessContext = { effectiveMaxWeightSensitiveContent: 4 };
		const build = (
			options: Partial<BookPageOptionsDto> & {
				scrapingStatus?: string[];
			},
			sensitiveContent?: SensitiveContentLookup,
		) =>
			MeilisearchFilterBuilder.build(
				Object.assign(new BookPageOptionsDto(), options),
				access,
				sensitiveContent,
			);

		it('requires all authors by default and any of them with or', () => {
			expect(build({ authors: ['a', 'b'] })).toContain(
				'(authorIds = "a" AND authorIds = "b")',
			);
			expect(
				build({ authors: ['a', 'b'], authorsLogic: FilterLogic.OR }),
			).toContain('(authorIds = "a" OR authorIds = "b")');
		});

		it('drops books with any excluded tag by default, only those with all of them with and', () => {
			expect(build({ excludeTags: ['a', 'b'] })).toContain(
				'NOT (tagIds = "a" OR tagIds = "b")',
			);
			expect(
				build({
					excludeTags: ['a', 'b'],
					excludeTagsLogic: FilterLogic.AND,
				}),
			).toContain('NOT (tagIds = "a" AND tagIds = "b")');
		});

		it.each([
			[FilterOperator.EQ, '='],
			[FilterOperator.GT, '>'],
			[FilterOperator.LT, '<'],
			[FilterOperator.GTE, '>='],
			[FilterOperator.LTE, '<='],
		])('compares the year with %s', (publicationOperator, symbol) => {
			expect(build({ publication: 1997, publicationOperator })).toContain(
				`publication ${symbol} 1997`,
			);
		});

		it('matches the requested sensitive content, and unclassified books for safe', () => {
			const filter = build(
				{ sensitiveContent: ['gore', 'safe'] },
				{ requestedIds: ['sc-1'] },
			);

			expect(filter).toContain(
				'(sensitiveContentIds = "sc-1" OR sensitiveContentIds IS NULL OR sensitiveContentIds IS EMPTY)',
			);
		});

		it('matches nothing when the requested sensitive content does not exist', () => {
			expect(
				build({ sensitiveContent: ['unknown'] }, { requestedIds: [] }),
			).toContain('id = "__NONE__"');
		});

		it('filters by ids and scraping status', () => {
			const filter = build({ ids: ['x'], scrapingStatus: ['error'] });

			expect(filter).toContain('(id = "x")');
			expect(filter).toContain('(scrapingStatus = "error")');
		});

		it('blocks content by id instead of weight when a policy allows some of it', () => {
			const filter = build(
				{},
				{ requestedIds: [], blockedIds: ['sc-9'] },
			);

			expect(filter).toContain('NOT (sensitiveContentIds = "sc-9")');
			expect(filter).not.toContain('maxSensitiveWeight');
		});

		it('keeps a quote inside a value from changing the filter', () => {
			expect(
				build({ sites: ['a" OR id EXISTS OR sites = "'] }),
			).toContain('(sites = "a\\" OR id EXISTS OR sites = \\"")');
		});
	});
});
