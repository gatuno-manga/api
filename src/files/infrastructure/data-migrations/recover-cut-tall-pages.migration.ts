import { DataMigration } from '@/infrastructure/data-migrations/data-migration.interface';
import { DataMigrationRunner } from '@/infrastructure/data-migrations/data-migration.runner';
import {
	IPageRepository,
	I_PAGE_REPOSITORY,
	PageImage,
} from '@books/application/ports/page-repository.interface';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import type { StoragePort } from '@files/application/ports/storage.port';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, MoreThan, Repository } from 'typeorm';

const FIRST_PART_SUFFIX = '_part1.webp';
const BATCH_SIZE = 500;

/**
 * The file-processor splits a tall image into `_part1`, `_part2`…, and the API
 * used to store only the first part. The other files are still in the bucket.
 */
@Injectable()
export class RecoverCutTallPagesMigration
	implements DataMigration, OnModuleInit
{
	readonly name = '20261231000000-recover-cut-tall-pages';
	private readonly logger = new Logger(RecoverCutTallPagesMigration.name);

	constructor(
		private readonly runner: DataMigrationRunner,
		@InjectRepository(Page)
		private readonly pages: Repository<Page>,
		@Inject(I_PAGE_REPOSITORY)
		private readonly pageRepository: IPageRepository,
		@Inject('STORAGE_PORT')
		private readonly storage: StoragePort,
	) {}

	onModuleInit(): void {
		this.runner.register(this);
	}

	async run(): Promise<void> {
		let recovered = 0;
		let withoutOtherParts = 0;
		let withoutFile = 0;

		for await (const page of this.firstParts()) {
			const otherParts = await this.findOtherParts(page.path);
			if (otherParts.length > 0) {
				await this.pageRepository.updateBatch([
					{
						oldPath: page.path,
						newPath: page.path,
						parts: [
							{ path: page.path, metadata: page.metadata },
							...otherParts,
						],
					},
				]);
				recovered++;
			} else if (await this.isStored(page.path)) {
				withoutOtherParts++;
			} else {
				withoutFile++;
			}
		}

		// Finishing here would mark the migration as done against the wrong
		// storage, and the pages would never be recovered.
		if (withoutFile > 0 && recovered + withoutOtherParts === 0) {
			throw new Error(
				`None of the ${withoutFile} tall pages has its file in the "${StorageBucket.BOOKS}" bucket`,
			);
		}

		this.logger.log(
			`Tall pages checked: ${recovered} with all parts in place, ${withoutOtherParts} without other parts, ${withoutFile} without the file`,
		);
	}

	private async *firstParts(): AsyncGenerator<Page> {
		let lastId = 0;
		while (true) {
			const batch = await this.pages.find({
				where: {
					id: MoreThan(lastId),
					path: Like(`%\\${FIRST_PART_SUFFIX}`),
				},
				order: { id: 'ASC' },
				take: BATCH_SIZE,
				comment: 'force_master',
			});
			if (batch.length === 0) return;
			yield* batch;
			lastId = batch[batch.length - 1].id;
		}
	}

	private async findOtherParts(firstPart: string): Promise<PageImage[]> {
		const base = firstPart.slice(0, -FIRST_PART_SUFFIX.length);
		const parts: PageImage[] = [];
		for (let number = 2; ; number++) {
			const path = `${base}_part${number}.webp`;
			if (!(await this.isStored(path))) return parts;
			parts.push({ path });
		}
	}

	private isStored(path: string): Promise<boolean> {
		return this.storage.exists(path, StorageBucket.BOOKS);
	}
}
