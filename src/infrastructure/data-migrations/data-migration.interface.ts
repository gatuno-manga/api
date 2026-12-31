/**
 * A one-off change to stored data that needs application code, such as
 * checking files in the storage. Schema changes do not belong here.
 *
 * `run` must be safe to repeat: it runs in the background while the API serves
 * requests, and again from the start if it fails or the process stops.
 */
export interface DataMigration {
	/** Unique and permanent; the leading timestamp sets the order. */
	readonly name: string;
	run(): Promise<void>;
}
