import { ICoverRepository } from '@books/application/ports/cover-repository.interface';
import { Cover as DomainCover } from '@books/domain/entities/cover';
import { Cover as InfrastructureCover } from '@books/infrastructure/database/entities/cover.entity';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ImageMetadata } from '@src/common/domain/value-objects/image-metadata.vo';
import {
	ImageVariant,
	mergeVariants,
} from '@src/common/domain/value-objects/image-variant.vo';
import {
	EntityManager,
	FindOptionsOrder,
	FindOptionsWhere,
	In,
	Not,
	Repository,
} from 'typeorm';

@Injectable()
export class TypeOrmCoverRepositoryAdapter implements ICoverRepository {
	private readonly repository: Repository<InfrastructureCover>;

	constructor(
		@InjectRepository(InfrastructureCover)
		repository: Repository<InfrastructureCover>,
		@Optional()
		entityManager?: EntityManager,
	) {
		this.repository = entityManager
			? entityManager.getRepository(InfrastructureCover)
			: repository;
	}

	async findById(
		id: string,
		relations?: string[],
	): Promise<DomainCover | null> {
		const cover = await this.repository.findOne({
			where: { id } as FindOptionsWhere<InfrastructureCover>,
			relations,
		});
		if (!cover) return null;
		const domainCover = new DomainCover();
		Object.assign(domainCover, cover);
		return domainCover;
	}

	async save(cover: DomainCover): Promise<DomainCover> {
		if (cover.id) {
			await this.repository.update(cover.id, {
				url: cover.url,
				title: cover.title,
				index: cover.index,
				metadata: cover.metadata,
				variants: cover.variants,
				imageHash: cover.imageHash,
				originalUrl: cover.originalUrl,
				sourceUrl: cover.sourceUrl,
				selected: cover.selected,
				autoSelected: cover.autoSelected,
				scrapingStatus: cover.scrapingStatus,
				retries: cover.retries,
				failureReportedAt: cover.failureReportedAt,
			} as Parameters<Repository<InfrastructureCover>['update']>[1]);
			return cover;
		}
		const entity = this.repository.create();
		Object.assign(entity, cover);
		const saved = await this.repository.save(entity);
		const result = new DomainCover();
		Object.assign(result, saved);
		return result;
	}

	async saveAll(covers: DomainCover[]): Promise<DomainCover[]> {
		const entities = covers.map((c) => {
			const entity = this.repository.create();
			Object.assign(entity, c);
			return entity;
		});
		const saved = await this.repository.save(entities);
		return saved.map((s) => {
			const result = new DomainCover();
			Object.assign(result, s);
			return result;
		});
	}

	async delete(id: string): Promise<void> {
		await this.repository.delete(id);
	}

	async softDelete(id: string): Promise<void> {
		await this.repository.softDelete(id);
	}

	async softRemove(cover: DomainCover): Promise<void> {
		const entity = this.repository.create();
		Object.assign(entity, cover);
		await this.repository.softRemove(entity);
	}

	async find(criteria: Partial<DomainCover>): Promise<DomainCover[]> {
		const covers = await this.repository.find({
			where: criteria as FindOptionsWhere<InfrastructureCover>,
		});
		return covers.map((c) => {
			const result = new DomainCover();
			Object.assign(result, c);
			return result;
		});
	}

	async findByBookId(
		bookId: string,
		comment?: string,
	): Promise<DomainCover[]> {
		const covers = await this.repository.find({
			where: {
				book: { id: bookId },
			} as FindOptionsWhere<InfrastructureCover>,
			order: {
				index: 'ASC',
			} as FindOptionsOrder<InfrastructureCover>,
			comment,
		});
		return covers.map((c) => {
			const result = new DomainCover();
			Object.assign(result, c);
			return result;
		});
	}

	async findByBookIds(bookIds: string[]): Promise<DomainCover[]> {
		const covers = await this.repository.find({
			where: {
				book: { id: In(bookIds) },
			} as FindOptionsWhere<InfrastructureCover>,
			relations: ['book'],
			order: {
				index: 'ASC',
			} as FindOptionsOrder<InfrastructureCover>,
		});
		return covers.map((c) => {
			const result = new DomainCover();
			Object.assign(result, c);
			return result;
		});
	}

