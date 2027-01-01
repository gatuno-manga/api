import { ImageMetadata } from '@common/domain/value-objects/image-metadata.vo';

/** Formula and calibration: docs/reports/CHAPTER-QUALITY-SELECTION.md, section 2. */
const SPREAD_WIDTH_RATIO = 1.6;
const SPREAD_WEIGHT = 4;
const MAX_USEFUL_WIDTH = 2000;
const GIF_FACTOR = 0.9;
const MAX_LENGTH_DIFFERENCE = 0.7;
const MAX_LENGTH_DIFFERENCE_IN_PAGES = 0.5;
const MIN_WIDTH_RATIO = 0.95;
const MIN_SCORE_RATIO = 1.15;
/** Our encoding hides most of the compression of the source, but not all. */
const MIN_SCORE_RATIO_WITH_SOURCE = 1.07;
const MIN_SOURCE_SCORE_RATIO = 1.5;

export enum UpgradeDecision {
	BETTER = 'better',
	WORSE = 'worse',
	INCOMPARABLE = 'incomparable',
}

export interface VersionImage {
	path: string;
	metadata?: ImageMetadata | null;
}

export interface ChapterQuality {
	pages: number;
	/** Height of the chapter in page widths, whatever the way it is sliced. */
	length: number;
	/** Largest difference of length that is still the same chapter. */
	lengthTolerance: number;
	width: number;
	bytesPerPixel: number;
	score: number;
	/** The score by the files of the website. Only files of one format compare. */
	source: { format: string; score: number } | null;
}

/** Whether every page is stored in its final place and was measured. */
export function isMeasured(images: VersionImage[]): boolean {
	return (
		images.length > 0 &&
		images.every(
			({ path, metadata }) =>
				!path.startsWith('processing/') &&
				hasSize(metadata) &&
				(metadata?.sizeBytes ?? 0) > 0 &&
				Boolean(metadata?.formatOrigin),
		)
	);
}

/** Measures a version whose pages are all measured (see `isMeasured`). */
export function measureQuality(images: VersionImage[]): ChapterQuality {
	const sizes = images.map(({ metadata }) => metadata as ImageMetadata);
	const length = sum(measureLengths(images));
	const pixels = sum(sizes.map(({ width, height }) => width * height));
	const width = Math.min(Math.sqrt(pixels / length), MAX_USEFUL_WIDTH);
	const bytesPerPixel =
		sum(sizes.map(({ sizeBytes }) => sizeBytes ?? 0)) / pixels;
	const gifPages = sizes.filter(({ formatOrigin }) => formatOrigin === 'gif');
	const formatFactor = gifPages.length > images.length / 2 ? GIF_FACTOR : 1;

	const score = width * bytesPerPixel * formatFactor;
	return {
		pages: images.length,
		length,
		lengthTolerance: Math.min(
			MAX_LENGTH_DIFFERENCE_IN_PAGES *
				median(sizes.map(({ width, height }) => height / width)),
			MAX_LENGTH_DIFFERENCE,
		),
		width,
		bytesPerPixel,
		score,
		source: measureSource(sizes, width, pixels),
	};
}

function measureSource(
	sizes: ImageMetadata[],
	width: number,
	pixels: number,
): ChapterQuality['source'] {
	const [{ formatOrigin: format }] = sizes;
	const isComparable = sizes.every(
		({ sourceSizeBytes, formatOrigin }) =>
			(sourceSizeBytes ?? 0) > 0 && formatOrigin === format,
	);
	if (!format || !isComparable) return null;
	const bytes = sum(sizes.map(({ sourceSizeBytes }) => sourceSizeBytes ?? 0));
	return { format, score: (width * bytes) / pixels };
}

/** Both versions must be measured (see `isMeasured`). */
export function compareVersions(
	current: VersionImage[],
	candidate: VersionImage[],
): UpgradeDecision {
	const before = measureQuality(current);
	const after = measureQuality(candidate);

	if (Math.abs(after.length - before.length) > before.lengthTolerance) {
		return UpgradeDecision.INCOMPARABLE;
	}
	const isBetter =
		after.width >= MIN_WIDTH_RATIO * before.width &&
		after.score >= minScoreRatio(before, after) * before.score;
	return isBetter ? UpgradeDecision.BETTER : UpgradeDecision.WORSE;
}

/**
 * Much larger files at the website confirm a smaller gain in ours. They prove
 * nothing alone: a bad image that was saved again with a high quality is large.
 */
function minScoreRatio(before: ChapterQuality, after: ChapterQuality): number {
	const isConfirmed =
		before.source !== null &&
		after.source !== null &&
		before.source.format === after.source.format &&
		after.source.score >= MIN_SOURCE_SCORE_RATIO * before.source.score;
	return isConfirmed ? MIN_SCORE_RATIO_WITH_SOURCE : MIN_SCORE_RATIO;
}

/**
 * Length of each page in page widths. A spread is two pages side by side, so the
 * same content is four times as long. Pages without a size count the same.
 */
export function measureLengths(images: VersionImage[]): number[] {
	if (!images.every(({ metadata }) => hasSize(metadata))) {
		return images.map(() => 1);
	}
	const sizes = images.map(({ metadata }) => metadata as ImageMetadata);
	const medianWidth = median(sizes.map(({ width }) => width));
	return sizes.map(({ width, height }) => {
		const isSpread =
			width >= SPREAD_WIDTH_RATIO * medianWidth && width > height;
		return ((isSpread ? SPREAD_WEIGHT : 1) * height) / width;
	});
}

function hasSize(metadata: ImageMetadata | null | undefined): boolean {
	return (metadata?.width ?? 0) > 0 && (metadata?.height ?? 0) > 0;
}

function sum(values: number[]): number {
	return values.reduce((total, value) => total + value, 0);
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
}
