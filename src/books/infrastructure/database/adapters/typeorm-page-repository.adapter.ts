import {
	IPageRepository,
	PageImage,
} from '@books/application/ports/page-repository.interface';
import { Page as DomainPage } from '@books/domain/entities/page';
import { PageCriteria } from '@books/domain/types/criteria.types';
import { Chapter as InfrastructureChapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page as InfrastructurePage } from '@books/infrastructure/database/entities/page.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
	ImageMetadata,
	keepSource,
} from '@src/common/domain/value-objects/image-metadata.vo';
import {
	DeepPartial,
	EntityManager,
	FindOptionsWhere,
	In,
	Repository,
} from 'typeorm';

@Injectable()
export class TypeOrmPageRepositoryAdapter implements IPageRepository {
	constructor(
		@InjectRepository(InfrastructurePage)
		private readonly repository: Repository<InfrastructurePage>,
	) {}

	async findById(id: number): Promise<DomainPage | null> {
		const page = await this.repository.findOne({
			where: { id } as FindOptionsWhere<InfrastructurePage>,
		});
		return page as DomainPage | null;
	}

	async save(page: DomainPage): Promise<DomainPage> {
		const saved = await this.repository.save(
			page as unknown as InfrastructurePage,
		);
		return saved as DomainPage;
	}

	async saveAll(pages: DomainPage[]): Promise<DomainPage[]> {
		const saved = await this.repository.save(
			pages as unknown as InfrastructurePage[],
		);
		return saved as DomainPage[];
	}

	async delete(criteria: PageCriteria): Promise<void> {
		await this.repository.delete(
			criteria as FindOptionsWhere<InfrastructurePage>,
		);
	}

	async softDelete(criteria: PageCriteria): Promise<void> {
		await this.repository.softDelete(
			criteria as FindOptionsWhere<InfrastructurePage>,
		);
	}

	async softRemove(pages: DomainPage[]): Promise<void> {
		await this.repository.softRemove(
			pages as unknown as InfrastructurePage[],
		);
	}

	async findByChapterId(chapterId: string): Promise<DomainPage[]> {
		const pages = await this.repository.find({
			where: {
				chapter: { id: chapterId },
			} as FindOptionsWhere<InfrastructurePage>,
		});
		return pages as DomainPage[];
	}

	async count(criteria?: PageCriteria): Promise<number> {
		return this.repository.count({
			where: criteria as FindOptionsWhere<InfrastructurePage>,
		});
	}

	create(data: Partial<DomainPage>): DomainPage {
		const page = this.repository.create(
			data as DeepPartial<InfrastructurePage>,
		);
		return page as DomainPage;
	}

	async update(
		criteria: PageCriteria,
		data: Partial<DomainPage>,
	): Promise<void> {
		await this.repository.update(
			criteria as FindOptionsWhere<InfrastructurePage>,
			data as Parameters<Repository<InfrastructurePage>['update']>[1],
		);
	}

	async updateBatch(
		updates: {
			oldPath: string;
			newPath: string;
			metadata?: unknown;
			originalUrl?: string;
			parts?: PageImage[];
		}[],
	): Promise<void> {
		// Legacy rows store path with the "books/" bucket prefix while backfill events strip it.
		const oldPaths = updates.flatMap((u) =>
			u.oldPath.startsWith('processing/') ||
			u.oldPath.startsWith('books/')
				? [u.oldPath]
				: [u.oldPath, `books/${u.oldPath}`],
		);
		const pages = await this.repository.find({
			where: {
				path: In(oldPaths),
			} as FindOptionsWhere<InfrastructurePage>,
			loadRelationIds: { relations: ['chapter'], disableMixedMap: true },
			comment: 'force_master',
		});

		for (const page of pages) {
			const update = updates.find(
				(u) =>
					u.oldPath === page.path ||
					`books/${u.oldPath}` === page.path,
			);
			if (update?.parts) {
				await this.expandPage(page, update.parts);
				continue;
			}
			if (update) {
				await this.repository.update(page.id, {
					path: update.newPath,
					...(update.metadata
						? {
								metadata: keepSource(
									update.metadata as ImageMetadata,
									page.metadata,
								),
							}
						: {}),
				} as Parameters<Repository<InfrastructurePage>['update']>[1]);
			}
		}
	}

	async replaceChapterPages(
		chapterId: string,
		images: PageImage[],
	): Promise<void> {
		await this.repository.manager.transaction(async (manager) => {
			await this.lockChapter(manager, chapterId);
			await manager
				.getRepository(InfrastructureChapter)
				.update(chapterId, { manualPages: false });
			const repository = manager.getRepository(InfrastructurePage);
			const storedPages = await repository.find({
				where: { chapter: { id: chapterId } },
				order: { index: 'ASC' },
				withDeleted: true,
			});
			const activePages = storedPages.filter((page) => !page.deletedAt);

			if (activePages.length === images.length) {
				activePages.forEach((page, position) => {
					page.path = images[position].path;
					page.metadata = images[position].metadata ?? null;
				});
				await repository.save(activePages);
				return;
			}

			// A DELETE that matches no row still locks the gap, and two new
			// chapters finalized at the same time would deadlock on it.
			if (storedPages.length > 0) {
				await repository.delete({ chapter: { id: chapterId } });
			}
			await repository.save(
				images.map((image, position) =>
					repository.create({
						path: image.path,
						metadata: image.metadata ?? null,
						index: position + 1,
						chapter: { id: chapterId },
					}),
				),
			);
		});
	}

	/** Turns one page into `parts.length` consecutive pages, shifting the later ones. */
	private async expandPage(
		found: InfrastructurePage,
		parts: PageImage[],
	): Promise<void> {
		const chapterId = found.chapter.id;

		await this.repository.manager.transaction(async (manager) => {
			await this.lockChapter(manager, chapterId);
			const repository = manager.getRepository(InfrastructurePage);
			// Read again under the lock: the index may have been shifted, and the
			// path is gone if a redelivery or a re-scrape already replaced it.
			const page = await repository.findOne({
				where: { id: found.id, path: found.path },
			});
			if (!page) return;

			// The first part may already be the path of this page, so the path
			// alone does not tell whether the page was expanded before.
			const isExpanded = await repository.exists({
				where: { chapter: { id: chapterId }, path: parts[1].path },
				withDeleted: true,
			});
			if (isExpanded) return;

			// MySQL checks the unique key row by row, so the last page moves
			// first. Soft-deleted pages hold their index too and move along.
			await repository
				.createQueryBuilder()
				.update()
				.set({ index: () => `\`index\` + ${parts.length - 1}` })
				.where('chapterId = :chapterId', { chapterId })
				.andWhere('`index` > :index', { index: page.index })
				.orderBy('`index`', 'DESC')
				.execute();

			const [first, ...others] = parts;
			await repository.update(page.id, {
				path: first.path,
				metadata: first.metadata ?? null,
			});
			await repository.insert(
				others.map((part, position) => ({
					path: part.path,
					metadata: part.metadata ?? null,
					index: page.index + position + 1,
					chapter: { id: chapterId },
				})),
			);
		});
	}

	/** Serializes the writers that renumber the pages of a chapter. */
	private async lockChapter(
		manager: EntityManager,
		chapterId: string,
	): Promise<void> {
		await manager.getRepository(InfrastructureChapter).findOne({
			select: { id: true },
			where: { id: chapterId },
			withDeleted: true,
			loadEagerRelations: false,
			lock: { mode: 'pessimistic_write' },
		});
	}
}
