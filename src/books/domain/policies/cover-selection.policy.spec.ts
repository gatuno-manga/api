import { Cover } from '@books/domain/entities/cover';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { findPreferredCover } from './cover-selection.policy';

const priorities: Record<string, number> = { a: 1, b: 5, c: 5 };

function cover(id: string, data: Partial<Cover> = {}): Cover {
	return Object.assign(new Cover(), {
		id,
		sourceUrl: id[0],
		index: Number(id[1] ?? 0),
		selected: false,
		autoSelected: false,
		scrapingStatus: ScrapingStatus.READY,
		...data,
	});
}

const AUTO = { selected: true, autoSelected: true };
const CHOSEN = { selected: true, autoSelected: false };

function preferred(covers: Cover[]): string | null {
	const chosen = findPreferredCover(
		covers,
		({ sourceUrl }) => priorities[sourceUrl ?? ''] ?? 0,
	);
	return chosen?.id ?? null;
}

describe('findPreferredCover', () => {
	it('replaces the cover of a website with a lower priority', () => {
		expect(preferred([cover('a0', AUTO), cover('b1')])).toBe('b1');
	});

	it('keeps the cover that a person chose', () => {
		expect(preferred([cover('a0', CHOSEN), cover('b1')])).toBeNull();
	});

	it('waits until the preferred cover is stored', () => {
		const pending = cover('b1', { scrapingStatus: ScrapingStatus.PROCESS });

		expect(preferred([cover('a0', AUTO), pending])).toBeNull();
	});

	it('keeps the current cover when the priorities are equal', () => {
		expect(preferred([cover('b1', AUTO), cover('c0')])).toBeNull();
	});

	it('takes the first cover that the preferred website lists', () => {
		expect(preferred([cover('a0', AUTO), cover('b2'), cover('b1')])).toBe(
			'b1',
		);
	});

	it('leaves one cover when two sources were saved at the same time', () => {
		expect(preferred([cover('a0', AUTO), cover('b1', AUTO)])).toBe('b1');
		expect(preferred([cover('a0', CHOSEN), cover('b1', AUTO)])).toBe('a0');
	});

	it('leaves the stored one of two covers, even if the other is preferred', () => {
		const failed = cover('b1', {
			...AUTO,
			scrapingStatus: ScrapingStatus.ERROR,
		});

		expect(preferred([cover('a0', AUTO), failed])).toBe('a0');
	});

	it('keeps the current cover while it is downloaded, when the priorities are equal', () => {
		const pending = cover('b1', {
			...AUTO,
			scrapingStatus: ScrapingStatus.PROCESS,
		});

		expect(preferred([pending, cover('c0')])).toBeNull();
	});

	it('shows a stored cover when the book shows none', () => {
		expect(preferred([cover('a0')])).toBe('a0');
		expect(preferred([])).toBeNull();
	});

	it('shows an uploaded cover, which has no download to wait for', () => {
		const uploaded = cover('a1', { scrapingStatus: null });

		expect(preferred([uploaded])).toBe('a1');
	});
});
