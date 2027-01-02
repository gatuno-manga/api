import {
	ChapterNavigation,
	IChapterRepository,
	SiteCount,
} from '@books/application/ports/chapter-repository.interface';
import { DEFAULT_LANGUAGE_CODE } from '@books/domain/constants/chapter.constants';
import { Chapter as DomainChapter } from '@books/domain/entities/chapter';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import {
	ChapterCriteria,
	ChapterQueryOptions,
} from '@books/domain/types/criteria.types';
import { Chapter as InfrastructureChapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
	EntityManager,
	FindOptionsOrder,
	FindOptionsWhere,
	In,
	Repository,
} from 'typeorm';

/** Same host that the websites are registered with: see `toWebsiteHost`. */
const SITE_SQL = `TRIM(LEADING 'www.' FROM SUBSTRING_INDEX(SUBSTRING_INDEX(SUBSTRING_INDEX(chapter.originalUrl, '/', 3), '/', -1), ':', 1))`;

@Injectable()
export class TypeOrmChapterRepositoryAdapter implements IChapterRepository {
	private readonly logger = new Logger(TypeOrmChapterRepositoryAdapter.name);
	private readonly repository: Repository<InfrastructureChapter>;

	constructor(
		@InjectRepository(InfrastructureChapter)
		repository: Repository<InfrastructureChapter>,
		@Optional()
		entityManager?: EntityManager,
	) {
		this.repository = entityManager?.getRepository
			? entityManager.getRepository(InfrastructureChapter)
			: repository;
	}

	async findById(
		id: string,
		relations?: string[],
	): Promise<DomainChapter | null> {
		const chapter = await this.repository.findOne({
			where: { id },
			relations,
		});
		if (!chapter) return null;
		const result = new DomainChapter();
		Object.assign(result, chapter);
		return result;
	}

	async save(chapter: DomainChapter): Promise<DomainChapter> {
		const entity = this.repository.create() ?? {};
		Object.assign(entity, chapter);
		const saved = await this.repository.save(entity);
		const result = new DomainChapter();
		Object.assign(result, saved);
		return result;
	}

	async saveAll(chapters: DomainChapter[]): Promise<DomainChapter[]> {
		const entities = chapters.map((ch) => {
			const entity = this.repository.create();
			Object.assign(entity, ch);
			return entity;
		});
		const saved = await this.repository.save(entities);
		return saved.map((s) => {
			const result = new DomainChapter();
			Object.assign(result, s);
			return result;
		});
	}

	async update(id: string, data: Partial<DomainChapter>): Promise<void> {
		const updateData: Parameters<
			Repository<InfrastructureChapter>['update']
		>[1] = {};

		if (data.title !== undefined) updateData.title = data.title;
		if (data.languageCode !== undefined)
			updateData.languageCode = data.languageCode;
		if (data.index !== undefined) updateData.index = data.index;
		if (data.originalUrl !== undefined)
			updateData.originalUrl = data.originalUrl;
		if (data.contentType !== undefined)
			updateData.contentType = data.contentType;
		if (data.content !== undefined) updateData.content = data.content;
		if (data.contentFormat !== undefined)
			updateData.contentFormat = data.contentFormat;
		if (data.documentPath !== undefined)
			updateData.documentPath = data.documentPath;
		if (data.documentFormat !== undefined)
			updateData.documentFormat = data.documentFormat;
		if (data.scrapingStatus !== undefined)
			updateData.scrapingStatus = data.scrapingStatus;
		if (data.retries !== undefined) updateData.retries = data.retries;
		if (data.isFinal !== undefined) updateData.isFinal = data.isFinal;
		if (data.manualPages !== undefined)
			updateData.manualPages = data.manualPages;

		await this.repository.update(id, updateData);
	}

	async updateLocked(
		id: string,
		change: (chapter: DomainChapter) => Partial<DomainChapter> | null,
	): Promise<DomainChapter | null> {
		return this.repository.manager.transaction(async (manager) => {
			const current = await manager
				.getRepository(InfrastructureChapter)
				.findOne({
					where: { id },
					loadEagerRelations: false,
					lock: { mode: 'pessimistic_write' },
				});
			if (!current) return null;

			const data = change(Object.assign(new DomainChapter(), current));
			if (!data) return null;

			const chapters = new TypeOrmChapterRepositoryAdapter(
				this.repository,
				manager,
			);
			await chapters.update(id, data);
			return chapters.findById(id, ['book']);
		});
	}

	async delete(id: string): Promise<void> {
		await this.repository.delete(id);
	}

	async softDelete(id: string): Promise<void> {
		await this.repository.softDelete(id);
	}

