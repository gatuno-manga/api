import { VersionImage } from './chapter-quality.policy';
import { mapPagePositions } from './page-position.policy';

const image = (width: number, height: number): VersionImage => ({
	path: 'ab/page.webp',
	metadata: { width, height },
});

describe('mapPagePositions', () => {
	it('keeps the position when only the resolution changes', () => {
		const from = [image(800, 1200), image(800, 3000), image(800, 1200)];
		const to = [image(1600, 2400), image(1600, 6000), image(1600, 2400)];

		expect(mapPagePositions(from, to)).toEqual([0, 1, 2]);
	});

	it('follows the content when the strip is sliced in more pages', () => {
		const from = [image(800, 4000), image(800, 4000)];
		const to = Array.from({ length: 8 }, () => image(800, 1000));

		expect(mapPagePositions(from, to)).toEqual([2, 6]);
	});

	it('follows the content when the strip is sliced in fewer pages', () => {
		const from = Array.from({ length: 4 }, () => image(800, 1000));
		const to = [image(800, 2000), image(800, 2000)];

		expect(mapPagePositions(from, to)).toEqual([0, 0, 1, 1]);
	});

	it('uses the number of pages when a page has no size', () => {
		const from = [image(800, 9000), { path: 'ab/old.webp' }];
		const to = Array.from({ length: 4 }, () => image(800, 1000));

		expect(mapPagePositions(from, to)).toEqual([1, 3]);
	});
});
