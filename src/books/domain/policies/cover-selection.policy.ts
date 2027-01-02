import { Cover } from '@books/domain/entities/cover';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';

export type PriorityOf = (cover: Cover) => number;

/**
 * Answers the cover a book should show, or `null` to leave it as it is. The
 * website with the highest priority wins, but never over a cover that a person
 * chose. Only a stored cover can replace the current one, which stays, stored or
 * not, until a better one is.
 */
export function findPreferredCover(
	covers: Cover[],
	priorityOf: PriorityOf,
): Cover | null {
	const selected = covers.filter((cover) => cover.selected);
	const chosen = selected.filter((cover) => !cover.autoSelected);
	if (chosen.length > 0) {
		return chosen.length === 1 && selected.length > 1 ? chosen[0] : null;
	}

	// A cover that a person uploaded has no download, so it has no status.
	const stored = covers.filter(
		({ scrapingStatus }) =>
			!scrapingStatus || scrapingStatus === ScrapingStatus.READY,
	);
	const hasStoredSelection = stored.some((cover) => cover.selected);
	const candidates = hasStoredSelection ? stored : [...stored, ...selected];
	const [preferred] = candidates.sort(
		(a, b) =>
			priorityOf(b) - priorityOf(a) ||
			Number(b.selected) - Number(a.selected) ||
			a.index - b.index,
	);
	if (!preferred) return null;

	const isAlreadyShown = selected.length === 1 && preferred.selected;
	return isAlreadyShown ? null : preferred;
}
