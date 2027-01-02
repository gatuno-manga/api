import { ChapterSource as DomainChapterSource } from '@books/domain/entities/chapter-source';
import { ChapterSource } from '@books/infrastructure/database/entities/chapter-source.entity';
import {
	Chapter,
	SCAN_GROUPS_JOIN_TABLE,
} from '@books/infrastructure/database/entities/chapter.entity';
import { ScanGroup } from '@books/infrastructure/database/entities/scan-group.entity';
import { EntityManager, Repository } from 'typeorm';

type ChapterOrigin = Pick<Chapter, 'originalUrl' | 'specificSelector'> & {
	scanGroupIds: string[];
};

/** Ignores the sources that the chapter already has. */
export async function insertMissingSources(
	manager: EntityManager,
	sources: Partial<DomainChapterSource>[],
): Promise<void> {
	await manager
		.createQueryBuilder()
		.insert()
		.into(ChapterSource)
		.values(sources as Partial<ChapterSource>[] as never)
		.orIgnore()
		.updateEntity(false)
		.execute();
}

/**
 * Changes where a locked chapter comes from, with its credits, and keeps the
 * previous page as an alternative. Answers the ids of the previous credits.
 */
export async function changeChapterOrigin(
	manager: EntityManager,
	chapter: Chapter,
	{ originalUrl, specificSelector, scanGroupIds }: ChapterOrigin,
): Promise<string[]> {
	const previousGroups = await manager
		.createQueryBuilder()
		.relation(Chapter, 'scanGroups')
		.of(chapter.id)
		.loadMany<ScanGroup>();
	if (chapter.originalUrl) {
		// A failure may have created the row before, with the URL alone.
		await manager.getRepository(ChapterSource).upsert(
			{
				chapterId: chapter.id,
				url: chapter.originalUrl,
				specificSelector: chapter.specificSelector,
				scanGroups: previousGroups.map(({ name, url }) => ({
					name,
					url,
				})),
			} as Parameters<Repository<ChapterSource>['upsert']>[0],
			['chapterId', 'url'],
		);
	}
	await manager
		.getRepository(Chapter)
		.update(chapter.id, { originalUrl, specificSelector });
	const previousIds = previousGroups.map(({ id }) => id);
	await changeCredits(manager, chapter.id, previousIds, scanGroupIds);
	return previousIds;
}

/**
 * Touches only whole keys: a DELETE by chapter also locks the gap around it, and
 * two chapters that change at the same time would deadlock on it.
 */
async function changeCredits(
	manager: EntityManager,
	chapterId: string,
	previousIds: string[],
	nextIds: string[],
): Promise<void> {
	const removed = previousIds.filter((id) => !nextIds.includes(id));
	if (removed.length > 0) {
		await manager
			.createQueryBuilder()
			.delete()
			.from(SCAN_GROUPS_JOIN_TABLE)
			.where('chapterId = :chapterId AND scanGroupId IN (:...removed)', {
				chapterId,
				removed,
			})
			.execute();
	}
	const added = nextIds.filter((id) => !previousIds.includes(id));
	if (added.length === 0) return;

	await manager
		.createQueryBuilder()
		.insert()
		.into(SCAN_GROUPS_JOIN_TABLE, ['chapterId', 'scanGroupId'])
		.values(added.map((scanGroupId) => ({ chapterId, scanGroupId })))
		.orIgnore()
		.execute();
}
