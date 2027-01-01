import { DomainException } from '@common/domain/exceptions/domain.exception';

/** The chapter, or its upgrade, is not in a state that allows the request. */
export class ChapterUpgradeRefusedException extends DomainException {
	constructor(reason: string) {
		super(reason);
		this.name = 'ChapterUpgradeRefusedException';
	}
}
