import { ImageMetadata } from '@common/domain/value-objects/image-metadata.vo';
import {
	UpgradeDecision,
	VersionImage,
	compareVersions,
	isMeasured,
	measureLengths,
	measureQuality,
} from './chapter-quality.policy';

const { BETTER, WORSE, INCOMPARABLE } = UpgradeDecision;

const page = (
	width: number,
	height: number,
	bytesPerPixel: number,
	formatOrigin = 'jpeg',
): VersionImage => ({
	path: 'ab/page.webp',
	metadata: {
		width,
		height,
		sizeBytes: Math.round(width * height * bytesPerPixel),
		formatOrigin,
	},
});
const repeat = (count: number, image: VersionImage) =>
	Array.from({ length: count }, () => image);

/** The measured pages of section 1 of the report: 1832 px wide, ratio 1.42. */
const HEIGHT = 2601;
const original = repeat(6, page(1832, HEIGHT, 0.275));
const reduced = repeat(6, page(916, HEIGHT / 2, 0.273));
const enlarged = repeat(6, page(1832, HEIGHT, 0.141));
const recompressed = repeat(6, page(1832, HEIGHT, 0.251));
const sliced = repeat(4, page(1832, HEIGHT * 1.5, 0.276));
const withSpread = [
	...repeat(4, page(1832, HEIGHT, 0.275)),
	page(3664, HEIGHT, 0.275),
];
const short = (width: number) => page(width, width * 0.6, 0.27);
const tall = (width: number) => page(width, width * 20, 0.27);

describe('chapter quality', () => {
	it.each([
		['reduced to original', reduced, original, BETTER],
		['enlarged to original', enlarged, original, BETTER],
		['reduced to enlarged', reduced, enlarged, WORSE],
		['original to the same strip sliced again', original, sliced, WORSE],
		['original to one with a spread', original, withSpread, WORSE],
		[
			'original to one without a page',
			original,
			original.slice(1),
			INCOMPARABLE,
		],
		// Known blindness: our own encoding hides the compression of the source.
		['strongly compressed JPEG to original', recompressed, original, WORSE],
		[
			'40 pages to 40 wider pages',
			repeat(40, page(900, 1278, 0.27)),
			repeat(40, page(1400, 1988, 0.27)),
			BETTER,
		],
		[
			'40 pages to 39 wider pages',
			repeat(40, page(900, 1278, 0.27)),
			repeat(39, page(1400, 1988, 0.27)),
			INCOMPARABLE,
		],
		[
			'10 short pages and a tall one to 9 and a tall one, twice as wide',
			[...repeat(10, short(800)), tall(800)],
			[...repeat(9, short(1600)), tall(1600)],
			INCOMPARABLE,
		],
	])('decides the pair: %s', (_pair, current, candidate, decision) => {
		expect(compareVersions(current, candidate)).toBe(decision);
	});

	// Measured with six pages, in bytes per pixel: section 2.7 of the report. Only
	// the PNG pair and the wider one are invented.
	describe('with the size of the files of the website', () => {
		const measured = (
			width: number,
			bytesPerPixel: number,
			sourceBytesPerPixel: number,
			format = 'jpeg',
		) => {
			const image = page(
				width,
				Math.round(width * 1.42),
				bytesPerPixel,
				format,
			);
			const { metadata } = page(
				width,
				Math.round(width * 1.42),
				sourceBytesPerPixel,
			);
			Object.assign(image.metadata as ImageMetadata, {
				sourceSizeBytes: metadata?.sizeBytes,
			});
			return repeat(6, image);
		};
		const source = measured(1832, 0.275, 0.295);
		const quality25 = measured(1832, 0.252, 0.13);
		const half = measured(916, 0.273, 0.4);

		it.each([
			[
				'a strongly compressed JPEG to its original',
				quality25,
				source,
				BETTER,
			],
			[
				'a JPEG to one that is a little less compressed',
				measured(1832, 0.23, 0.091),
				quality25,
				WORSE,
			],
			[
				'a JPEG of medium quality to its original',
				measured(1832, 0.261, 0.189),
				source,
				WORSE,
			],
			[
				'a compressed JPEG to the same one saved again with a high quality',
				quality25,
				measured(1832, 0.252, 0.373),
				WORSE,
			],
			[
				'an original to itself saved again with a high quality',
				source,
				measured(1832, 0.275, 0.46),
				WORSE,
			],
			[
				'a reduced image to the same one enlarged',
				half,
				measured(1832, 0.143, 0.4),
				WORSE,
			],
			[
				'an image to a wider one, which is a little better in each pixel',
				measured(1300, 0.275, 0.13),
				measured(1832, 0.213, 0.16),
				BETTER,
			],
			[
				'a JPEG to a larger file in another format',
				quality25,
				measured(1832, 0.275, 0.6, 'png'),
				WORSE,
			],
		])('decides the pair: %s', (_pair, current, candidate, decision) => {
			expect(compareVersions(current, candidate)).toBe(decision);
		});

		it('ignores the size when a page comes from another format', () => {
			const [first] = measured(1832, 0.275, 0.295, 'png');
			const mixed = [...source.slice(1), first];

			expect(compareVersions(quality25, mixed)).toBe(WORSE);
			expect(compareVersions(quality25, mixed.reverse())).toBe(WORSE);
		});

		it('ignores the size when a page of either version does not have it', () => {
			const [first, ...others] = source;
			const incomplete = [
				{
					...first,
					metadata: {
						...(first.metadata as ImageMetadata),
						sourceSizeBytes: undefined,
					},
				},
				...others,
			];

			expect(compareVersions(quality25, incomplete)).toBe(WORSE);
		});
	});

	it('refuses a narrower version even when it has more detail', () => {
		const current = repeat(5, page(1000, 1400, 0.1));
		const candidate = repeat(5, page(900, 1260, 0.3));

		expect(compareVersions(current, candidate)).toBe(WORSE);
	});

	it('gives no credit for width that a screen does not show', () => {
		expect(measureQuality([page(4000, 5600, 0.27)]).width).toBe(2000);
	});

	it('takes 10% of the score when most pages come from GIF, which has few colours', () => {
		const jpeg = measureQuality([page(1000, 1400, 0.2)]).score;
		const gif = measureQuality([page(1000, 1400, 0.2, 'gif')]).score;

		expect(gif).toBeCloseTo(jpeg * 0.9);
		// One credits page in GIF says nothing about the others.
		const mixed = [
			...repeat(2, page(1000, 1400, 0.2)),
			page(1000, 1400, 0.2, 'gif'),
		];
		expect(measureQuality(mixed).score).toBeCloseTo(jpeg);
	});

	it.each([
		['a page wider than the others and lying down', page(1800, 1278, 1), 4],
		['a page as wide as the others and lying down', page(900, 600, 1), 1],
		['a page wider than the others and standing', page(1800, 2556, 1), 1],
	])('counts %s as the pages that it has', (_case, image, count) => {
		const lengths = measureLengths([
			...repeat(4, page(900, 1278, 1)),
			image,
		]);

		const { width, height } = image.metadata as ImageMetadata;
		expect(lengths[4]).toBeCloseTo((count * height) / width);
	});

	it.each([
		['no page', []],
		[
			'a page still in processing',
			[{ ...page(10, 10, 1), path: 'processing/a.jpg' }],
		],
		['a page without metadata', [{ path: 'ab/a.webp', metadata: null }]],
		[
			'an uploaded page, without the format of its source',
			[page(10, 10, 1, '')],
		],
	])('cannot measure a version with %s', (_case, images) => {
		expect(isMeasured(images)).toBe(false);
	});
});
