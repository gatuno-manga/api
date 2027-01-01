import { ChapterUpgrade } from '@books/domain/entities/chapter-upgrade';
import { UpgradeDecision } from '@books/domain/policies/chapter-quality.policy';
import { PageImage } from './page-repository.interface';

export interface UpgradeImageUpdate {
	oldPath: string;
	newPath: string;
	metadata?: unknown;
	/** Vertical slices of a tall image, top to bottom; each becomes a page. */
	parts?: PageImage[];
}

export interface ApplyUpgrade {
	upgradeId: string;
	/** What the administrator saw and accepts. */
	acceptedDecision: UpgradeDecision;
	scanGroupIds: string[];
}

/**
 * `open`, `stage`, `updatePages`, `apply`, `revert` and `close` lock the chapter
 * first. Those that an administrator asks for throw a
 * `ChapterUpgradeRefusedException` when its state does not allow the change.
 * `fail` and `expireUnanswered` only end an upgrade that still waits.
 */
export interface IChapterUpgradeRepository {
	findById(id: string): Promise<ChapterUpgrade | null>;
	/** The upgrades of a chapter with their pages, newest first. */
	findByChapterId(chapterId: string): Promise<ChapterUpgrade[]>;
	/** Ids of the upgrades that ended, or that nobody answered until the limit. */
	findClosableIds(): Promise<string[]>;
	open(chapterId: string, sourceId: string): Promise<ChapterUpgrade>;
	/** Answers whether the upgrade still waited for these images. */
	stage(upgradeId: string, images: PageImage[]): Promise<boolean>;
	/** Points the pages of the open upgrades to their processed files. */
	updatePages(updates: UpgradeImageUpdate[]): Promise<void>;
	fail(upgradeId: string, reason: string): Promise<void>;
	/** Ends the upgrades whose pages did not arrive in time. */
	expireUnanswered(): Promise<void>;
	apply(change: ApplyUpgrade): Promise<void>;
	revert(upgradeId: string): Promise<void>;
	/** Ends an upgrade and answers the paths that nothing uses any more. */
	close(upgradeId: string): Promise<string[]>;
}

export const I_CHAPTER_UPGRADE_REPOSITORY = 'IChapterUpgradeRepository';
