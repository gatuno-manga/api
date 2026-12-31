import { DomainException } from '@common/domain/exceptions/domain.exception';

/** Nothing readable is left of the text of a chapter once it is sanitized. */
export class EmptyChapterTextException extends DomainException {
	constructor(index?: number) {
		const chapter =
			index === undefined ? 'The chapter' : `Chapter ${index}`;
		super(`${chapter} has no text or image left after sanitization`);
		this.name = 'EmptyChapterTextException';
	}
}
