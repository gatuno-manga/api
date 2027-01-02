import {
	ApplyUpgrade,
	IChapterUpgradeRepository,
	UpgradeImageUpdate,
} from '@books/application/ports/chapter-upgrade-repository.interface';
import { PageImage } from '@books/application/ports/page-repository.interface';
import { ChapterUpgrade as DomainChapterUpgrade } from '@books/domain/entities/chapter-upgrade';
import { ChapterUpgradeStatus } from '@books/domain/enums/chapter-upgrade-status.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { UpgradePageRole } from '@books/domain/enums/upgrade-page-role.enum';
import { ChapterUpgradeRefusedException } from '@books/domain/exceptions/chapter-upgrade-refused.exception';
import {
	compareVersions,
	isMeasured,
} from '@books/domain/policies/chapter-quality.policy';
import { mapPagePositions } from '@books/domain/policies/page-position.policy';
import { ChapterSource } from '@books/infrastructure/database/entities/chapter-source.entity';
import { ChapterUpgradePage } from '@books/infrastructure/database/entities/chapter-upgrade-page.entity';
import { ChapterUpgrade } from '@books/infrastructure/database/entities/chapter-upgrade.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { changeChapterOrigin } from '@books/infrastructure/database/queries/chapter-origin.queries';
import {
	ImageMetadata,
	keepSource,
} from '@common/domain/value-objects/image-metadata.vo';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { moveReaderPositions } from '@users/infrastructure/database/queries/reader-position.queries';
import { EntityManager, In, LessThan, Not, Repository } from 'typeorm';

/** A replica may not have the rows that were just written. */
const CURRENT_READ = 'force_master';

const HOUR_MS = 60 * 60 * 1000;
const ANSWER_LIMIT_MS = 24 * HOUR_MS;
const DECISION_LIMIT_MS = 30 * 24 * HOUR_MS;
const UNDO_LIMIT_MS = 30 * 24 * HOUR_MS;

const SOURCE_LEFT = 'The website now lists the page as another chapter';

const { REQUESTED, STAGED, COMPARED, APPLIED, FAILED, EXPIRED, REVERTED } =
	ChapterUpgradeStatus;
const { CLOSED } = ChapterUpgradeStatus;
const { CANDIDATE, PREVIOUS } = UpgradePageRole;

interface LockedUpgrade {
	manager: EntityManager;
	chapter: Chapter;
	upgrade: ChapterUpgrade;
}

