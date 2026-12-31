/** A save was based on a stamp the stored row no longer has. */
export class ReadingProgressConflictError<Row = unknown> extends Error {
	constructor(readonly serverRow: Row) {
		super('Reading progress conflict');
		this.name = 'ReadingProgressConflictError';
	}
}

export class ReadingProgressChapterNotFoundError extends Error {
	constructor() {
		super('Chapter not found');
		this.name = 'ReadingProgressChapterNotFoundError';
	}
}
