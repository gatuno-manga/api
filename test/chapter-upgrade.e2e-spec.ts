import { PageImage } from 'src/books/application/ports/page-repository.interface';
import { ChapterUpgradeStatus } from 'src/books/domain/enums/chapter-upgrade-status.enum';
import { ScrapingStatus } from 'src/books/domain/enums/scrapingStatus.enum';
import { UpgradePageRole } from 'src/books/domain/enums/upgrade-page-role.enum';
import { ChapterUpgradeRefusedException } from 'src/books/domain/exceptions/chapter-upgrade-refused.exception';
import { UpgradeDecision } from 'src/books/domain/policies/chapter-quality.policy';
import { TypeOrmChapterUpgradeRepositoryAdapter } from 'src/books/infrastructure/database/adapters/typeorm-chapter-upgrade-repository.adapter';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { ChapterSource } from 'src/books/infrastructure/database/entities/chapter-source.entity';
import { ChapterUpgradePage } from 'src/books/infrastructure/database/entities/chapter-upgrade-page.entity';
import { ChapterUpgrade } from 'src/books/infrastructure/database/entities/chapter-upgrade.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import { Page } from 'src/books/infrastructure/database/entities/page.entity';
import { ScanGroup } from 'src/books/infrastructure/database/entities/scan-group.entity';
import { StorageBucket } from 'src/common/enum/storage-bucket.enum';
import { TypeOrmStoredFileReferencesAdapter } from 'src/files/infrastructure/adapters/typeorm-stored-file-references.adapter';
import dataSource from 'src/infrastructure/database/data-source';
import { ReadingProgress } from 'src/users/infrastructure/database/entities/reading-progress.entity';
import { SavedPage } from 'src/users/infrastructure/database/entities/saved-page.entity';
import { User } from 'src/users/infrastructure/database/entities/user.entity';
import { In } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

jest.setTimeout(60000);

const { BETTER, WORSE } = UpgradeDecision;
const CURRENT_URL = 'https://a.test/1';
const BETTER_URL = 'https://b.test/1';

