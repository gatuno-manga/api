import { ImageMetadata } from './image-metadata.vo';

export type ImageVariant = {
	width: number;
	path: string;
	metadata?: ImageMetadata;
};

export function findSmallestVariant(
	variants: ImageVariant[] | null | undefined,
): ImageVariant | null {
	return (variants ?? []).reduce<ImageVariant | null>(
		(smallest, variant) =>
			!smallest || variant.width < smallest.width ? variant : smallest,
		null,
	);
}
