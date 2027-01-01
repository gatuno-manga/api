import {
	IChapterSourceRepository,
	I_CHAPTER_SOURCE_REPOSITORY,
	ListedSource,
	NewChapterSource,
} from '@books/application/ports/chapter-source-repository.interface';
import { ChapterSource } from '@books/domain/entities/chapter-source';
import {
	SourceCandidate,
	findBestSource,
} from '@books/domain/policies/chapter-source.policy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { WebsiteService } from '@websites/application/services/website.service';
import { ScanGroupService } from './scan-group.service';

const MAX_URL_LENGTH = 500;

/** How long a new chapter waits for a website with a higher priority. */
const MAX_WAIT_MS = 60_000;
const WAIT_STEP_MS = 10_000;

interface ScrapedFrom {
	id: string;
	originalUrl: string | null;
	specificSelector: string | null;
	pages?: unknown[];
}

export interface RankedSource
	extends Pick<
		ChapterSource,
		'url' | 'specificSelector' | 'failedAt' | 'triedAt'
	> {
	/** Null for a current source that was never recorded, as in older chapters. */
	id: string | null;
	priority: number;
	isActive: boolean;
	isCurrent: boolean;
}

interface KnownSource extends SourceCandidate {
	source: ChapterSource | null;
}

@Injectable()
export class ChapterSourceService {
	private readonly logger = new Logger(ChapterSourceService.name);

	constructor(
		@Inject(I_CHAPTER_SOURCE_REPOSITORY)
		private readonly sourceRepository: IChapterSourceRepository,
		private readonly websiteService: WebsiteService,
		private readonly scanGroupService: ScanGroupService,
	) {}

	findByBookId(bookId: string): Promise<ListedSource[]> {
		return this.sourceRepository.findByBookId(bookId);
	}

	async forget(sources: ListedSource[]): Promise<void> {
		await this.sourceRepository.remove(sources.map(({ id }) => id));
	}

	findByChapterId(chapterId: string): Promise<ChapterSource[]> {
		return this.sourceRepository.findByChapterId(chapterId);
	}

	/** The current source, then the alternatives by the priority of their website. */
	async rankSources(chapter: ScrapedFrom): Promise<RankedSource[]> {
		const [current, ...alternatives] = await this.findCandidates(chapter);
		alternatives.sort((a, b) => b.priority - a.priority);
		// A chapter that a person uploaded has no current source.
		const sources = [current, ...alternatives].filter(({ url }) => url);
		return sources.map(({ source, url, priority, isActive, failedAt }) => ({
			id: source?.id ?? null,
			url,
			specificSelector: source?.specificSelector ?? null,
			priority,
			isActive,
			isCurrent: url === chapter.originalUrl,
			failedAt,
			triedAt: source?.triedAt ?? null,
		}));
	}

	/** Keeps the pages that the websites list for the chapters of a book. */
	async keepListed(sources: NewChapterSource[]): Promise<void> {
		await this.sourceRepository.add(
			sources.filter(({ url }) => url.length <= MAX_URL_LENGTH),
		);
	}

	/**
	 * Milliseconds to wait before the download, because a website with a higher
	 * priority than the known ones did not list the chapter yet. Zero once the
	 * chapter waited long enough.
	 */
	async timeToWait(chapterId: string, waitedMs: number): Promise<number> {
		if (waitedMs >= MAX_WAIT_MS) return 0;

		const chapter =
			await this.sourceRepository.findFirstDownload(chapterId);
		if (!chapter || chapter.bookUrls.length < 2) return 0;

		const known = (await this.findCandidates(chapter)).filter(
			({ isActive }) => isActive,
		);
		const bestKnown = Math.max(0, ...known.map(({ priority }) => priority));
		const websites = await Promise.all(
			chapter.bookUrls.map((url) => this.findWebsite(url)),
		);
		const isBetterExpected = websites.some(
			({ isActive, priority }) => isActive && priority > bestKnown,
		);
		return isBetterExpected
			? Math.min(WAIT_STEP_MS, MAX_WAIT_MS - waitedMs)
			: 0;
	}

	/**
	 * Points the chapter to its best source before a download. A chapter that has
	 * pages keeps its source: another one could have fewer pages or worse images.
	 */
	async useBestSource(chapter: ScrapedFrom): Promise<void> {
		if (!chapter.originalUrl || chapter.pages?.length) return;

		const candidates = await this.findCandidates(chapter);
		if (candidates.length < 2) return;

		const source = findBestSource(candidates)?.source;
		if (!source || source.url === chapter.originalUrl) return;

		const hasSwitched = await this.sourceRepository.switchTo({
			chapterId: chapter.id,
			fromUrl: chapter.originalUrl,
			source,
			scanGroupIds: await this.scanGroupService.findOrCreateIds(
				source.scanGroups,
			),
		});
		if (!hasSwitched) return;

		this.logger.log(
			`Chapter ${chapter.id} changed its source from ${chapter.originalUrl} to ${source.url}`,
		);
		chapter.originalUrl = source.url;
		chapter.specificSelector = source.specificSelector;
	}

	/** Kept without an alternative too, because one may be listed later. */
	async markFailed(chapterId: string, url: string | null): Promise<void> {
		if (!url) return;
		await this.sourceRepository.markFailed(chapterId, url);
	}

	async clearFailures(chapterId: string): Promise<void> {
		await this.sourceRepository.clearFailures(chapterId);
	}

	/** The current source comes first, so that it wins a tie. */
	private async findCandidates(
		chapter: Pick<ScrapedFrom, 'id' | 'originalUrl'>,
	): Promise<KnownSource[]> {
		const sources = await this.sourceRepository.findByChapterId(chapter.id);
		const current = sources.find(({ url }) => url === chapter.originalUrl);
		const others = sources.filter((source) => source !== current);
		const ordered = [
			{
				url: chapter.originalUrl ?? '',
				source: current ?? null,
			},
			...others.map((source) => ({ url: source.url, source })),
		];
		return Promise.all(
			ordered.map(async ({ url, source }) => ({
				url,
				source,
				failedAt: source?.failedAt ?? null,
				...(await this.findWebsite(url)),
			})),
		);
	}

	private async findWebsite(
		url: string,
	): Promise<Pick<SourceCandidate, 'isActive' | 'priority'>> {
		const website = URL.canParse(url)
			? await this.websiteService.getByUrl(new URL(url).hostname)
			: null;
		return {
			isActive: website?.isActive ?? false,
			priority: website?.chapterPriority ?? 0,
		};
	}
}
