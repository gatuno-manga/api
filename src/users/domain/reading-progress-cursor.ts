/**
 * The cursor a pull hands out: the highest stamp among the returned rows, or
 * the one the client sent when no row is returned.
 */
export function readingProgressCursor(
	rows: { updatedAt: Date }[],
	lastSyncAt?: Date,
): Date | null {
	if (rows.length === 0) {
		return lastSyncAt ?? null;
	}
	return new Date(Math.max(...rows.map((row) => row.updatedAt.getTime())));
}