// The swap depends on the foreign keys and the locks of the database: deleting
// a page deletes what the readers saved about it.
describe('Chapter upgrade (e2e)', () => {
	const adapter = () =>
		new TypeOrmChapterUpgradeRepositoryAdapter(
			dataSource.getRepository(ChapterUpgrade),
		);
	const bookId = uuidv7();
	const userId = uuidv7();
	let chapterId: string;
	let sourceId: string;
	let previousGroupId: string;
	let newGroupId: string;

	/** Pages of the same chapter, whatever their number or width. */
	const version = (
		name: string,
		count: number,
		width: number,
		bytesPerPixel = 0.25,
	): PageImage[] =>
		Array.from({ length: count }, (_, position) => {
			const height = (width * 1.5 * 4) / count;
			return {
				path: `${name}/${chapterId}-${position + 1}.webp`,
				metadata: {
					width,
					height,
					sizeBytes: Math.round(width * height * bytesPerPixel),
					formatOrigin: 'jpeg',
				},
			};
		});

	const storedPages = () =>
		dataSource.getRepository(Page).find({
			where: { chapter: { id: chapterId } },
			order: { index: 'ASC' },
		});
	const storedPaths = async () =>
		(await storedPages()).map(({ path }) => path);
	const storedChapter = () =>
		dataSource.getRepository(Chapter).findOneOrFail({
			where: { id: chapterId },
			relations: { scanGroups: true },
		});
	const storedUpgrade = async () =>
		(await adapter().findByChapterId(chapterId))[0];
	const pathsOf = (images: PageImage[]) => images.map(({ path }) => path);

	const openCompared = async (candidate: PageImage[]): Promise<string> => {
		const { id } = await adapter().open(chapterId, sourceId);
		await adapter().stage(id, candidate);
		return id;
	};
	const apply = (upgradeId: string, acceptedDecision = BETTER) =>
		adapter().apply({
			upgradeId,
			acceptedDecision,
			scanGroupIds: [newGroupId],
		});
	const expire = (upgradeId: string) =>
		dataSource
			.getRepository(ChapterUpgrade)
			.update(upgradeId, { expiresAt: new Date(0) });
	const refused = (work: Promise<unknown>) =>
		expect(work).rejects.toBeInstanceOf(ChapterUpgradeRefusedException);

	beforeAll(async () => {
		await dataSource.initialize();
		await dataSource.getRepository(Book).insert({
			id: bookId,
			title: `Upgrade ${bookId}`,
		});
		await dataSource.getRepository(User).insert({
			id: userId,
			userName: userId,
			email: `${userId}@gatuno.test`,
			password: 'unused',
		});
		const groups = dataSource.getRepository(ScanGroup);
		const [previous, next] = await groups.save([
			groups.create({ name: `Previous ${bookId}` }),
			groups.create({ name: `New ${bookId}` }),
		]);
		previousGroupId = previous.id;
		newGroupId = next.id;
	});

	afterAll(async () => {
		await dataSource.getRepository(Book).delete(bookId);
		await dataSource.getRepository(User).delete(userId);
		await dataSource
			.getRepository(ScanGroup)
			.delete([previousGroupId, newGroupId]);
		await dataSource.destroy();
	});

	beforeEach(async () => {
		chapterId = uuidv7();
		const chapters = dataSource.getRepository(Chapter);
		await dataSource.getRepository(Chapter).delete({
			book: { id: bookId },
		});
		await chapters.insert({
			id: chapterId,
			title: 'Chapter',
			index: 1,
			originalUrl: CURRENT_URL,
			specificSelector: '.a',
			scrapingStatus: ScrapingStatus.READY,
			book: { id: bookId },
		});
		await dataSource
			.createQueryBuilder()
			.relation(Chapter, 'scanGroups')
			.of(chapterId)
			.add(previousGroupId);
		const source = await dataSource.getRepository(ChapterSource).save({
			chapterId,
			url: BETTER_URL,
			listedIndex: 1,
			specificSelector: '.b',
		});
		sourceId = source.id;
		await savePages(version('old', 4, 800));
	});

	async function savePages(images: PageImage[]): Promise<void> {
		await dataSource.getRepository(Page).insert(
			images.map(({ path, metadata }, position) => ({
				index: position + 1,
				path,
				metadata,
				chapter: { id: chapterId },
			})) as never,
		);
	}

	describe('comparison', () => {
		it('compares once every image is processed, without changing the pages', async () => {
			const before = await storedPages();
			const candidate = version('new', 4, 1600);
			const { id } = await adapter().open(chapterId, sourceId);

			await adapter().stage(
				id,
				candidate.map((_image, position) => ({
					path: `processing/${chapterId}-${position}.jpg`,
				})),
			);
			expect(await storedUpgrade()).toMatchObject({
				status: ChapterUpgradeStatus.STAGED,
			});
			await Promise.all(
				candidate.map(({ path, metadata }, position) =>
					adapter().updatePages([
						{
							oldPath: `processing/${chapterId}-${position}.jpg`,
							newPath: path,
							metadata,
						},
					]),
				),
			);

			expect(await storedUpgrade()).toMatchObject({
				status: ChapterUpgradeStatus.COMPARED,
				decision: BETTER,
			});
			expect(await storedPages()).toEqual(before);
			// The administrator sees which sources were already compared.
			const source = await dataSource
				.getRepository(ChapterSource)
				.findOneByOrFail({ id: sourceId });
			expect(source.triedAt).not.toBeNull();
		});

		it('keeps in order the slices of a tall image, even if it is delivered again', async () => {
			const { id } = await adapter().open(chapterId, sourceId);
			await adapter().stage(id, [
				{ path: `processing/${chapterId}-a.jpg` },
				{ path: `processing/${chapterId}-b.jpg` },
			]);
			const [first, second, last] = version('new', 3, 1600);
			const tall = {
				oldPath: `processing/${chapterId}-a.jpg`,
				newPath: first.path,
				parts: [first, second],
			};

			await adapter().updatePages([tall]);
			await adapter().updatePages([tall]);
			await adapter().updatePages([
				{
					oldPath: `processing/${chapterId}-b.jpg`,
					newPath: last.path,
					metadata: last.metadata,
				},
			]);

			const { pages = [] } = await storedUpgrade();
			expect(
				pathsOf(pages.filter(({ role }) => role === 'candidate')),
			).toEqual(pathsOf([first, second, last]));
		});

		// The first slice may keep the path of the image that it came from.
		it('adds once the slices of an image between others', async () => {
			const { id } = await adapter().open(chapterId, sourceId);
			const [first, tall, slice, last] = version('new', 4, 1600);
			await adapter().stage(id, [
				first,
				tall,
				{ path: `processing/${chapterId}-b.jpg` },
			]);
			const split = {
				oldPath: tall.path,
				newPath: tall.path,
				parts: [tall, slice],
			};

			await adapter().updatePages([split]);
			await adapter().updatePages([split]);
			await adapter().updatePages([
				{
					oldPath: `processing/${chapterId}-b.jpg`,
					newPath: last.path,
					metadata: last.metadata,
				},
			]);

			const { pages = [] } = await storedUpgrade();
			const stored = pages.filter(({ role }) => role === 'candidate');
			expect(stored.map(({ index, path }) => [index, path])).toEqual([
				[1, first.path],
				[2, tall.path],
				[3, slice.path],
				[4, last.path],
			]);
		});

		it('keeps the compared version when the answer is delivered again', async () => {
			const candidate = version('new', 4, 1600);
			const id = await openCompared(candidate);

			expect(await adapter().stage(id, version('late', 4, 1600))).toBe(
				false,
			);
			await adapter().fail(id, 'late failure');

			const { status, pages = [] } = await storedUpgrade();
			expect(status).toBe(ChapterUpgradeStatus.COMPARED);
			expect(
				pathsOf(pages.filter(({ role }) => role === 'candidate')),
			).toEqual(pathsOf(candidate));
		});

		it('keeps what describes the source when a page is processed again', async () => {
			const { id } = await adapter().open(chapterId, sourceId);
			const path = `new/${chapterId}-1.webp`;
			const received = { width: 10, height: 10, sourceSizeBytes: 900 };
			await adapter().stage(id, [
				{ path, metadata: { ...received, formatOrigin: 'jpeg' } },
			]);

			await adapter().updatePages([
				{
					oldPath: path,
					newPath: path,
					metadata: { width: 10, height: 10, formatOrigin: 'webp' },
				},
			]);

			const { pages = [] } = await storedUpgrade();
			expect(
				pages.find(({ role }) => role === 'candidate')?.metadata,
			).toMatchObject({ sourceSizeBytes: 900, formatOrigin: 'jpeg' });
		});

		it('fails without a comparison when an image has no measures', async () => {
			await openCompared([{ path: 'new/1.webp', metadata: null }]);

			expect(await storedUpgrade()).toMatchObject({
				status: ChapterUpgradeStatus.FAILED,
				decision: null,
			});
			const source = await dataSource
				.getRepository(ChapterSource)
				.findOneByOrFail({ id: sourceId });
			expect(source.triedAt).toBeNull();
		});

		it('fails when a person uploads pages during the download', async () => {
			const { id } = await adapter().open(chapterId, sourceId);
			await dataSource
				.getRepository(Chapter)
				.update(chapterId, { manualPages: true });

			await adapter().stage(id, version('new', 4, 1600));

			expect(await storedUpgrade()).toMatchObject({
				status: ChapterUpgradeStatus.FAILED,
				decision: null,
			});
		});

		// The download would be spent on a pair that cannot be compared.
		it('refuses the request while a current page has no measures', async () => {
			const [first] = await storedPages();
			await dataSource
				.getRepository(Page)
				.update(first.id, { metadata: null });

			await refused(adapter().open(chapterId, sourceId));
		});

		it('ignores the pages of an upgrade that does not exist', async () => {
			const before = await storedPages();

			expect(
				await adapter().stage(uuidv7(), version('new', 4, 1600)),
			).toBe(false);
			expect(await storedPages()).toEqual(before);
		});
	});

	describe('swap', () => {
		const savePage = async (position: number, comment: string) => {
			const pages = await storedPages();
			await dataSource.getRepository(SavedPage).save({
				user: { id: userId },
				page: { id: pages[position].id },
				chapter: { id: chapterId },
				book: { id: bookId },
				comment,
				isPublic: position === 0,
			});
		};
		const saved = async () => {
			const rows = await dataSource.getRepository(SavedPage).find({
				where: { chapter: { id: chapterId } },
				relations: { page: true },
				order: { page: { index: 'ASC' } },
			});
			return rows.map(({ page, comment }) => [page.index, comment]);
		};
		const readUntil = (pageIndex: number) =>
			dataSource.getRepository(ReadingProgress).save({
				userId,
				chapterId,
				bookId,
				pageIndex,
				totalPages: 4,
			});
		const progress = async () => {
			const { pageIndex, totalPages } = await dataSource
				.getRepository(ReadingProgress)
				.findOneByOrFail({ userId, chapterId });
			return [pageIndex, totalPages];
		};

		afterEach(() =>
			dataSource.getRepository(ReadingProgress).delete({ userId }),
		);

		// [pages, saved pages after, progress after, saved after the undo]
		it.each([
			[
				'the same number of',
				4,
				[
					[1, 'first'],
					[4, 'last'],
				],
				[3, 4],
				[
					[1, 'first'],
					[4, 'last'],
				],
			],
			[
				'more',
				8,
				[
					[2, 'first'],
					[8, 'last'],
				],
				[7, 8],
				[
					[1, 'first'],
					[4, 'last'],
				],
			],
			[
				'fewer',
				2,
				[
					[1, 'first'],
					[2, 'last'],
				],
				[1, 2],
				[
					[2, 'first'],
					[4, 'last'],
				],
			],
		])(
			'keeps what the readers saved with %s pages, and after the undo',
			async (_case, count, savedAfter, progressAfter, savedAfterUndo) => {
				const before = await storedPaths();
				const candidate = version('new', count, 1600);
				await savePage(0, 'first');
				await savePage(3, 'last');
				await readUntil(3);
				const id = await openCompared(candidate);

				await apply(id);

				expect(await storedPaths()).toEqual(pathsOf(candidate));
				expect((await storedPages()).map(({ index }) => index)).toEqual(
					candidate.map((_image, position) => position + 1),
				);
				expect(await saved()).toEqual(savedAfter);
				expect(await progress()).toEqual(progressAfter);
				expect(await storedChapter()).toMatchObject({
					originalUrl: BETTER_URL,
					specificSelector: '.b',
					scanGroups: [{ id: newGroupId }],
				});

				await adapter().revert(id);

				expect(await storedPaths()).toEqual(before);
				expect(await saved()).toEqual(savedAfterUndo);
				expect(await progress()).toEqual([3, 4]);
				expect(await storedChapter()).toMatchObject({
					originalUrl: CURRENT_URL,
					specificSelector: '.a',
					scanGroups: [{ id: previousGroupId }],
				});
			},
		);

		it('joins the saved pages that now share a page, private unless both were public', async () => {
			await savePage(0, 'first');
			await savePage(1, 'second');

			await apply(await openCompared(version('new', 2, 1600)));

			expect(await saved()).toEqual([[1, 'first\n\nsecond']]);
			const [row] = await dataSource
				.getRepository(SavedPage)
				.findBy({ chapter: { id: chapterId } });
			expect(row.isPublic).toBe(false);
		});

		it('undoes to the pages that it replaced, not to those of the comparison', async () => {
			const id = await openCompared(version('new', 4, 1600));
			const rescraped = version('rescraped', 4, 800);
			await dataSource
				.getRepository(Page)
				.delete({ chapter: { id: chapterId } });
			await savePages(rescraped);

			await apply(id);
			await adapter().revert(id);

			expect(await storedPaths()).toEqual(pathsOf(rescraped));
		});

		// The devices ask for what has a later stamp than their last one, which
		// may be ahead of the clock of the database.
		it('gives the moved progress a later stamp, so that the devices receive it', async () => {
			await readUntil(3);
			const progressOfReader = dataSource.getRepository(ReadingProgress);
			await progressOfReader.update(
				{ userId, chapterId },
				// By the clock of the database, whose time zone may be another.
				{
					updatedAt: () => 'CURRENT_TIMESTAMP(3) + INTERVAL 1 MINUTE',
				},
			);
			const before = await progressOfReader.findOneByOrFail({
				userId,
				chapterId,
			});

			await apply(await openCompared(version('new', 8, 1600)));

			const after = await progressOfReader.findOneByOrFail({
				userId,
				chapterId,
			});
			expect(after.updatedAt.getTime()).toBeGreaterThan(
				before.updatedAt.getTime(),
			);
		});

		it('moves the saved page that is in use, not the one in the trash', async () => {
			await savePage(0, 'removed');
			await dataSource
				.getRepository(SavedPage)
				.softDelete({ chapter: { id: chapterId } });
			await savePage(1, 'kept');

			await apply(await openCompared(version('new', 2, 1600)));

			expect(await saved()).toEqual([[1, 'kept']]);
		});

		it('swaps a chapter that has a page in the trash', async () => {
			const pages = dataSource.getRepository(Page);
			const removed = await pages.save({
				index: 5,
				path: `old/${chapterId}-5.webp`,
				chapter: { id: chapterId },
			});
			await pages.softDelete(removed.id);
			const candidate = version('new', 4, 1600);

			await apply(await openCompared(candidate));

			expect(await storedPaths()).toEqual(pathsOf(candidate));
			expect((await storedPages()).map(({ index }) => index)).toEqual([
				1, 2, 3, 4,
			]);
		});

		it('keeps the page that it leaves as a source, with what a return needs', async () => {
			await apply(await openCompared(version('new', 4, 1600)));

			const kept = await dataSource
				.getRepository(ChapterSource)
				.findOneByOrFail({ chapterId, url: CURRENT_URL });
			expect(kept).toMatchObject({
				specificSelector: '.a',
				scanGroups: [{ name: `Previous ${bookId}` }],
			});
		});

		// The index tells later that the website corrected the page.
		it('keeps the index of the source after the undo', async () => {
			const id = await openCompared(version('new', 4, 1600));
			await apply(id);
			await adapter().revert(id);

			const source = await dataSource
				.getRepository(ChapterSource)
				.findOneByOrFail({ id: sourceId });
			expect(Number(source.listedIndex)).toBe(1);
		});

		it('shows the new decision when the comparison changed', async () => {
			const id = await openCompared(version('new', 4, 1600));
			await dataSource
				.getRepository(Page)
				.delete({ chapter: { id: chapterId } });
			await savePages(version('rescraped', 4, 3200));

			await refused(apply(id, BETTER));

			expect(await storedUpgrade()).toMatchObject({
				status: ChapterUpgradeStatus.COMPARED,
				decision: WORSE,
			});
		});

		it('swaps for a worse version only when it is accepted as such', async () => {
			const before = await storedPaths();
			const candidate = version('new', 4, 400);
			const id = await openCompared(candidate);

			await refused(apply(id, BETTER));
			expect(await storedPaths()).toEqual(before);

			await apply(id, WORSE);
			expect(await storedPaths()).toEqual(pathsOf(candidate));
		});

		it('is not done twice', async () => {
			const id = await openCompared(version('new', 4, 1600));
			const results = await Promise.allSettled([apply(id), apply(id)]);

			expect(results.map(({ status }) => status).sort()).toEqual([
				'fulfilled',
				'rejected',
			]);
			expect(await storedPages()).toHaveLength(4);
		});
	});

	describe('refusal', () => {
		const change = (data: Partial<Chapter>) =>
			dataSource.getRepository(Chapter).update(chapterId, data as never);

		it.each([
			['a scrape on its way', { scrapingStatus: ScrapingStatus.PROCESS }],
			['pages that a person uploaded', { manualPages: true }],
			['a place in the trash', { deletedAt: new Date() }],
		])('changes nothing of a chapter with %s', async (_case, state) => {
			const applied = await openCompared(version('new', 4, 1600));
			const before = await storedPaths();

			await change(state);
			await refused(apply(applied));

			await change({
				scrapingStatus: ScrapingStatus.READY,
				manualPages: false,
			});
			await dataSource.getRepository(Chapter).restore(chapterId);
			expect(await storedPaths()).toEqual(before);
			await apply(applied);
			await change(state);
			await refused(adapter().revert(applied));

			await dataSource
				.getRepository(ChapterUpgrade)
				.delete({ chapterId });
			await refused(adapter().open(chapterId, sourceId));
		});

		it('does not swap pages that lost their measures after the comparison', async () => {
			const id = await openCompared(version('new', 4, 1600));
			const [first, ...others] = version('rescraped', 4, 800);
			await dataSource
				.getRepository(Page)
				.delete({ chapter: { id: chapterId } });
			await savePages([{ ...first, metadata: null }, ...others]);

			await refused(apply(id, UpgradeDecision.INCOMPARABLE));
			await refused(apply(id));
		});

		it('does not undo over pages that changed after the swap', async () => {
			const id = await openCompared(version('new', 4, 1600));
			await apply(id);
			const [first] = await storedPages();
			await dataSource.getRepository(Page).softDelete(first.id);

			await refused(adapter().revert(id));
		});

		it('accepts only another source of the same chapter', async () => {
			const otherChapterId = uuidv7();
			await dataSource.getRepository(Chapter).insert({
				id: otherChapterId,
				index: 2,
				book: { id: bookId },
			});
			const sources = dataSource.getRepository(ChapterSource);
			const [ofOther, current] = await sources.save([
				{ chapterId: otherChapterId, url: BETTER_URL },
				{ chapterId, url: CURRENT_URL },
			]);

			await refused(adapter().open(chapterId, ofOther.id));
			await refused(adapter().open(chapterId, current.id));
		});

		it('allows one open upgrade for each chapter', async () => {
			const results = await Promise.allSettled([
				adapter().open(chapterId, sourceId),
				adapter().open(chapterId, sourceId),
			]);

			expect(results.map(({ status }) => status).sort()).toEqual([
				'fulfilled',
				'rejected',
			]);
		});
	});

	// The next update of the book then removes the source.
	describe('when the website lists the page as another chapter', () => {
		const removeSource = () =>
			dataSource.getRepository(ChapterSource).delete(sourceId);

		it('still undoes the swap', async () => {
			const before = await storedPaths();
			const id = await openCompared(version('new', 4, 1600));
			await apply(id);

			await removeSource();
			await adapter().revert(id);

			expect(await storedPaths()).toEqual(before);
			expect(await storedChapter()).toMatchObject({
				originalUrl: CURRENT_URL,
			});
		});

		it('does not swap for its pages, whose files can still be discarded', async () => {
			const before = await storedPaths();
			const candidate = version('new', 4, 1600);
			const id = await openCompared(candidate);

			await removeSource();
			await refused(apply(id));

			expect(await storedPaths()).toEqual(before);
			expect(await adapter().close(id)).toEqual(pathsOf(candidate));
		});

		it('ends the download without a comparison', async () => {
			const { id } = await adapter().open(chapterId, sourceId);

			await removeSource();
			await adapter().stage(id, version('new', 4, 1600));

			expect(await storedUpgrade()).toMatchObject({
				status: ChapterUpgradeStatus.FAILED,
				sourceId: null,
			});
		});
	});

	// A lock wider than the rows of the chapter would make them deadlock.
	it('compares every download that ends at the same time', async () => {
		const sources = Array.from({ length: 8 }, (_, position) => ({
			chapterId: uuidv7(),
			id: uuidv7(),
			index: position + 2,
		}));
		await dataSource.getRepository(Chapter).insert(
			sources.map((source) => ({
				id: source.chapterId,
				index: source.index,
				originalUrl: `${CURRENT_URL}${source.index}`,
				scrapingStatus: ScrapingStatus.READY,
				book: { id: bookId },
			})),
		);
		await dataSource.getRepository(ChapterSource).insert(
			sources.map(({ id, chapterId: ownerId, index }) => ({
				id,
				chapterId: ownerId,
				url: `${BETTER_URL}${index}`,
			})),
		);
		const upgrades: string[] = [];
		for (const { id, chapterId: ownerId } of sources) {
			chapterId = ownerId;
			await savePages(version('old', 4, 800));
			upgrades.push((await adapter().open(ownerId, id)).id);
		}

		await Promise.all(
			upgrades.map((id, position) => {
				chapterId = sources[position].chapterId;
				return adapter().stage(id, version('new', 4, 1600));
			}),
		);

		const compared = await dataSource
			.getRepository(ChapterUpgrade)
			.countBy({
				id: In(upgrades),
				status: ChapterUpgradeStatus.COMPARED,
			});
		expect(compared).toBe(upgrades.length);
	});

	describe('files', () => {
		const referenced = (images: PageImage[]) =>
			new TypeOrmStoredFileReferencesAdapter(dataSource).findReferenced(
				images.map(({ path }) => ({
					bucket: StorageBucket.BOOKS,
					key: path,
				})),
			);

		it('protects both versions until the upgrade is closed', async () => {
			const old = version('old', 4, 800);
			const candidate = version('new', 4, 1600);
			const id = await openCompared(candidate);
			await apply(id);
			expect((await referenced([...old, ...candidate])).size).toBe(8);
			await refused(adapter().close(id));

			await expire(id);
			expect(await adapter().findClosableIds()).toContain(id);
			// An answered upgrade only ends by the close, which knows its files.
			await adapter().expireUnanswered();

			expect(await adapter().close(id)).toEqual(pathsOf(old));
			expect((await referenced(old)).size).toBe(0);
			expect((await referenced(candidate)).size).toBe(4);
		});

		it('discards a refused version, which can then be asked for again', async () => {
			const candidate = version('new', 4, 1600);
			const id = await openCompared(candidate);

			expect(await adapter().close(id)).toEqual(pathsOf(candidate));

			// The closed one also has a copy of the old pages, which does not count.
			const nextId = await openCompared(version('next', 4, 1600));
			await apply(nextId);
			await expire(nextId);
			expect(await adapter().close(nextId)).toEqual(
				pathsOf(version('old', 4, 800)),
			);
		});

		it.each([
			['that the chapter uses', false],
			['of a page in the trash', true],
		])('never discards a file %s', async (_case, isInTrash) => {
			const [inUse] = version('old', 4, 800);
			const [, ...others] = version('new', 4, 1600);
			const id = await openCompared([inUse, ...others]);
			const [first] = await storedPages();
			if (isInTrash) {
				await dataSource.getRepository(Page).softDelete(first.id);
			}

			expect(await adapter().close(id)).toEqual(pathsOf(others));
		});

		it('never discards a file of another open upgrade', async () => {
			const candidate = version('new', 4, 1600);
			const id = await openCompared(candidate);
			const otherChapterId = uuidv7();
			await dataSource.getRepository(Chapter).insert({
				id: otherChapterId,
				index: 2,
				book: { id: bookId },
			});
			const other = await dataSource.getRepository(ChapterUpgrade).save({
				chapterId: otherChapterId,
				status: ChapterUpgradeStatus.COMPARED,
				expiresAt: new Date(),
			});
			await dataSource.getRepository(ChapterUpgradePage).insert({
				upgradeId: other.id,
				role: UpgradePageRole.CANDIDATE,
				index: 1,
				path: candidate[0].path,
			});

			expect(await adapter().close(id)).toEqual(
				pathsOf(candidate.slice(1)),
			);
		});

		it('follows a page in use that is processed again, with the older path', async () => {
			const [first, ...others] = version('old', 4, 800);
			await dataSource
				.getRepository(Page)
				.delete({ chapter: { id: chapterId } });
			await savePages([
				{ ...first, path: `books/${first.path}` },
				...others,
			]);
			await openCompared(version('new', 4, 1600));

			await adapter().updatePages([
				{ oldPath: first.path, newPath: `again/${first.path}` },
			]);

			const { pages = [] } = await storedUpgrade();
			const previous = pages.filter(
				({ role }) => role === UpgradePageRole.PREVIOUS,
			);
			expect(previous[0].path).toBe(`again/${first.path}`);
		});

		it('ends an upgrade that nobody answered', async () => {
			const { id } = await adapter().open(chapterId, sourceId);
			await expire(id);

			await adapter().expireUnanswered();

			expect((await storedUpgrade()).status).toBe(
				ChapterUpgradeStatus.EXPIRED,
			);
			expect(await adapter().findClosableIds()).toContain(id);
		});
	});
});
