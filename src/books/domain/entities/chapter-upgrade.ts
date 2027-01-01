import { ChapterUpgradeStatus } from '@books/domain/enums/chapter-upgrade-status.enum';
import { UpgradePageRole } from '@books/domain/enums/upgrade-page-role.enum';
import { UpgradeDecision } from '@books/domain/policies/chapter-quality.policy';
import { ImageMetadata } from '@common/domain/value-objects/image-metadata.vo';

export class ChapterUpgradePage {
	role: UpgradePageRole;
	index: number;
	path: string;
	metadata: ImageMetadata | null;
}

/** A second version of a chapter, downloaded to be compared with the current one. */
export class ChapterUpgrade {
	id: string;
	chapterId: string;
	/** Null when the website says that the page is another chapter. */
	sourceId: string | null;
	status: ChapterUpgradeStatus;
	decision: UpgradeDecision | null;
	failureReason: string | null;
	expiresAt: Date;
	createdAt: Date;
	pages?: ChapterUpgradePage[];
}
