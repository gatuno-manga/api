import {
	type ImageVariant,
	findSmallestVariantFrom,
	mergeVariants,
} from './image-variant.vo';

const variant = (width: number, path = `ab/cover_w${width}.webp`) =>
	({ width, path }) satisfies ImageVariant;

describe('findSmallestVariantFrom', () => {
	it.each([
		['the exact size', [600, 300, 150, 75], 300],
		[
			'the closest larger size when the exact one is missing',
			[600, 150],
			600,
		],
	])('should pick %s', (_case, widths, expected) => {
		const result = findSmallestVariantFrom(
			widths.map((width) => variant(width)),
			300,
		);

		expect(result?.width).toBe(expected);
	});

	it.each([
		['every variant would be blurry', [variant(150), variant(75)]],
		['there are no variants', null],
	])('should leave the choice to the original when %s', (_case, variants) => {
		expect(findSmallestVariantFrom(variants, 300)).toBeNull();
	});
});

describe('mergeVariants', () => {
	it('should replace a stored size that was generated again', () => {
		const result = mergeVariants(
			[variant(300, 'old.webp'), variant(600)],
			[variant(300, 'new.webp'), variant(75)],
		);

		expect(result).toEqual([
			variant(600),
			variant(300, 'new.webp'),
			variant(75),
		]);
	});

	it('should accept a cover that had no variants', () => {
		expect(mergeVariants(null, [variant(75)])).toEqual([variant(75)]);
	});
});
