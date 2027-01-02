import { SourceCandidate, findBestSource } from './chapter-source.policy';

const candidate = (
	url: string,
	changes: Partial<SourceCandidate> = {},
): SourceCandidate => ({
	url,
	priority: 0,
	isActive: true,
	failedAt: null,
	...changes,
});

describe('findBestSource', () => {
	it('prefers the website with the highest priority', () => {
		const best = findBestSource([
			candidate('a', { priority: 1 }),
			candidate('b', { priority: 5 }),
		]);

		expect(best?.url).toBe('b');
	});

	it('keeps the current source, which comes first, on a tie', () => {
		expect(findBestSource([candidate('a'), candidate('b')])?.url).toBe('a');
	});

	it('uses another website after the preferred one fails', () => {
		const best = findBestSource([
			candidate('a', { priority: 5, failedAt: new Date(1000) }),
			candidate('b'),
		]);

		expect(best?.url).toBe('b');
	});

	it('goes back to the one that failed first when all of them failed', () => {
		const best = findBestSource([
			candidate('a', { failedAt: new Date(2000) }),
			candidate('b', { failedAt: new Date(1000) }),
		]);

		expect(best?.url).toBe('b');
	});

	it('never uses an inactive website', () => {
		const best = findBestSource([
			candidate('a', { priority: 9, isActive: false }),
			candidate('b'),
		]);

		expect(best?.url).toBe('b');
		expect(
			findBestSource([candidate('a', { isActive: false })]),
		).toBeNull();
	});
});
