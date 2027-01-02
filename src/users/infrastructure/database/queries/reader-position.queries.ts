import { ReadingProgress } from '@users/infrastructure/database/entities/reading-progress.entity';
import { SavedPage } from '@users/infrastructure/database/entities/saved-page.entity';
import { EntityManager } from 'typeorm';

export interface ReaderPositionChange {
	chapterId: string;
	/** Id of the new page that shows what each old page, by id, showed. */
	newPageIds: Map<number, number>;
	/** New position, from 0, of each old position. */
	newPositions: number[];
	totalPages: number;
}

/**
 * Moves what the readers keep about the pages of a chapter to its new pages.
 * It must run before the old pages are deleted, because the saved pages are
 * deleted with them.
 */
export async function moveReaderPositions(
	manager: EntityManager,
	change: ReaderPositionChange,
): Promise<void> {
	await moveSavedPages(manager, change);
	await moveReadingProgress(manager, change);
}

async function moveSavedPages(
	manager: EntityManager,
	{ chapterId, newPageIds }: ReaderPositionChange,
): Promise<void> {
	const repository = manager.getRepository(SavedPage);
	const savedPages = await repository.find({
		where: { chapter: { id: chapterId } },
		relations: { user: true, page: true },
		loadEagerRelations: false,
		withDeleted: true,
		// The saved page that is not in the trash, and is the oldest, stays.
		order: { createdAt: 'ASC', id: 'ASC' },
	});
	const groups = new Map<string, SavedPage[]>();
	for (const savedPage of savedPages) {
		const pageId = newPageIds.get(savedPage.page?.id);
		if (!pageId) continue;
		const key = `${savedPage.user.id}:${pageId}`;
		groups.set(key, [...(groups.get(key) ?? []), savedPage]);
	}

	for (const [key, group] of groups) {
		const active = group.filter(({ deletedAt }) => !deletedAt);
		const [kept] = active.length > 0 ? active : group;
		const merged = active.length > 1 ? mergeSavedPages(active) : {};
		await repository.update(kept.id, {
			page: { id: Number(key.split(':')[1]) },
			...merged,
		});
	}
}

/** A reader can save a page once, so the ones that now share a page become one. */
function mergeSavedPages(
	savedPages: SavedPage[],
): Pick<SavedPage, 'comment' | 'isPublic'> {
	const comments = savedPages.flatMap(({ comment }) => comment || []);
	return {
		comment: comments.length > 0 ? comments.join('\n\n') : null,
		isPublic: savedPages.every(({ isPublic }) => isPublic),
	};
}

async function moveReadingProgress(
	manager: EntityManager,
	{ chapterId, newPositions, totalPages }: ReaderPositionChange,
): Promise<void> {
	const moves = newPositions
		.map((position, oldPosition) => `WHEN ${oldPosition} THEN ${position}`)
		.join(' ');
	await manager
		.createQueryBuilder()
		.update(ReadingProgress)
		.set({
			pageIndex: () =>
				`CASE pageIndex ${moves} ELSE ${totalPages - 1} END`,
			totalPages,
			// The devices only ask for what changed after their last stamp.
			updatedAt: () =>
				'GREATEST(CURRENT_TIMESTAMP(3), updatedAt + INTERVAL 1000 MICROSECOND)',
		})
		.where('chapterId = :chapterId', { chapterId })
		.execute();
}
