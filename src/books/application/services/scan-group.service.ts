import {
	ChapterCredit,
	IScanGroupRepository,
	I_SCAN_GROUP_REPOSITORY,
} from '@books/application/ports/scan-group-repository.interface';
import { ScanGroup } from '@books/domain/entities/scan-group';
import { normalizeUrl } from '@common/utils/url.utils';
import { Inject, Injectable } from '@nestjs/common';

export interface ScrapedScanGroup {
	name: string;
	url?: string | null;
}

export interface CreditedChapter {
	url: string;
	scanGroups?: ScrapedScanGroup[];
}

const MAX_NAME_LENGTH = 255;
const MAX_URL_LENGTH = 500;

@Injectable()
export class ScanGroupService {
	constructor(
		@Inject(I_SCAN_GROUP_REPOSITORY)
		private readonly scanGroupRepository: IScanGroupRepository,
	) {}

	/**
	 * Credits the groups that the website gives for each chapter. A chapter that
	 * already credits a group is left as it is.
	 */
	async creditChapters(
		bookId: string,
		scrapedChapters: CreditedChapter[],
	): Promise<void> {
		const groupsByUrl = this.groupsByChapterUrl(scrapedChapters);
		if (groupsByUrl.size === 0) return;

		const chapters =
			await this.scanGroupRepository.findUncreditedChapters(bookId);
		const pending = chapters.flatMap(({ id, originalUrl }) =>
			(groupsByUrl.get(normalizeUrl(originalUrl)) ?? []).map((group) => ({
				chapterId: id,
				group,
			})),
		);
		if (pending.length === 0) return;

		const idsByName = await this.idsByName(
			pending.map(({ group }) => group),
		);
		const credits = pending.flatMap(
			({ chapterId, group }): ChapterCredit[] => {
				const scanGroupId = idsByName.get(group.name);
				return scanGroupId ? [{ chapterId, scanGroupId }] : [];
			},
		);
		await this.scanGroupRepository.credit(credits);
	}

	/** Answers the ids of the groups that a website gives for one chapter. */
	async findOrCreateIds(scanGroups: unknown): Promise<string[]> {
		const groups = this.readGroups(scanGroups);
		if (groups.length === 0) return [];
		return [...(await this.idsByName(groups)).values()];
	}

	private groupsByChapterUrl(
		chapters: CreditedChapter[],
	): Map<string, Omit<ScanGroup, 'id'>[]> {
		const groupsByUrl = new Map<string, Omit<ScanGroup, 'id'>[]>();
		for (const { url, scanGroups } of chapters) {
			const groups = this.readGroups(scanGroups);
			if (groups.length > 0) groupsByUrl.set(normalizeUrl(url), groups);
		}
		return groupsByUrl;
	}

	/** The groups come from a website's script, so nothing about them is certain. */
	private readGroups(scanGroups: unknown): Omit<ScanGroup, 'id'>[] {
		if (!Array.isArray(scanGroups)) return [];
		return scanGroups.flatMap((group: Partial<ScrapedScanGroup> | null) => {
			const name = String(group?.name ?? '')
				.trim()
				.slice(0, MAX_NAME_LENGTH);
			return name ? [{ name, url: this.readUrl(group?.url) }] : [];
		});
	}

	private readUrl(url: unknown): string | null {
		if (typeof url !== 'string' || url.length > MAX_URL_LENGTH) return null;
		return /^https?:\/\//i.test(url) && URL.canParse(url) ? url : null;
	}

	private async idsByName(
		groups: Omit<ScanGroup, 'id'>[],
	): Promise<Map<string, string>> {
		const uniqueGroups = new Map(
			groups.map((group) => [group.name, group]),
		);
		const saved = await this.scanGroupRepository.findOrCreate([
			...uniqueGroups.values(),
		]);
		return new Map(saved.map(({ name, id }) => [name, id]));
	}
}
