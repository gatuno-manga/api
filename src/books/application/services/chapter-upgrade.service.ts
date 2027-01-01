import {
	IChapterRepository,
	I_CHAPTER_REPOSITORY,
} from '@books/application/ports/chapter-repository.interface';
import {
	IChapterUpgradeRepository,
	I_CHAPTER_UPGRADE_REPOSITORY,
} from '@books/application/ports/chapter-upgrade-repository.interface';
import { BookEvents } from '@books/domain/constants/events.constant';
import { Chapter } from '@books/domain/entities/chapter';
import {
	ChapterUpgrade,
	ChapterUpgradePage,
} from '@books/domain/entities/chapter-upgrade';
import { ChapterUpgradeStatus } from '@books/domain/enums/chapter-upgrade-status.enum';
import { UpgradePageRole } from '@books/domain/enums/upgrade-page-role.enum';
import { ChapterUpgradeRefusedException } from '@books/domain/exceptions/chapter-upgrade-refused.exception';
import {
	ChapterQuality,
	UpgradeDecision,
	isMeasured,
	measureQuality,
} from '@books/domain/policies/chapter-quality.policy';
import { ChapterUpdatedEvent } from '@books/infrastructure/events/chapter-updated.event';
import {
	ChapterPageInput,
	ChapterScrapingSharedService,
} from '@books/infrastructure/jobs/chapter-scraping.shared';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { MediaUrlService } from '@common/services/media-url.service';
import { locateStoredFile } from '@common/utils/stored-file.util';
import { FilesService } from '@files/application/services/files.service';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ChapterSourceService, RankedSource } from './chapter-source.service';
import { ScanGroupService } from './scan-group.service';

const ENDED_STATUSES = [
	ChapterUpgradeStatus.FAILED,
	ChapterUpgradeStatus.EXPIRED,
	ChapterUpgradeStatus.REVERTED,
];

export interface ChapterVersion {
	quality: ChapterQuality | null;
	pages: ChapterUpgradePage[];
}

export type ChapterUpgradeDetails = Omit<ChapterUpgrade, 'pages'> & {
	candidate: ChapterVersion;
	previous: ChapterVersion;
};

@Injectable()
export class ChapterUpgradeService {
	private readonly logger = new Logger(ChapterUpgradeService.name);

	constructor(
		@Inject(I_CHAPTER_UPGRADE_REPOSITORY)
		private readonly upgradeRepository: IChapterUpgradeRepository,
		@Inject(I_CHAPTER_REPOSITORY)
		private readonly chapterRepository: IChapterRepository,
		private readonly chapterSourceService: ChapterSourceService,
		private readonly scanGroupService: ScanGroupService,
		private readonly chapterScraping: ChapterScrapingSharedService,
		private readonly filesService: FilesService,
		private readonly mediaUrlService: MediaUrlService,
		private readonly eventEmitter: EventEmitter2,
	) {}

	async listSources(chapterId: string): Promise<RankedSource[]> {
		return this.chapterSourceService.rankSources(
			await this.findChapter(chapterId),
		);
	}

	async list(chapterId: string): Promise<ChapterUpgradeDetails[]> {
		const upgrades =
			await this.upgradeRepository.findByChapterId(chapterId);
		return upgrades.map(({ pages = [], ...upgrade }) => ({
			...upgrade,
			candidate: this.toVersion(pages, UpgradePageRole.CANDIDATE),
			previous: this.toVersion(pages, UpgradePageRole.PREVIOUS),
		}));
	}

	/** Downloads the chapter from a website with a higher priority, to compare. */
	async request(
		chapterId: string,
		sourceId: string,
	): Promise<ChapterUpgrade> {
		const chapter = await this.findChapter(chapterId);
		const sources = await this.chapterSourceService.rankSources(chapter);
		const source = sources.find(({ id }) => id === sourceId);
		if (!source) {
			throw new NotFoundException(
				`Source ${sourceId} of chapter ${chapterId} not found`,
			);
		}
		const current = sources.find(({ isCurrent }) => isCurrent);
		if (!source.isActive || source.priority <= (current?.priority ?? 0)) {
			throw new ChapterUpgradeRefusedException(
				'The website of the source must be active and have a higher priority than the current one',
			);
		}
		await this.assertNoPendingRequest(chapterId);
		await this.closeEnded(chapterId);

		const upgrade = await this.upgradeRepository.open(chapterId, sourceId);
		try {
			await this.chapterScraping.requestUpgradeViaGo(
				upgrade.id,
				chapter,
				source,
			);
		} catch (error) {
			const reason = this.messageOf(error);
			await this.upgradeRepository.fail(upgrade.id, reason);
			throw error;
		}
		return upgrade;
	}