@Injectable()
export class TypeOrmChapterUpgradeRepositoryAdapter
	implements IChapterUpgradeRepository
{
	constructor(
		@InjectRepository(ChapterUpgrade)
		private readonly repository: Repository<ChapterUpgrade>,
	) {}

	async findById(id: string): Promise<DomainChapterUpgrade | null> {
		const upgrade = await this.repository.findOne({
			where: { id },
			comment: CURRENT_READ,
		});
		return upgrade && this.toDomain(upgrade);
	}

	async findByChapterId(chapterId: string): Promise<DomainChapterUpgrade[]> {
		const upgrades = await this.repository.find({
			where: { chapterId },
			relations: { pages: true },
			order: { createdAt: 'DESC', pages: { index: 'ASC' } },
			comment: CURRENT_READ,
		});
		return upgrades.map((upgrade) => this.toDomain(upgrade));
	}

	async findClosableIds(): Promise<string[]> {
		const upgrades = await this.repository.find({
			select: { id: true },
			where: [
				{ status: In([FAILED, EXPIRED, REVERTED]) },
				{
					status: In([COMPARED, APPLIED]),
					expiresAt: LessThan(new Date()),
				},
			],
			comment: CURRENT_READ,
		});
		return upgrades.map(({ id }) => id);
	}

	async open(
		chapterId: string,
		sourceId: string,
	): Promise<DomainChapterUpgrade> {
		return this.repository.manager.transaction(async (manager) => {
			const chapter = await this.lockChapter(manager, chapterId);
			this.assertCanChange(chapter);

			const source = await manager.getRepository(ChapterSource).findOne({
				where: { id: sourceId, chapterId },
			});
			if (!source || source.url === chapter.originalUrl) {
				throw new ChapterUpgradeRefusedException(
					'The source is not an alternative of the chapter',
				);
			}
			const upgrades = manager.getRepository(ChapterUpgrade);
			if (await upgrades.existsBy({ chapterId, status: Not(CLOSED) })) {
				throw new ChapterUpgradeRefusedException(
					'The chapter already has an open upgrade',
				);
			}
			if (!isMeasured(await this.findActivePages(manager, chapterId))) {
				throw new ChapterUpgradeRefusedException(
					'The current pages are not processed, or have no measures to compare',
				);
			}

			const upgrade = await upgrades.save(
				upgrades.create({
					chapterId,
					sourceId,
					status: REQUESTED,
					expiresAt: this.after(ANSWER_LIMIT_MS),
				}),
			);
			return this.toDomain(upgrade);
		});
	}

	async stage(upgradeId: string, images: PageImage[]): Promise<boolean> {
		const isStaged = await this.withLock(upgradeId, async (locked) => {
			if (locked.upgrade.status !== REQUESTED) return false;

			await this.replaceCopy(locked, CANDIDATE, images);
			await this.change(locked, { status: STAGED });
			await this.compareWhenProcessed(locked);
			return true;
		});
		return isStaged ?? false;
	}

	async updatePages(updates: UpgradeImageUpdate[]): Promise<void> {
		// The pages in use have legacy paths with the bucket, which the events omit.
		const updateByPath = new Map(
			updates.flatMap((update) => [
				[update.oldPath, update] as const,
				[`books/${update.oldPath}`, update] as const,
			]),
		);
		const pages = await this.repository.manager
			.getRepository(ChapterUpgradePage)
			.find({
				where: {
					path: In([...updateByPath.keys()]),
					upgrade: { status: Not(CLOSED) },
				},
				comment: CURRENT_READ,
			});

		for (const upgradeId of new Set(pages.map((page) => page.upgradeId))) {
			await this.withLock(upgradeId, async (locked) => {
				for (const page of pages) {
					const update = updateByPath.get(page.path);
					if (page.upgradeId !== upgradeId || !update) continue;
					await this.updatePage(locked.manager, page, update);
				}
				await this.compareWhenProcessed(locked);
			});
		}
	}

	async fail(upgradeId: string, reason: string): Promise<void> {
		await this.repository.update(
			{ id: upgradeId, status: REQUESTED },
			{ status: FAILED, failureReason: reason },
		);
	}

	async expireUnanswered(): Promise<void> {
		await this.repository.update(
			{
				status: In([REQUESTED, STAGED]),
				expiresAt: LessThan(new Date()),
			},
			{ status: EXPIRED },
		);
	}

	async apply({
		upgradeId,
		acceptedDecision,
		scanGroupIds,
	}: ApplyUpgrade): Promise<void> {
		const isApplied = await this.withLock(upgradeId, async (locked) => {
			const { manager, chapter, upgrade } = locked;
			this.assertStatus(upgrade, COMPARED);
			this.assertCanChange(chapter);
			const source = await this.findSource(locked);

			const current = await this.findActivePages(manager, chapter.id);
			const candidate = await this.findCopy(locked, CANDIDATE);
			if (!isMeasured(current)) {
				throw new ChapterUpgradeRefusedException(
					'The current pages are not processed yet',
				);
			}
			await this.replaceCopy(locked, PREVIOUS, current);

			const decision = compareVersions(current, candidate);
			if (decision !== acceptedDecision) {
				await this.change(locked, { decision });
				return false;
			}

			const previousScanGroupIds = await changeChapterOrigin(
				manager,
				chapter,
				{
					originalUrl: source.url,
					specificSelector: source.specificSelector,
					scanGroupIds,
				},
			);
			await this.swapPages(manager, chapter.id, candidate);
			await this.change(locked, {
				status: APPLIED,
				decision,
				previousUrl: chapter.originalUrl,
				previousSelector: chapter.specificSelector,
				previousScanGroupIds,
				expiresAt: this.after(UNDO_LIMIT_MS),
			});
			return true;
		});
		if (isApplied) return;

		// Thrown out of the transaction, so that the new decision is kept.
		throw new ChapterUpgradeRefusedException(
			'The decision of the comparison is not the accepted one',
		);
	}

	async revert(upgradeId: string): Promise<void> {
		await this.withLock(upgradeId, async (locked) => {
			const { manager, chapter, upgrade } = locked;
			this.assertStatus(upgrade, APPLIED);
			this.assertCanChange(chapter);

			const current = await this.findActivePages(manager, chapter.id);
			const applied = await this.findCopy(locked, CANDIDATE);
			if (!this.hasSamePaths(current, applied)) {
				throw new ChapterUpgradeRefusedException(
					'The pages changed after the upgrade',
				);
			}

			await changeChapterOrigin(manager, chapter, {
				originalUrl: upgrade.previousUrl as string,
				specificSelector: upgrade.previousSelector,
				scanGroupIds: upgrade.previousScanGroupIds ?? [],
			});
			await this.swapPages(
				manager,
				chapter.id,
				await this.findCopy(locked, PREVIOUS),
			);
			await this.change(locked, { status: REVERTED });
		});
	}

	async close(upgradeId: string): Promise<string[]> {
		const paths = await this.withLock(upgradeId, async (locked) => {
			const { status, expiresAt } = locked.upgrade;
			const canClose =
				[COMPARED, FAILED, EXPIRED, REVERTED].includes(status) ||
				(status === APPLIED && expiresAt < new Date());
			if (!canClose) {
				throw new ChapterUpgradeRefusedException(
					`An upgrade in "${status}" cannot be closed`,
				);
			}

			await this.change(locked, { status: CLOSED });
			const discarded = status === APPLIED ? PREVIOUS : CANDIDATE;
			const pages = await this.findCopy(locked, discarded);
			return this.findUnused(
				locked.manager,
				pages.map(({ path }) => path),
			);
		});
		return paths ?? [];
	}

	/** Answers `null` when the upgrade, or its chapter, does not exist. */
	private async withLock<Result>(
		upgradeId: string,
		work: (locked: LockedUpgrade) => Promise<Result>,
	): Promise<Result | null> {
		const found = await this.repository.findOne({
			select: { id: true, chapterId: true },
			where: { id: upgradeId },
			comment: CURRENT_READ,
		});
		if (!found) return null;

		return this.repository.manager.transaction(async (manager) => {
			const chapter = await this.lockChapter(manager, found.chapterId);
			const upgrade = await manager
				.getRepository(ChapterUpgrade)
				.findOne({
					where: { id: upgradeId },
					lock: { mode: 'pessimistic_write' },
				});
			if (!chapter || !upgrade) return null;
			return work({ manager, chapter, upgrade });
		});
	}

	private lockChapter(
		manager: EntityManager,
		chapterId: string,
	): Promise<Chapter | null> {
		return manager.getRepository(Chapter).findOne({
			where: { id: chapterId },
			withDeleted: true,
			loadEagerRelations: false,
			lock: { mode: 'pessimistic_write' },
		});
	}

	/** A chapter in another status has a scrape on its way, which would write over. */
	private assertCanChange(
		chapter: Chapter | null,
	): asserts chapter is Chapter {
		if (!chapter || chapter.deletedAt) {
			throw new ChapterUpgradeRefusedException(
				'The chapter does not exist',
			);
		}
		if (chapter.scrapingStatus !== ScrapingStatus.READY) {
			throw new ChapterUpgradeRefusedException(
				'The chapter is being scraped',
			);
		}
		if (chapter.manualPages) {
			throw new ChapterUpgradeRefusedException(
				'The chapter has pages that were uploaded by hand',
			);
		}
	}

	private assertStatus(
		{ status }: ChapterUpgrade,
		expected: ChapterUpgradeStatus,
	): void {
		if (status === expected) return;
		throw new ChapterUpgradeRefusedException(
			`The upgrade is in "${status}", not in "${expected}"`,
		);
	}

	/** Whoever stores the last processed image compares the two versions. */
	private async compareWhenProcessed(locked: LockedUpgrade): Promise<void> {
		const { manager, chapter, upgrade } = locked;
		if (upgrade.status !== STAGED) return;

		const candidate = await this.findCopy(locked, CANDIDATE);
		if (candidate.some(({ path }) => path.startsWith('processing/')))
			return;

		const current = await this.findActivePages(manager, chapter.id);
		const failureReason = this.findObstacle(chapter, current, candidate);
		if (failureReason || !upgrade.sourceId) {
			await this.change(locked, {
				status: FAILED,
				failureReason: failureReason ?? SOURCE_LEFT,
			});
			return;
		}

		await this.replaceCopy(locked, PREVIOUS, current);
		await this.change(locked, {
			status: COMPARED,
			decision: compareVersions(current, candidate),
			expiresAt: this.after(DECISION_LIMIT_MS),
		});
		await manager
			.getRepository(ChapterSource)
			.update(upgrade.sourceId, { triedAt: new Date() });
	}

	private async findSource({
		manager,
		upgrade,
	}: LockedUpgrade): Promise<ChapterSource> {
		if (!upgrade.sourceId) {
			throw new ChapterUpgradeRefusedException(SOURCE_LEFT);
		}
		return manager
			.getRepository(ChapterSource)
			.findOneByOrFail({ id: upgrade.sourceId });
	}

	private findObstacle(
		chapter: Chapter,
		current: Page[],
		candidate: ChapterUpgradePage[],
	): string | null {
		if (chapter.manualPages) {
			return 'Pages were uploaded by hand during the download';
		}
		if (!isMeasured(current)) return 'The current pages have no measures';
		if (!isMeasured(candidate)) return 'The new pages have no measures';
		return null;
	}

	private async updatePage(
		manager: EntityManager,
		{ id, path }: ChapterUpgradePage,
		{ newPath, metadata, parts }: UpgradeImageUpdate,
	): Promise<void> {
		const repository = manager.getRepository(ChapterUpgradePage);
		// Read again under the lock: a redelivery may have changed it already.
		const page = await repository.findOneBy({ id, path });
		if (!page) return;
		if (!parts) {
			await repository.update(id, {
				path: newPath,
				...(metadata
					? {
							metadata: keepSource(
								metadata as ImageMetadata,
								page.metadata,
							),
						}
					: {}),
			} as Parameters<Repository<ChapterUpgradePage>['update']>[1]);
			return;
		}

		const { upgradeId, role, index } = page;
		// The first part may keep the path of the page, which then says nothing.
		const isExpanded = await repository.existsBy({
			upgradeId,
			role,
			path: parts[1].path,
		});
		if (isExpanded) return;

		await repository
			.createQueryBuilder()
			.update()
			.set({ index: () => `\`index\` + ${parts.length - 1}` })
			.where({ upgradeId, role })
			.andWhere('`index` > :index', { index })
			.execute();
		await repository.delete(id);
		await repository.insert(
			parts.map((part, position) => ({
				upgradeId,
				role,
				index: index + position,
				path: part.path,
				metadata: part.metadata ?? null,
			})),
		);
	}

	private async swapPages(
		manager: EntityManager,
		chapterId: string,
		images: PageImage[],
	): Promise<void> {
		const repository = manager.getRepository(Page);
		const stored = await repository.find({
			where: { chapter: { id: chapterId } },
			order: { index: 'ASC' },
			withDeleted: true,
		});
		const active = stored.filter(({ deletedAt }) => !deletedAt);
		// The index is unique in the chapter and the old pages still hold theirs.
		const offset = Math.max(0, ...stored.map(({ index }) => index));
		const added = await repository.save(
			images.map(({ path, metadata }, position) =>
				repository.create({
					path,
					metadata: metadata ?? null,
					index: offset + position + 1,
					chapter: { id: chapterId },
				}),
			),
		);

		const newPositions = mapPagePositions(active, images);
		const positionOf = (page: Page): number => {
			const next = active.findIndex(({ index }) => index >= page.index);
			return next === -1 ? active.length - 1 : next;
		};
		await moveReaderPositions(manager, {
			chapterId,
			newPageIds: new Map(
				stored.map((page) => [
					page.id,
					added[newPositions[positionOf(page)]].id,
				]),
			),
			newPositions,
			totalPages: images.length,
		});

		await repository.delete(stored.map(({ id }) => id));
		// By key: an UPDATE by chapter may read, and lock, the pages of the others.
		for (const [position, { id }] of added.entries()) {
			await repository.update(id, { index: position + 1 });
		}
	}

	private findActivePages(
		manager: EntityManager,
		chapterId: string,
	): Promise<Page[]> {
		return manager.getRepository(Page).find({
			where: { chapter: { id: chapterId } },
			order: { index: 'ASC' },
		});
	}

	private findCopy(
		{ manager, upgrade }: LockedUpgrade,
		role: UpgradePageRole,
	): Promise<ChapterUpgradePage[]> {
		return manager.getRepository(ChapterUpgradePage).find({
			where: { upgradeId: upgrade.id, role },
			order: { index: 'ASC' },
		});
	}

	private async replaceCopy(
		locked: LockedUpgrade,
		role: UpgradePageRole,
		images: PageImage[],
	): Promise<void> {
		const { manager, upgrade } = locked;
		const repository = manager.getRepository(ChapterUpgradePage);
		// A DELETE by upgrade also locks the gap around it, and two downloads that
		// end at the same time would deadlock on it.
		const stored = await this.findCopy(locked, role);
		if (stored.length > 0) {
			await repository.delete(stored.map(({ id }) => id));
		}
		await repository.insert(
			images.map(({ path, metadata }, position) => ({
				upgradeId: upgrade.id,
				role,
				index: position + 1,
				path,
				metadata: metadata ?? null,
			})),
		);
	}

	private async findUnused(
		manager: EntityManager,
		paths: string[],
	): Promise<string[]> {
		if (paths.length === 0) return [];
		const [pages, copies] = await Promise.all([
			manager.getRepository(Page).find({
				select: { id: true, path: true },
				where: { path: In(paths) },
				withDeleted: true,
			}),
			manager.getRepository(ChapterUpgradePage).find({
				select: { id: true, path: true },
				where: { path: In(paths), upgrade: { status: Not(CLOSED) } },
			}),
		]);
		const used = new Set([...pages, ...copies].map(({ path }) => path));
		return paths.filter((path) => !used.has(path));
	}

	private async change(
		{ manager, upgrade }: LockedUpgrade,
		data: Partial<Omit<ChapterUpgrade, 'chapter' | 'source' | 'pages'>>,
	): Promise<void> {
		await manager.getRepository(ChapterUpgrade).update(upgrade.id, data);
		Object.assign(upgrade, data);
	}

	private hasSamePaths(current: PageImage[], copy: PageImage[]): boolean {
		return (
			current.length === copy.length &&
			current.every(({ path }, position) => path === copy[position].path)
		);
	}

	private after(milliseconds: number): Date {
		return new Date(Date.now() + milliseconds);
	}

	private toDomain(upgrade: ChapterUpgrade): DomainChapterUpgrade {
		return Object.assign(new DomainChapterUpgrade(), {
			id: upgrade.id,
			chapterId: upgrade.chapterId,
			sourceId: upgrade.sourceId,
			status: upgrade.status,
			decision: upgrade.decision ?? null,
			failureReason: upgrade.failureReason ?? null,
			expiresAt: upgrade.expiresAt,
			createdAt: upgrade.createdAt,
			pages: upgrade.pages?.map(({ role, index, path, metadata }) => ({
				role,
				index,
				path,
				metadata,
			})),
		});
	}
}
