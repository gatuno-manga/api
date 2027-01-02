export type ImageMetadata = {
	width: number;
	height: number;
	sizeBytes?: number;
	/** Size of the file that the website sent, before our encoding. */
	sourceSizeBytes?: number;
	mimeType?: string;
	blurHash?: string;
	dominantColor?: string;
	pHash?: string;
	entropy?: number;
	formatOrigin?: string;
};

/**
 * A reprocess reads our own file, so its result does not describe the source,
 * which is still the one of the page. The size means nothing without its format.
 */
export function keepSource(
	metadata: ImageMetadata,
	previous: ImageMetadata | null | undefined,
): ImageMetadata {
	if (metadata.sourceSizeBytes || !previous?.sourceSizeBytes) return metadata;
	const { sourceSizeBytes, formatOrigin } = previous;
	return { ...metadata, sourceSizeBytes, formatOrigin };
}
