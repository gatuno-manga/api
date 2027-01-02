export enum ChapterUpgradeStatus {
	REQUESTED = 'requested',
	STAGED = 'staged',
	COMPARED = 'compared',
	APPLIED = 'applied',
	FAILED = 'failed',
	EXPIRED = 'expired',
	REVERTED = 'reverted',
	/** The end: only a closed upgrade has its files deleted. */
	CLOSED = 'closed',
}
