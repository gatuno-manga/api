import {
	ChapterCredit,
	IScanGroupRepository,
	UncreditedChapter,
} from '@books/application/ports/scan-group-repository.interface';
import { ScanGroup as DomainScanGroup } from '@books/domain/entities/scan-group';
import {
	Chapter,
	SCAN_GROUPS_JOIN_TABLE,
} from '@books/infrastructure/database/entities/chapter.entity';
import { ScanGroup } from '@books/infrastructure/database/entities/scan-group.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';

/** A replica may not have the rows that were just written. */
const CURRENT_READ = 'force_master';

@Injectable()
export class TypeOrmScanGroupRepositoryAdapter implements IScanGroupRepository {
	constructor(
		@InjectRepository(ScanGroup)
		private readonly scanGroups: Repository<ScanGroup>,
		@InjectRepository(Chapter)
		private readonly chapters: Repository<Chapter>,
	) {}

	async findOrCreate(
		groups: Omit<DomainScanGroup, 'id'>[],
	): Promise<DomainScanGroup[]> {
		if (groups.length === 0) return [];

		const known = await this.findByNames(groups);
		const knownNames = new Set(known.map(({ name }) => name));
		const missing = groups.filter(({ name }) => !knownNames.has(name));
		// Even ignored, an INSERT locks: parallel downloads would deadlock on it.
		if (missing.length === 0) return known;

		// Two books of the same group can be scraped at once.
		await this.scanGroups
			.createQueryBuilder()
			.insert()
			.values(missing)
			.orIgnore()
			.updateEntity(false)
			.execute();

		return this.findByNames(groups);
	}

	private findByNames(
		groups: Omit<DomainScanGroup, 'id'>[],
	): Promise<ScanGroup[]> {
		return this.scanGroups.find({
			where: { name: In(groups.map(({ name }) => name)) },
			comment: CURRENT_READ,
		});
	}

	async findUncreditedChapters(bookId: string): Promise<UncreditedChapter[]> {
		const chapters = await this.chapters.find({
			select: { id: true, originalUrl: true },
			where: {
				book: { id: bookId },
				originalUrl: Not(IsNull()),
				scanGroups: { id: IsNull() },
			},
			comment: CURRENT_READ,
		});
		return chapters as UncreditedChapter[];
	}

	async credit(credits: ChapterCredit[]): Promise<void> {
		if (credits.length === 0) return;

		await this.chapters.manager
			.createQueryBuilder()
			.insert()
			.into(SCAN_GROUPS_JOIN_TABLE, ['chapterId', 'scanGroupId'])
			.values(credits)
			.orIgnore()
			.execute();
	}
}
