export interface SourceCandidate {
	url: string;
	priority: number;
	isActive: boolean;
	failedAt: Date | null;
}

/**
 * Answers the source to download a chapter from: the website with the highest
 * priority among those that did not fail, then the one that failed first. The
 * first candidate wins a tie, so the current source must come first.
 */
export function findBestSource<Candidate extends SourceCandidate>(
	candidates: Candidate[],
): Candidate | null {
	const [best] = candidates
		.filter(({ isActive }) => isActive)
		.sort(
			(a, b) =>
				(a.failedAt?.getTime() ?? 0) - (b.failedAt?.getTime() ?? 0) ||
				b.priority - a.priority,
		);
	return best ?? null;
}