	async softRemove(chapter: DomainChapter): Promise<void> {
		const entity = this.repository.create();
		Object.assign(entity, chapter);
		await this.repository.softRemove(entity);
	}

	async exists(id: string): Promise<boolean> {
		const count = await this.repository.count({ where: { id } });
		return count > 0;
	}

	async findByIds(ids: string[]): Promise<DomainChapter[]> {
		const chapters = await this.repository.find({
			where: { id: In(ids) },
		});
		return chapters.map((ch) => {
			const result = new DomainChapter();
			Object.assign(result, ch);
			return result;
		});
	}

	async findByBookIds(bookIds: string[]): Promise<DomainChapter[]> {
		const chapters = await this.repository.find({
			where: {
				book: { id: In(bookIds) },
			} as FindOptionsWhere<InfrastructureChapter>,
		});
		return chapters.map((ch) => {
			const result = new DomainChapter();
			Object.assign(result, ch);
			return result;
		});
	}

	async count(criteria?: ChapterCriteria): Promise<number> {
		return this.repository.count({
			where: (criteria ||
				{}) as unknown as FindOptionsWhere<InfrastructureChapter>,
		});
	}

	async findByBookId(
		bookId: string,
		options?: ChapterQueryOptions,
	): Promise<DomainChapter[]> {
		const order: FindOptionsOrder<InfrastructureChapter> = {};
		if (options?.order) {
			order.index = options.order;
		} else {
			order.index = 'ASC';
		}

		const chapters = await this.repository.find({
			where: {
				book: { id: bookId },
				languageCode: options?.languageCode || DEFAULT_LANGUAGE_CODE,
			} as FindOptionsWhere<InfrastructureChapter>,
			order,
			take: options?.limit,
			skip: options?.offset,
		});
		return chapters.map((ch) => {
			const result = new DomainChapter();
			Object.assign(result, ch);
			return result;
		});
	}

	async findOne(criteria: ChapterCriteria): Promise<DomainChapter | null> {
		const chapter = await this.repository.findOne({
			where: criteria as unknown as FindOptionsWhere<InfrastructureChapter>,
		});
		if (!chapter) return null;
		const result = new DomainChapter();
		Object.assign(result, chapter);
		return result;
	}

	async find(criteria: ChapterCriteria): Promise<DomainChapter[]> {
		const chapters = await this.repository.find({
			where: criteria as unknown as FindOptionsWhere<InfrastructureChapter>,
		});
		return chapters.map((ch) => {
			const result = new DomainChapter();
			Object.assign(result, ch);
			return result;
		});
	}

	async findWithRelations(
		id: string,
		relations: string[],
	): Promise<DomainChapter | null> {
		const chapter = await this.repository.findOne({
			where: { id },
			relations,
		});
		if (!chapter) return null;
		const result = new DomainChapter();
		Object.assign(result, chapter);
		return result;
	}