	create(data: Partial<DomainCover>): DomainCover {
		const entity = this.repository.create();
		Object.assign(entity, data);
		const result = new DomainCover();
		Object.assign(result, entity);
		return result;
	}

	async update(
		criteria: Partial<DomainCover>,
		data: Partial<DomainCover>,
	): Promise<void> {
		await this.repository.update(
			criteria as FindOptionsWhere<InfrastructureCover>,
			data as Parameters<Repository<InfrastructureCover>['update']>[1],
		);
	}

	async updateBatch(
		updates: {
			oldPath: string;
			newPath: string;
			metadata?: unknown;
			originalUrl?: string;
			variants?: ImageVariant[];
		}[],
	): Promise<void> {
		// Legacy rows store url with the "books/" bucket prefix while backfill events strip it.
		const oldPaths = updates.flatMap((u) =>
			u.oldPath.startsWith('processing/') ||
			u.oldPath.startsWith('books/')
				? [u.oldPath]
				: [u.oldPath, `books/${u.oldPath}`],
		);
		const originalUrls = updates
			.map((u) => u.originalUrl)
			.filter(Boolean) as string[];

		const covers = await this.repository.find({
			where: [
				{ url: In(oldPaths) },
				...(originalUrls.length > 0
					? [{ originalUrl: In(originalUrls) }]
					: []),
			] as unknown as FindOptionsWhere<InfrastructureCover>[],
			comment: 'force_master',
		});

		for (const cover of covers) {
			const update = updates.find(
				(u) =>
					(u.originalUrl && u.originalUrl === cover.originalUrl) ||
					u.oldPath === cover.url ||
					`books/${u.oldPath}` === cover.url,
			);
			if (update) {
				// Um reprocessamento parcial traz só as larguras que faltavam.
				const isSameImage =
					cover.url === update.newPath ||
					cover.url === `books/${update.newPath}`;
				await this.repository.update(cover.id, {
					url: update.newPath,
					...(update.metadata
						? { metadata: update.metadata as ImageMetadata }
						: {}),
					...(update.variants
						? {
								variants: isSameImage
									? mergeVariants(
											cover.variants,
											update.variants,
										)
									: update.variants,
							}
						: {}),
				} as Parameters<Repository<InfrastructureCover>['update']>[1]);
			}
		}
	}

	async reselect(
		bookId: string,
		choose: (covers: DomainCover[]) => DomainCover | null,
	): Promise<string | null> {
		return this.showChosen(bookId, choose, (chosen) => ({
			autoSelected: !chosen.selected || chosen.autoSelected,
		}));
	}

	async select(bookId: string, coverId: string): Promise<boolean> {
		const selectedId = await this.showChosen(
			bookId,
			(covers) => covers.find(({ id }) => id === coverId) ?? null,
			() => ({ autoSelected: false }),
		);
		return selectedId !== null;
	}

	/** Locks the covers, so that two choices of the same book never mix. */
	private async showChosen(
		bookId: string,
		choose: (covers: DomainCover[]) => DomainCover | null,
		origin: (chosen: DomainCover) => Pick<DomainCover, 'autoSelected'>,
	): Promise<string | null> {
		return this.repository.manager.transaction(async (manager) => {
			const repository = manager.getRepository(InfrastructureCover);
			const covers = await repository.find({
				where: { book: { id: bookId } },
				order: { index: 'ASC' },
				lock: { mode: 'pessimistic_write' },
			});
			const chosen = choose(
				covers.map((cover) => Object.assign(new DomainCover(), cover)),
			);
			if (!chosen) return null;

			await repository.update(
				{ book: { id: bookId }, id: Not(chosen.id) },
				{ selected: false, autoSelected: false },
			);
			await repository.update(chosen.id, {
				selected: true,
				...origin(chosen),
			});
			return chosen.id;
		});
	}

	async findStuckCovers(hours: number): Promise<DomainCover[]> {
		const covers = await this.repository
			.createQueryBuilder('cover')
			.leftJoinAndSelect('cover.book', 'book')
			.where('cover.scrapingStatus IN (:...statuses)', {
				statuses: ['process', 'error'],
			})
			.andWhere(
				'cover.updatedAt < DATE_SUB(NOW(), INTERVAL :hours HOUR)',
				{ hours },
			)
			.getMany();

		return covers.map((c) => {
			const result = new DomainCover();
			Object.assign(result, c);
			return result;
		});
	}
}