	/** Stores the downloaded version next to the current one, which stays. */
	async receivePages(
		upgradeId: string,
		pages: ChapterPageInput[],
	): Promise<void> {
		if (pages.length === 0) {
			await this.fail(upgradeId, 'No image found in the chapter');
			return;
		}
		await this.chapterScraping.storeScrapedImages(pages, {
			store: async (images) => {
				const isStaged = await this.upgradeRepository.stage(
					upgradeId,
					images,
				);
				if (isStaged) return;
				this.logger.error(
					`Upgrade ${upgradeId} does not wait for pages: ${images.length} images ignored`,
				);
			},
			update: (updates) => this.upgradeRepository.updatePages(updates),
		});
	}

	async fail(upgradeId: string, reason: string): Promise<void> {
		await this.upgradeRepository.fail(upgradeId, reason);
	}

	async apply(
		chapterId: string,
		upgradeId: string,
		acceptedDecision: UpgradeDecision,
	): Promise<void> {
		const upgrade = await this.findUpgrade(chapterId, upgradeId);
		await this.assertNoPendingRequest(chapterId);
		const sources =
			await this.chapterSourceService.findByChapterId(chapterId);
		const source = sources.find(({ id }) => id === upgrade.sourceId);

		await this.upgradeRepository.apply({
			upgradeId,
			acceptedDecision,
			scanGroupIds: await this.scanGroupService.findOrCreateIds(
				source?.scanGroups,
			),
		});
		await this.announceChange(chapterId);
	}

	async revert(chapterId: string, upgradeId: string): Promise<void> {
		await this.findUpgrade(chapterId, upgradeId);
		await this.assertNoPendingRequest(chapterId);
		await this.upgradeRepository.revert(upgradeId);
		await this.announceChange(chapterId);
	}

	async refuse(chapterId: string, upgradeId: string): Promise<void> {
		await this.findUpgrade(chapterId, upgradeId);
		await this.close(upgradeId);
	}

	/** Ends what nobody answered, and deletes the files of what ended. */
	async enforceDeadlines(): Promise<void> {
		for (const id of await this.upgradeRepository.findClosableIds()) {
			await this.close(id).catch((error) =>
				this.logger.error(
					`Failed to close upgrade ${id}: ${this.messageOf(error)}`,
				),
			);
		}
		// Closed only by the next run, so that a late image still finds its page.
		await this.upgradeRepository.expireUnanswered();
	}

	private async closeEnded(chapterId: string): Promise<void> {
		const upgrades =
			await this.upgradeRepository.findByChapterId(chapterId);
		const ended = upgrades.filter(({ status }) =>
			ENDED_STATUSES.includes(status),
		);
		for (const { id } of ended) await this.close(id);
	}

	private async close(upgradeId: string): Promise<void> {
		const paths = await this.upgradeRepository.close(upgradeId);
		for (const path of paths) {
			const file = locateStoredFile(path, StorageBucket.BOOKS);
			if (!file) continue;
			await this.filesService.deleteFile(file.key, file.bucket);
		}
	}

	private async assertNoPendingRequest(chapterId: string): Promise<void> {
		if (!(await this.chapterScraping.hasPendingRequest(chapterId))) return;
		throw new ChapterUpgradeRefusedException(
			'The chapter is being scraped',
		);
	}

	private async findChapter(chapterId: string): Promise<Chapter> {
		const chapter = await this.chapterRepository.findById(chapterId, [
			'book',
		]);
		if (chapter) return chapter;
		throw new NotFoundException(`Chapter with id ${chapterId} not found`);
	}

	private async findUpgrade(
		chapterId: string,
		upgradeId: string,
	): Promise<ChapterUpgrade> {
		const upgrade = await this.upgradeRepository.findById(upgradeId);
		if (upgrade?.chapterId === chapterId) return upgrade;
		throw new NotFoundException(
			`Upgrade ${upgradeId} of chapter ${chapterId} not found`,
		);
	}

	private async announceChange(chapterId: string): Promise<void> {
		const chapter = await this.findChapter(chapterId);
		// The first one reaches the open readers, the second one the caches.
		this.eventEmitter.emit(BookEvents.CHAPTERS_UPDATED, chapter);
		this.eventEmitter.emit(
			BookEvents.CHAPTER_UPDATED,
			new ChapterUpdatedEvent(chapterId, chapter.book.id),
		);
	}

	private toVersion(
		pages: ChapterUpgradePage[],
		role: UpgradePageRole,
	): ChapterVersion {
		const images = pages.filter((page) => page.role === role);
		return {
			quality: isMeasured(images) ? measureQuality(images) : null,
			pages: images.map((page) => ({
				...page,
				path: this.mediaUrlService.resolveUrl(
					page.path,
					StorageBucket.BOOKS,
				),
			})),
		};
	}

	private messageOf(error: unknown): string {
		return error instanceof Error ? error.message : String(error);
	}
}
