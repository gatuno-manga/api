import { IChapterSourceRepository } from '@books/application/ports/chapter-source-repository.interface';
import { ChapterSource } from '@books/domain/entities/chapter-source';
import { Logger } from '@nestjs/common';
import { WebsiteService } from '@websites/application/services/website.service';
import { ChapterSourceService } from './chapter-source.service';
import { ScanGroupService } from './scan-group.service';

describe('ChapterSourceService', () => {
	const sourceRepository = {
		findByChapterId: jest.fn(),
		add: jest.fn(),
		markFailed: jest.fn(),
		switchTo: jest.fn(),
		findFirstDownload: jest.fn(),
	};
	const scanGroupService = { findOrCreateIds: jest.fn() };
	const priorities: Record<string, number> = {};
	const inactiveHosts = new Set<string>();
	const websiteService = {
		getByUrl: jest.fn(async (host: string) =>
			host in priorities
				? {
						isActive: !inactiveHosts.has(host),
						chapterPriority: priorities[host],
					}
				: null,
		),
	};
	const service = new ChapterSourceService(
		sourceRepository as unknown as IChapterSourceRepository,
		websiteService as unknown as WebsiteService,
		scanGroupService as unknown as ScanGroupService,
	);

	const source = (url: string, failedAt: Date | null = null) =>
		({
			id: url,
			chapterId: 'c1',
			url,
			specificSelector: '.pages',
			scanGroups: [{ name: 'Beta' }],
			failedAt,
		}) as ChapterSource;
	const chapterOf = (originalUrl: string) => ({
		id: 'c1',
		originalUrl,
		specificSelector: null as string | null,
		pages: [] as unknown[],
	});

	beforeEach(() => {
		jest.clearAllMocks();
		jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
		for (const host of Object.keys(priorities)) delete priorities[host];
		Object.assign(priorities, { 'a.com': 0, 'b.com': 0 });
		inactiveHosts.clear();
		sourceRepository.findByChapterId.mockResolvedValue([]);
		sourceRepository.switchTo.mockResolvedValue(true);
		scanGroupService.findOrCreateIds.mockResolvedValue(['g2']);
	});

	describe('useBestSource', () => {
		it('downloads from the preferred website, with its selector and credits', async () => {
			priorities['b.com'] = 5;
			const preferred = source('https://b.com/1');
			sourceRepository.findByChapterId.mockResolvedValue([preferred]);
			const chapter = chapterOf('https://a.com/1');

			await service.useBestSource(chapter);

			expect(sourceRepository.switchTo).toHaveBeenCalledWith({
				chapterId: 'c1',
				fromUrl: 'https://a.com/1',
				source: preferred,
				scanGroupIds: ['g2'],
			});
			expect(chapter).toMatchObject({
				originalUrl: 'https://b.com/1',
				specificSelector: '.pages',
			});
		});

		it('tries the next website after the current one fails', async () => {
			priorities['a.com'] = 5;
			sourceRepository.findByChapterId.mockResolvedValue([
				source('https://a.com/1', new Date()),
				source('https://b.com/1'),
			]);
			const chapter = chapterOf('https://a.com/1');

			await service.useBestSource(chapter);

			expect(chapter.originalUrl).toBe('https://b.com/1');
		});

		it('does nothing when the priorities are equal', async () => {
			sourceRepository.findByChapterId.mockResolvedValue([
				source('https://b.com/1'),
			]);

			await service.useBestSource(chapterOf('https://a.com/1'));

			expect(sourceRepository.switchTo).not.toHaveBeenCalled();
		});

		it('keeps the source of a chapter that already has pages', async () => {
			priorities['b.com'] = 5;
			sourceRepository.findByChapterId.mockResolvedValue([
				source('https://b.com/1'),
			]);

			await service.useBestSource({
				...chapterOf('https://a.com/1'),
				pages: [{}],
			});

			expect(sourceRepository.switchTo).not.toHaveBeenCalled();
		});

		it('keeps the URL when someone changed the chapter meanwhile', async () => {
			priorities['b.com'] = 5;
			sourceRepository.findByChapterId.mockResolvedValue([
				source('https://b.com/1'),
			]);
			sourceRepository.switchTo.mockResolvedValue(false);
			const chapter = chapterOf('https://a.com/1');

			await service.useBestSource(chapter);

			expect(chapter.originalUrl).toBe('https://a.com/1');
		});
	});

	describe('rankSources', () => {
		it('lists the current source, then the others by the priority of their website', async () => {
			Object.assign(priorities, { 'b.com': 1, 'c.com': 5 });
			sourceRepository.findByChapterId.mockResolvedValue([
				source('https://b.com/1'),
				source('https://c.com/1'),
			]);

			const ranked = await service.rankSources(
				chapterOf('https://a.com/1'),
			);

			expect(
				ranked.map(({ id, url, isCurrent }) => [id, url, isCurrent]),
			).toEqual([
				[null, 'https://a.com/1', true],
				['https://c.com/1', 'https://c.com/1', false],
				['https://b.com/1', 'https://b.com/1', false],
			]);
		});

		it('lists nothing for a chapter that a person uploaded', async () => {
			expect(
				await service.rankSources({
					...chapterOf(''),
					originalUrl: null,
				}),
			).toEqual([]);
		});
	});

	describe('timeToWait', () => {
		const newChapter = {
			id: 'c1',
			originalUrl: 'https://a.com/1',
			bookUrls: ['https://a.com/book', 'https://b.com/book'],
		};

		beforeEach(() => {
			priorities['b.com'] = 5;
			sourceRepository.findFirstDownload.mockResolvedValue(newChapter);
		});

		it('waits while the preferred website did not list the chapter', async () => {
			expect(await service.timeToWait('c1', 0)).toBe(10_000);
			expect(await service.timeToWait('c1', 55_000)).toBe(5_000);
		});

		it('gives up after one minute', async () => {
			expect(await service.timeToWait('c1', 60_000)).toBe(0);
		});

		it('stops waiting once the preferred website listed it', async () => {
			sourceRepository.findByChapterId.mockResolvedValue([
				source('https://b.com/1'),
			]);

			expect(await service.timeToWait('c1', 0)).toBe(0);
		});

		it('does not wait when the priorities are equal', async () => {
			priorities['b.com'] = 0;

			expect(await service.timeToWait('c1', 0)).toBe(0);
		});

		// An inactive website is never asked for its list.
		it('does not wait for a preferred website that is inactive', async () => {
			inactiveHosts.add('b.com');

			expect(await service.timeToWait('c1', 0)).toBe(0);
		});

		it('waits for a website when the better one that listed the chapter is inactive', async () => {
			priorities['a.com'] = 9;
			inactiveHosts.add('a.com');

			expect(await service.timeToWait('c1', 0)).toBe(10_000);
		});

		it.each([
			['was tried before or has pages', null],
			[
				'has one website',
				{ ...newChapter, bookUrls: ['https://b.com/book'] },
			],
		])('does not wait for a chapter that %s', async (_case, chapter) => {
			sourceRepository.findFirstDownload.mockResolvedValue(chapter);

			expect(await service.timeToWait('c1', 0)).toBe(0);
		});
	});

	it('does not keep a URL that the database would cut', async () => {
		const url = `https://b.com/${'x'.repeat(500)}`;

		await service.keepListed([
			{ chapterId: 'c1', url, listedIndex: 1, scanGroups: null },
		]);

		expect(sourceRepository.add).toHaveBeenCalledWith([]);
	});

	it('records the failure of a chapter without an alternative, which may be listed later', async () => {
		await service.markFailed('c1', 'https://a.com/1');

		expect(sourceRepository.markFailed).toHaveBeenCalledWith(
			'c1',
			'https://a.com/1',
		);
	});

	it('has no failure to record for a chapter without a page', async () => {
		await service.markFailed('c1', null);

		expect(sourceRepository.markFailed).not.toHaveBeenCalled();
	});
});