	async findChaptersByBookIdWithCursor(
		bookId: string,
		options: ChapterQueryOptions,
		userId?: string,
	): Promise<Record<string, unknown>[]> {
		const chaptersQuery = this.repository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId });

		if (options.languageCode && options.languageCode !== 'all') {
			chaptersQuery.andWhere('chapter.languageCode = :languageCode', {
				languageCode: options.languageCode,
			});
		}

		const direction = options.order || 'ASC';

		if (options.after) {
			const operator = direction === 'DESC' ? '<' : '>';
			chaptersQuery.andWhere(
				`(chapter.index ${operator} :afterIndex OR (chapter.index = :afterIndex AND (chapter.languageCode ${operator} :afterLanguageCode OR (chapter.languageCode = :afterLanguageCode AND chapter.id ${operator} :afterId))))`,
				{
					afterIndex: options.after.index,
					afterLanguageCode: options.after.languageCode,
					afterId: options.after.id,
				},
			);
		}

		chaptersQuery
			.orderBy('chapter.index', direction)
			.addOrderBy('chapter.languageCode', direction)
			.addOrderBy('chapter.id', direction);

		if (options.limit) {
			chaptersQuery.limit(options.limit);
		}

		if (!userId) {
			const result = await chaptersQuery.getMany();
			this.logger.debug(`Found ${result.length} chapters (no userId)`);
			return result.map((ch) => {
				const res: Record<string, unknown> = {};
				Object.assign(res, ch);
				return res;
			});
		}

		chaptersQuery.addSelect(
			(qb) =>
				qb
					.select('COUNT(cr.id)')
					.from('chapters_read', 'cr')
					.where('cr.chapterId = chapter.id')
					.andWhere('cr.userId = :userid', { userid: userId }),
			'readCount',
		);

		const result = await chaptersQuery.getRawMany();
		this.logger.debug(`Found ${result.length} chapters (with userId)`);
		return result as Record<string, unknown>[];
	}

	async findChaptersWithError(bookId: string): Promise<DomainChapter[]> {
		const chapters = await this.repository
			.createQueryBuilder('ch')
			.where('ch.bookId = :bookId', { bookId: bookId })
			.select(['ch.id', 'ch.title', 'ch.scrapingStatus'])
			.getMany();
		return chapters.map((ch) => {
			const result = new DomainChapter();
			Object.assign(result, ch);
			return result;
		});
	}

	async findAvailableLanguagesByBookId(bookId: string): Promise<string[]> {
		const results = await this.repository
			.createQueryBuilder('chapter')
			.select('DISTINCT(chapter.languageCode)', 'languageCode')
			.where('chapter.bookId = :bookId', { bookId })
			.getRawMany();

		return results.map((r) => r.languageCode).filter(Boolean);
	}

	async findWithNavigation(id: string): Promise<ChapterNavigation | null> {
		const chapter = await this.repository
			.createQueryBuilder('chapter')
			.leftJoinAndSelect('chapter.book', 'book')
			.leftJoinAndSelect('chapter.pages', 'pages')
			.where('chapter.id = :id', { id })
			.getOne();

		if (!chapter) return null;

		const previousChapter = await this.repository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId: chapter.book.id })
			.andWhere('chapter.languageCode = :languageCode', {
				languageCode: chapter.languageCode,
			})
			.andWhere('chapter.index < :currentIndex', {
				currentIndex: chapter.index,
			})
			.orderBy('chapter.index', 'DESC')
			.select(['chapter.id'])
			.getOne();

		const nextChapter = await this.repository
			.createQueryBuilder('chapter')
			.where('chapter.bookId = :bookId', { bookId: chapter.book.id })
			.andWhere('chapter.languageCode = :languageCode', {
				languageCode: chapter.languageCode,
			})
			.andWhere('chapter.index > :currentIndex', {
				currentIndex: chapter.index,
			})
			.orderBy('chapter.index', 'ASC')
			.select(['chapter.id'])
			.getOne();

		const domainChapter = new DomainChapter();
		Object.assign(domainChapter, chapter);

		return {
			chapter: domainChapter,
			previousId: previousChapter?.id,
			nextId: nextChapter?.id,
			totalChapters: chapter.book?.totalChapters ?? 0,
		};
	}

	create(data: Partial<DomainChapter>): DomainChapter {
		const entity = this.repository.create();
		Object.assign(entity, data);
		const result = new DomainChapter();
		Object.assign(result, entity);
		return result;
	}

	createQueryBuilder(alias: string): unknown {
		return this.repository.createQueryBuilder(alias);
	}

	async findStuckChapters(hours: number): Promise<DomainChapter[]> {
		const chapters = await this.repository
			.createQueryBuilder('chapter')
			.leftJoinAndSelect('chapter.book', 'book')
			.where('chapter.scrapingStatus IN (:...statuses)', {
				statuses: ['process', 'error'],
			})
			.andWhere(
				'chapter.updatedAt < DATE_SUB(NOW(), INTERVAL :hours HOUR)',
				{ hours },
			)
			.getMany();

		return chapters.map((c) => {
			const result = new DomainChapter();
			Object.assign(result, c);
			return result;
		});
	}

	async findInProcess(
		page: number,
		limit: number,
		site?: string,
	): Promise<DomainChapter[]> {
		const queryBuilder = this.inProcessQuery()
			.select([
				'chapter.id',
				'chapter.title',
				'chapter.index',
				'chapter.originalUrl',
				'chapter.updatedAt',
				'book.id',
				'book.title',
			])
			.orderBy('chapter.updatedAt', 'ASC')
			.addOrderBy('chapter.id', 'ASC')
			.offset((page - 1) * limit)
			.limit(limit);
		if (site) queryBuilder.andWhere(`${SITE_SQL} = :site`, { site });

		return (await queryBuilder.getMany()) as unknown as DomainChapter[];
	}

	async countInProcessBySite(): Promise<SiteCount[]> {
		const rows = await this.inProcessQuery()
			.select(SITE_SQL, 'site')
			.addSelect('COUNT(chapter.id)', 'count')
			.groupBy('site')
			.orderBy('count', 'DESC')
			.getRawMany<{ site: string | null; count: string }>();
		return rows.map(({ site, count }) => ({ site, count: Number(count) }));
	}

	private inProcessQuery() {
		return this.repository
			.createQueryBuilder('chapter')
			.innerJoin('chapter.book', 'book')
			.where('chapter.scrapingStatus = :status', {
				status: ScrapingStatus.PROCESS,
			});
	}
}
