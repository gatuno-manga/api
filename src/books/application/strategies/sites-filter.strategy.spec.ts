import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { SelectQueryBuilder } from 'typeorm';
import { SitesFilterStrategy } from './sites-filter.strategy';

describe('SitesFilterStrategy', () => {
	const strategy = new SitesFilterStrategy();

	it('should apply only when sites are requested', () => {
		const options = new BookPageOptionsDto();
		expect(strategy.canApply(options)).toBe(false);

		options.sites = ['hiper.cool'];
		expect(strategy.canApply(options)).toBe(true);
	});

	const patternFor = (sites: string[]) => {
		const queryBuilder = { andWhere: jest.fn() };
		strategy.apply(
			queryBuilder as unknown as SelectQueryBuilder<Book>,
			Object.assign(new BookPageOptionsDto(), { sites }),
		);
		return queryBuilder.andWhere.mock.calls[0];
	};

	it('should match the exact host of an original URL, as the search index does', () => {
		const [, parameters] = patternFor(['one.com', 'two.com']);
		const pattern = new RegExp(parameters.siteUrlPattern, 'i');

		expect(pattern.test('["https://one.com/x"]')).toBe(true);
		expect(pattern.test('["http://TWO.com:80/y"]')).toBe(true);
		expect(pattern.test('["https://www.one.com/x"]')).toBe(false);
		expect(pattern.test('["https://oneXcom/x"]')).toBe(false);
		expect(pattern.test('["https://a.com/?u=https://one.com"]')).toBe(
			false,
		);
	});

	it('should match nothing for a value that is not a host', () => {
		expect(patternFor(['one.com/x'])).toEqual(['1 = 0']);
	});
});
