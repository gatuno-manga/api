import { VersionImage, measureLengths } from './chapter-quality.policy';

/**
 * Answers, for each page of `from`, the position in `to` of the page that shows
 * the same part of the chapter.
 */
export function mapPagePositions(
	from: VersionImage[],
	to: VersionImage[],
): number[] {
	const starts = toFractions(measureLengths(from));
	const ends = toFractions(measureLengths(to)).slice(1);
	return from.map((_image, position) => {
		// The middle of the page: a limit between pages could fall on either side.
		const middle = (starts[position] + starts[position + 1]) / 2;
		const target = ends.findIndex((end) => middle < end);
		return target === -1 ? to.length - 1 : target;
	});
}

/** Limits of the pages as fractions of the chapter, from 0 to 1. */
function toFractions(lengths: number[]): number[] {
	const limits = [0];
	for (const length of lengths)
		limits.push(limits[limits.length - 1] + length);
	const total = limits[limits.length - 1];
	return limits.map((limit) => limit / total);
}
