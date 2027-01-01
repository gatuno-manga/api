import { IChapterRepository } from '@books/application/ports/chapter-repository.interface';
import { IChapterUpgradeRepository } from '@books/application/ports/chapter-upgrade-repository.interface';
import { BookEvents } from '@books/domain/constants/events.constant';
import { ChapterUpgradeStatus } from '@books/domain/enums/chapter-upgrade-status.enum';
import { ChapterUpgradeRefusedException } from '@books/domain/exceptions/chapter-upgrade-refused.exception';
import { UpgradeDecision } from '@books/domain/policies/chapter-quality.policy';
import { ChapterScrapingSharedService } from '@books/infrastructure/jobs/chapter-scraping.shared';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { MediaUrlService } from '@common/services/media-url.service';
import { FilesService } from '@files/application/services/files.service';
import { Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ChapterSourceService } from './chapter-source.service';
import { ChapterUpgradeService } from './chapter-upgrade.service';
import { ScanGroupService } from './scan-group.service';

describe('ChapterUpgradeService', () => {
	const upgrades = {
		findById: jest.fn(),
		findByChapterId: jest.fn(),
		findClosableIds: jest.fn(),
		open: jest.fn(),
		stage: jest.fn(),
		updatePages: jest.fn(),
		fail: jest.fn(),
		expireUnanswered: jest.fn(),
		apply: jest.fn(),
		revert: jest.fn(),
		close: jest.fn(),
	};
	const chapters = { findById: jest.fn() };
	const sources = { rankSources: jest.fn(), findByChapterId: jest.fn() };
	const scanGroups = { findOrCreateIds: jest.fn() };
	const scraping = {
		hasPendingRequest: jest.fn(),
		requestUpgradeViaGo: jest.fn(),
		storeScrapedImages: jest.fn(),
	};
	const files = { deleteFile: jest.fn() };
	const emit = jest.fn();
	const service = new ChapterUpgradeService(
		upgrades as unknown as IChapterUpgradeRepository,
		chapters as unknown as IChapterRepository,
		sources as unknown as ChapterSourceService,
		scanGroups as unknown as ScanGroupService,
		scraping as unknown as ChapterScrapingSharedService,
		files as unknown as FilesService,
		{
			resolveUrl: (path: string) => `https://files.test/${path}`,
		} as unknown as MediaUrlService,
		{ emit } as unknown as EventEmitter2,
	);

	const chapter = { id: 'c1', book: { id: 'b1' } };
	const current = {
		id: 's1',
		url: 'https://a.test/1',
		priority: 1,
		isActive: true,
		isCurrent: true,
	};
	const better = {
		...current,
		id: 's2',
		url: 'https://b.test/1',
		priority: 5,
		isCurrent: false,
	};

	beforeEach(() => {
		jest.resetAllMocks();
		jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
		chapters.findById.mockResolvedValue(chapter);
		sources.rankSources.mockResolvedValue([current, better]);
		scraping.hasPendingRequest.mockResolvedValue(false);
		sources.findByChapterId.mockResolvedValue([]);
		upgrades.findByChapterId.mockResolvedValue([]);
		upgrades.open.mockResolvedValue({ id: 'u1' });
		upgrades.close.mockResolvedValue([]);
		upgrades.findById.mockResolvedValue({
			id: 'u1',
			chapterId: 'c1',
			sourceId: 's2',
		});
	});

	describe('request', () => {
		it('downloads the version of the website with a higher priority', async () => {
			await service.request('c1', 's2');

			expect(upgrades.open).toHaveBeenCalledWith('c1', 's2');
			expect(scraping.requestUpgradeViaGo).toHaveBeenCalledWith(
				'u1',
				chapter,
				better,
			);
		});

		it.each([
			['has the same priority', { priority: 1 }],
			['is inactive', { isActive: false }],
		])(
			'downloads nothing from a website that %s',
			async (_case, website) => {
				sources.rankSources.mockResolvedValue([
					current,
					{ ...better, ...website },
				]);

				await expect(service.request('c1', 's2')).rejects.toThrow(
					ChapterUpgradeRefusedException,
				);
				expect(upgrades.open).not.toHaveBeenCalled();
			},
		);

		it('does not compete with a scrape of the chapter', async () => {
			scraping.hasPendingRequest.mockResolvedValue(true);

			await expect(service.request('c1', 's2')).rejects.toThrow(
				ChapterUpgradeRefusedException,
			);
			expect(upgrades.open).not.toHaveBeenCalled();
		});

		// Otherwise nothing could be asked for until the next hourly run.
		it('closes an attempt that ended before opening another', async () => {
			upgrades.findByChapterId.mockResolvedValue([
				{ id: 'failed', status: ChapterUpgradeStatus.FAILED },
				{ id: 'compared', status: ChapterUpgradeStatus.COMPARED },
			]);
			upgrades.close.mockResolvedValue(['ab/1.webp']);

			await service.request('c1', 's2');

			expect(upgrades.close.mock.calls).toEqual([['failed']]);
			expect(files.deleteFile).toHaveBeenCalledWith(
				'ab/1.webp',
				StorageBucket.BOOKS,
			);
		});

		it('fails the upgrade when Kafka refuses the request', async () => {
			scraping.requestUpgradeViaGo.mockRejectedValue(
				new Error('broker down'),
			);

			await expect(service.request('c1', 's2')).rejects.toThrow(
				'broker down',
			);
			expect(upgrades.fail).toHaveBeenCalledWith('u1', 'broker down');
		});
	});

	describe('receivePages', () => {
		it('fails the upgrade when the website gave no image', async () => {
			await service.receivePages('u1', []);

			expect(upgrades.fail).toHaveBeenCalledWith(
				'u1',
				expect.any(String),
			);
			expect(scraping.storeScrapedImages).not.toHaveBeenCalled();
		});

		it('stores the images as a candidate, and those processed meanwhile', async () => {
			const images = [{ path: 'processing/1.jpg' }];
			const late = [
				{ oldPath: 'processing/1.jpg', newPath: 'ab/1.webp' },
			];
			scraping.storeScrapedImages.mockImplementation(
				async (_pages, destination) => {
					await destination.store(images);
					await destination.update(late);
				},
			);

			await service.receivePages('u1', ['processing/1.jpg']);

			expect(upgrades.stage).toHaveBeenCalledWith('u1', images);
			expect(upgrades.updatePages).toHaveBeenCalledWith(late);
		});
	});

	describe('apply and revert', () => {
		it('credits the groups of the source', async () => {
			const groups = [{ name: 'Group' }];
			sources.findByChapterId.mockResolvedValue([
				{ id: 's2', scanGroups: groups },
			]);
			scanGroups.findOrCreateIds.mockResolvedValue(['g1']);

			await service.apply('c1', 'u1', UpgradeDecision.BETTER);

			expect(scanGroups.findOrCreateIds).toHaveBeenCalledWith(groups);
			expect(upgrades.apply).toHaveBeenCalledWith({
				upgradeId: 'u1',
				acceptedDecision: UpgradeDecision.BETTER,
				scanGroupIds: ['g1'],
			});
		});

		it.each<[string, () => Promise<void>]>([
			['apply', () => service.apply('c1', 'u1', UpgradeDecision.BETTER)],
			['revert', () => service.revert('c1', 'u1')],
		])(
			'%s tells the open readers and the caches, because the pages have new ids',
			async (_name, run) => {
				await run();

				expect(emit).toHaveBeenCalledWith(
					BookEvents.CHAPTERS_UPDATED,
					expect.objectContaining({ id: 'c1' }),
				);
				expect(emit).toHaveBeenCalledWith(
					BookEvents.CHAPTER_UPDATED,
					expect.objectContaining({ chapterId: 'c1', bookId: 'b1' }),
				);
			},
		);

		it.each<[string, () => Promise<void>]>([
			['apply', () => service.apply('c1', 'u1', UpgradeDecision.BETTER)],
			['revert', () => service.revert('c1', 'u1')],
		])(
			'%s waits for the scrape of the chapter to end',
			async (_name, run) => {
				scraping.hasPendingRequest.mockResolvedValue(true);

				await expect(run()).rejects.toThrow(
					ChapterUpgradeRefusedException,
				);
				expect(upgrades.apply).not.toHaveBeenCalled();
				expect(upgrades.revert).not.toHaveBeenCalled();
			},
		);

		it.each<[string, () => Promise<void>]>([
			['apply', () => service.apply('c2', 'u1', UpgradeDecision.BETTER)],
			['revert', () => service.revert('c2', 'u1')],
			['refuse', () => service.refuse('c2', 'u1')],
		])(
			'%s does not reach the upgrade of another chapter',
			async (_name, run) => {
				await expect(run()).rejects.toThrow(NotFoundException);
			},
		);
	});

	it('closes the other upgrades when one cannot be closed', async () => {
		upgrades.findClosableIds.mockResolvedValue(['u1', 'u2']);
		upgrades.close
			.mockRejectedValueOnce(new Error('deadlock'))
			.mockResolvedValueOnce(['processing/ab/2.jpg']);

		await service.enforceDeadlines();

		expect(files.deleteFile.mock.calls).toEqual([
			['ab/2.jpg', StorageBucket.PROCESSING],
		]);
		expect(upgrades.expireUnanswered).toHaveBeenCalled();
	});

	it('shows both versions with their quality', async () => {
		const page = (role: string, width: number) => ({
			role,
			index: 1,
			path: `${role}.webp`,
			metadata: {
				width,
				height: width,
				sizeBytes: 1000,
				formatOrigin: 'jpeg',
			},
		});
		upgrades.findByChapterId.mockResolvedValue([
			{
				id: 'u1',
				pages: [page('candidate', 1600), page('previous', 800)],
			},
		]);

		const [{ candidate, previous }] = await service.list('c1');

		expect(candidate.quality?.width).toBe(1600);
		expect(previous.quality?.width).toBe(800);
		expect(candidate.pages[0].path).toBe(
			'https://files.test/candidate.webp',
		);
	});
});
