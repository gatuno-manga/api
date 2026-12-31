import { ImageMetadata } from './image-metadata.vo';

export type ImageVariant = {
	width: number;
	path: string;
	metadata?: ImageMetadata;
};

/** Sem variante com ao menos `minWidth`, devolve null: a original é a melhor opção. */
export function findSmallestVariantFrom(
	variants: ImageVariant[] | null | undefined,
	minWidth: number,
): ImageVariant | null {
	return (variants ?? [])
		.filter((variant) => variant.width >= minWidth)
		.reduce<ImageVariant | null>(
			(smallest, variant) =>
				!smallest || variant.width < smallest.width
					? variant
					: smallest,
			null,
		);
}

/** As variantes de `updates` prevalecem sobre as já salvas com a mesma largura. */
export function mergeVariants(
	stored: ImageVariant[] | null | undefined,
	updates: ImageVariant[],
): ImageVariant[] {
	const updatedWidths = new Set(updates.map((variant) => variant.width));
	return [
		...(stored ?? []).filter(
			(variant) => !updatedWidths.has(variant.width),
		),
		...updates,
	].sort((a, b) => b.width - a.width);
}
