import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { IBookRepository } from '@books/application/ports/book-repository.interface';
import { FilterStrategy } from '@books/application/strategies/filter-strategy.interface';
import { resolveBookListRequest } from '@books/application/utils/book-list-cursor';
import { Book as DomainBook } from '@books/domain/entities/book';
import { BookOrderField } from '@books/domain/enums/book-order-field.enum';
import {
	AccessContext,
	BookCriteria,
	BookListPosition,
	PositionedBook,
} from '@books/domain/types/criteria.types';
import { Book as InfrastructureBook } from '@books/infrastructure/database/entities/book.entity';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OrderDirection } from 'src/common/enum/order-direction.enum';
import {
	DeepPartial,
	EntityManager,
	FindOptionsWhere,
	Repository,
	SelectQueryBuilder,
} from 'typeorm';

/** One column of the book list order, valued at a cursor position. */
type ListOrderKey = {
	column: string;
	direction: OrderDirection;
	nullable: boolean;
	value: string | number | null;
};

/** Exhaustive, so a new sort field cannot ship without its NULL placement. */
const NULLABLE_SORT_FIELD: Record<BookOrderField, boolean> = {
	[BookOrderField.TITLE]: false,
	[BookOrderField.PUBLICATION]: true,
	[BookOrderField.CREATED_AT]: false,
	[BookOrderField.UPDATED_AT]: false,
};

const LIST_TIMESTAMP_FORMAT = (column: string) =>
	`DATE_FORMAT(${column}, '%Y-%m-%d %H:%i:%s.%f')`;

@Injectable()
export class TypeOrmBookRepositoryAdapter implements IBookRepository {
	private readonly logger = new Logger(TypeOrmBookRepositoryAdapter.name);
	private readonly repository: Repository<InfrastructureBook>;

	constructor(
		@InjectRepository(InfrastructureBook)
		repository: Repository<InfrastructureBook>,
		@Optional()
		entityManager?: EntityManager,
	) {
		this.repository = entityManager
			? entityManager.getRepository(InfrastructureBook)
			: repository;
	}

	async findById(
		id: string,
		relations?: string[],
		comment?: string,
	): Promise<DomainBook | null> {
		const book = await this.repository.findOne({
			where: { id } as unknown as FindOptionsWhere<InfrastructureBook>,
			relations,
			comment,
		});
		return book as unknown as DomainBook;
	}

	async findByIdWithDetails(
		id: string,
		comment?: string,
	): Promise<DomainBook | null> {
		const queryBuilder = this.repository.createQueryBuilder('book');

		if (comment) {
			queryBuilder.comment(comment);
		}

		const book = await queryBuilder
			.leftJoinAndSelect('book.tags', 'tags')
			.leftJoinAndSelect('book.authors', 'authors')
			.leftJoinAndSelect(
				'authors.localizedBiographies',
				'localizedBiographies',
			)
			.leftJoinAndSelect('book.sensitiveContent', 'sensitiveContent')
			.leftJoinAndSelect(
				'book.localizedDescriptions',
				'localizedDescriptions',
			)
			.leftJoinAndSelect('book.alternativeTitles', 'alternativeTitles')
			.leftJoinAndSelect(
				'book.covers',
				'covers',
				'covers.selected = :selected',
				{ selected: true },
			)
			.where('book.id = :id', { id })
			.getOne();
		return book as unknown as DomainBook;
	}

	async save(book: DomainBook): Promise<DomainBook> {
		const infrastructureBook = book as unknown as InfrastructureBook;

		// Manually populate alternative_titles_text for FULLTEXT index
		const titles = [infrastructureBook.title];
		if (infrastructureBook.alternativeTitles?.length) {
			titles.push(
				...infrastructureBook.alternativeTitles.map((alt) => alt.title),
			);
		}
		if (infrastructureBook.searchTerms?.length) {
			titles.push(...infrastructureBook.searchTerms);
		}
		infrastructureBook.alternative_titles_text = titles.join(', ');

		const saved = await this.repository.save(infrastructureBook);
		return saved as unknown as DomainBook;
	}

	async update(id: string, data: Partial<DomainBook>): Promise<void> {
		const updateData = data as unknown as DeepPartial<InfrastructureBook>;

		// If title, alternativeTitles or searchTerms are being updated, we need to update alternative_titles_text
		if (data.title || data.alternativeTitles || data.searchTerms) {
			const existingBook = await this.repository.findOne({
				where: { id } as FindOptionsWhere<InfrastructureBook>,
				relations: ['alternativeTitles'],
			});

			if (existingBook) {
				const titles = [data.title || existingBook.title];

				if (data.alternativeTitles) {
					titles.push(
						...data.alternativeTitles.map((alt) => alt.title),
					);
				} else if (existingBook.alternativeTitles?.length) {
					titles.push(
						...existingBook.alternativeTitles.map(
							(alt) => alt.title,
						),
					);
				}

				if (data.searchTerms) {
					titles.push(...data.searchTerms);
				} else if (existingBook.searchTerms?.length) {
					titles.push(...existingBook.searchTerms);
				}

				updateData.alternative_titles_text = titles.join(', ');
			}
		}

		// Clean up transient properties and relations from updateData
		// These properties are handled separately or are virtual/transient
		const propertiesToRemove = [
			'description',
			'tags',
			'authors',
			'sensitiveContent',
			'covers',
			'alternativeTitles',
			'localizedDescriptions',
			'chapters',
		];

		for (const prop of propertiesToRemove) {
			if (prop in (updateData as Record<string, unknown>)) {
				delete (updateData as Record<string, unknown>)[prop];
			}
		}

		if (Object.keys(updateData as Record<string, unknown>).length === 0) {
			return;
		}

		await this.repository.update(
			id,
			updateData as Parameters<
				Repository<InfrastructureBook>['update']
			>[1],
		);
	}

	async delete(id: string): Promise<void> {
		await this.repository.delete(id);
	}

	async softDelete(id: string): Promise<void> {
		await this.repository.softDelete(id);
	}

	async exists(id: string): Promise<boolean> {
		return this.repository.exists({
			where: { id } as unknown as FindOptionsWhere<InfrastructureBook>,
		});
	}

	async count(criteria?: BookCriteria): Promise<number> {
		return this.repository.count({
			where: criteria as unknown as FindOptionsWhere<InfrastructureBook>,
		});
	}

	async findByTitle(title: string): Promise<DomainBook | null> {
		const book = await this.repository.findOne({
			where: { title } as unknown as FindOptionsWhere<InfrastructureBook>,
		});
		return book as unknown as DomainBook;
	}

	async findOne(criteria: BookCriteria): Promise<DomainBook | null> {
		const book = await this.repository.findOne({
			where: criteria as unknown as FindOptionsWhere<InfrastructureBook>,
		});
		return book as unknown as DomainBook;
	}

	async findWithFilters(
		options: BookPageOptionsDto,
		accessContext: AccessContext,
		filterStrategies: FilterStrategy[],
	): Promise<[DomainBook[], number]> {
		this.logger.debug(
			`findWithFilters options: ${JSON.stringify(options)}`,
		);
		this.logger.debug(`accessContext: ${JSON.stringify(accessContext)}`);

		const queryBuilder = await this.createFilteredListQuery(
			options,
			accessContext,
			filterStrategies,
		);
		if (!queryBuilder) return [[], 0];

		// 5. Pagination
		queryBuilder
			.skip((options.page - 1) * options.limit)
			.take(options.limit);

		this.logger.debug(`Generated SQL: ${queryBuilder.getSql()}`);

		try {
			const [books, total] = await queryBuilder.getManyAndCount();
			this.logger.debug(
				`Found ${books.length} books out of ${total} total`,
			);
			return [books as unknown as DomainBook[], total];
		} catch (error) {
			this.logger.error(
				`Error in findWithFilters: ${error instanceof Error ? error.message : String(error)}`,
				error instanceof Error ? error.stack : undefined,
			);
			return [[], 0];
		}
	}

	async findWithFiltersAfter(
		options: BookPageOptionsDto,
		accessContext: AccessContext,
		filterStrategies: FilterStrategy[],
		after: BookListPosition | null,
		take: number,
	): Promise<PositionedBook[]> {
		const queryBuilder = await this.createFilteredListQuery(
			options,
			accessContext,
			filterStrategies,
		);
		if (!queryBuilder) return [];

		if (after) {
			const keys = this.listOrderKeys(options, after);
			queryBuilder.andWhere(`(${this.afterKeysCondition(keys, 0)})`);
			for (const [index, key] of keys.entries()) {
				queryBuilder.setParameter(`cursorKey${index}`, key.value);
			}
		}

		// mysql2 turns DATETIME(6) into a millisecond Date; the cursor keeps
		// the database text so rows within the same millisecond are not skipped.
		queryBuilder
			.addSelect(
				LIST_TIMESTAMP_FORMAT('book.createdAt'),
				'cursor_created_at',
			)
			.addSelect(
				LIST_TIMESTAMP_FORMAT('book.updatedAt'),
				'cursor_updated_at',
			)
			.take(take);

		const { entities, raw } = await queryBuilder.getRawAndEntities<{
			book_id: string;
			cursor_created_at: string;
			cursor_updated_at: string;
		}>();
		const timestampsById = new Map(raw.map((row) => [row.book_id, row]));
		const { orderBy } = resolveBookListRequest(options);

		return entities.map((book) => {
			const timestamps = timestampsById.get(book.id);
			if (!timestamps) {
				throw new Error(
					`No list timestamps were read for book ${book.id}`,
				);
			}
			const createdAt = timestamps.cursor_created_at;
			const sortValueByField: Record<
				BookOrderField,
				string | number | null
			> = {
				[BookOrderField.TITLE]: book.title,
				[BookOrderField.PUBLICATION]: book.publication ?? null,
				[BookOrderField.CREATED_AT]: createdAt,
				[BookOrderField.UPDATED_AT]: timestamps.cursor_updated_at,
			};
			return {
				book: book as unknown as DomainBook,
				position: {
					sortValue: sortValueByField[orderBy],
					createdAt,
					id: book.id,
				},
			};
		});
	}

	/**
	 * The list query of `findWithFilters` without paging: joins, access policy,
	 * filter strategies and the list order. `null` when access blocks everything.
	 */
	private async createFilteredListQuery(
		options: BookPageOptionsDto,
		accessContext: AccessContext,
		filterStrategies: FilterStrategy[],
	): Promise<SelectQueryBuilder<InfrastructureBook> | null> {
		const queryBuilder = this.repository.createQueryBuilder('book');

		// 1. Join covers and multi-language relations
		queryBuilder
			.leftJoinAndSelect(
				'book.covers',
				'covers',
				'covers.selected = :selected',
				{ selected: true },
			)
			.leftJoinAndSelect(
				'book.localizedDescriptions',
				'localizedDescriptions',
			)
			.leftJoinAndSelect('book.alternativeTitles', 'alternativeTitles');

		// 2. Apply Access Policy Filters
		if (accessContext.blockedAll) {
			this.logger.debug('Blocked all by access context');
			return null;
		}
		this.applyAccessPolicy(queryBuilder, accessContext);

		// 3. Apply Filter Strategies
		for (const strategy of filterStrategies) {
			if (strategy.canApply(options)) {
				await strategy.apply(queryBuilder, options);
			}
		}

		if (
			'scrapingStatus' in options &&
			Array.isArray(options.scrapingStatus) &&
			options.scrapingStatus.length > 0
		) {
			queryBuilder.andWhere(
				'book.scrapingStatus IN (:...scrapingStatus)',
				{
					scrapingStatus: options.scrapingStatus,
				},
			);
		}

		// 4. Sorting: id last makes the order total, so ties never swap
		// between two pages.
		const { orderBy, order } = resolveBookListRequest(options);
		queryBuilder.orderBy(`book.${orderBy}`, order);
		if (orderBy !== BookOrderField.CREATED_AT) {
			queryBuilder.addOrderBy('book.createdAt', OrderDirection.DESC);
		}
		queryBuilder.addOrderBy('book.id', OrderDirection.DESC);

		return queryBuilder;
	}

	/** Keeps only the books the access context may list; `blockedAll` is the caller's. */
	private applyAccessPolicy(
		queryBuilder: SelectQueryBuilder<InfrastructureBook>,
		accessContext: AccessContext,
	): void {
		// Deny specific books
		if (accessContext.denyBookIds?.length) {
			queryBuilder.andWhere('book.id NOT IN (:...denyBookIds)', {
				denyBookIds: accessContext.denyBookIds,
			});
		}

		// Apply Max Weight Sensitive Content
		const maxWeight = accessContext.effectiveMaxWeightSensitiveContent;

		// Filter by sensitive content weight using NOT EXISTS pattern that preserves parameters
		queryBuilder.andWhere((qb) => {
			const subQuery = qb
				.subQuery()
				.select('1')
				.from('books_sensitive_content_sensitive_content', 'bsc')
				.innerJoin(
					'sensitive_content',
					'sc',
					'sc.id = bsc.sensitiveContentId',
				)
				.where('bsc.booksId = book.id')
				.andWhere('sc.weight > :maxWeight');

			if (accessContext.allowSensitiveContentIds?.length) {
				subQuery.andWhere('sc.id NOT IN (:...allowScIds)', {
					allowScIds: accessContext.allowSensitiveContentIds,
				});
			}

			return `NOT EXISTS ${subQuery.getQuery()}`;
		});
		queryBuilder.setParameter('maxWeight', maxWeight);
		if (accessContext.allowSensitiveContentIds?.length) {
			queryBuilder.setParameter(
				'allowScIds',
				accessContext.allowSensitiveContentIds,
			);
		}

		// Deny specific sensitive content IDs
		if (accessContext.denySensitiveContentIds?.length) {
			queryBuilder.andWhere((qb) => {
				const subQuery = qb
					.subQuery()
					.select('1')
					.from(
						'books_sensitive_content_sensitive_content',
						'dsc_bsc',
					)
					.where('dsc_bsc.booksId = book.id')
					.andWhere('dsc_bsc.sensitiveContentId IN (:...denyScIds)');
				return `NOT EXISTS ${subQuery.getQuery()}`;
			});
			queryBuilder.setParameter(
				'denyScIds',
				accessContext.denySensitiveContentIds,
			);
		}

		// Deny specific tag IDs
		if (accessContext.denyTagIds?.length) {
			queryBuilder.andWhere((qb) => {
				const subQuery = qb
					.subQuery()
					.select('1')
					.from('books_tags_tags', 'dt_bt')
					.where('dt_bt.booksId = book.id')
					.andWhere('dt_bt.tagsId IN (:...denyTagIds)');
				return `NOT EXISTS ${subQuery.getQuery()}`;
			});
			queryBuilder.setParameter('denyTagIds', accessContext.denyTagIds);
		}
	}

	/** The list order as keyset keys, valued at `position`. */
	private listOrderKeys(
		options: BookPageOptionsDto,
		position: BookListPosition,
	): ListOrderKey[] {
		const { orderBy, order } = resolveBookListRequest(options);
		const keys: ListOrderKey[] = [
			{
				column: `book.${orderBy}`,
				direction: order,
				nullable: NULLABLE_SORT_FIELD[orderBy],
				value: position.sortValue,
			},
		];
		if (orderBy !== BookOrderField.CREATED_AT) {
			keys.push({
				column: 'book.createdAt',
				direction: OrderDirection.DESC,
				nullable: false,
				value: position.createdAt,
			});
		}
		keys.push({
			column: 'book.id',
			direction: OrderDirection.DESC,
			nullable: false,
			value: position.id,
		});
		return keys;
	}

	/**
	 * Rows strictly after the cursor: after on key `index`, or equal on it and
	 * after on the remaining keys.
	 */
	private afterKeysCondition(keys: ListOrderKey[], index: number): string {
		const strictlyAfter = this.strictlyAfterCondition(keys[index], index);
		if (index === keys.length - 1) return strictlyAfter;

		const equal = this.equalCondition(keys[index], index);
		const rest = this.afterKeysCondition(keys, index + 1);
		return `${strictlyAfter} OR (${equal} AND (${rest}))`;
	}

	/** MySQL sorts NULL first in ASC and last in DESC. */
	private strictlyAfterCondition(key: ListOrderKey, index: number): string {
		const parameter = `:cursorKey${index}`;
		if (key.value === null) {
			if (key.direction === OrderDirection.ASC) {
				return `${key.column} IS NOT NULL`;
			}
			return '1 = 0';
		}
		if (key.direction === OrderDirection.ASC) {
			return `${key.column} > ${parameter}`;
		}
		if (key.nullable) {
			return `(${key.column} < ${parameter} OR ${key.column} IS NULL)`;
		}
		return `${key.column} < ${parameter}`;
	}

	private equalCondition(key: ListOrderKey, index: number): string {
		if (key.value === null) return `${key.column} IS NULL`;
		return `${key.column} = :cursorKey${index}`;
	}

	async findRandom(
		options: BookPageOptionsDto,
		accessContext: AccessContext,
		filterStrategies: FilterStrategy[],
	): Promise<DomainBook | null> {
		const queryBuilder = this.repository.createQueryBuilder('book');

		// 1. Join covers (only selected)
		queryBuilder.leftJoinAndSelect(
			'book.covers',
			'covers',
			'covers.selected = :selected',
			{ selected: true },
		);

		// 2. Apply Access Policy Filters (same logic as findWithFilters)
		if (accessContext.blockedAll) {
			return null;
		}

		if (accessContext.denyBookIds?.length) {
			queryBuilder.andWhere('book.id NOT IN (:...denyBookIds)', {
				denyBookIds: accessContext.denyBookIds,
			});
		}

		const maxWeight = accessContext.effectiveMaxWeightSensitiveContent;
		queryBuilder.andWhere((qb) => {
			const subQuery = qb
				.subQuery()
				.select('1')
				.from('books_sensitive_content_sensitive_content', 'sc_bsc')
				.innerJoin(
					'sensitive_content',
					'sc',
					'sc.id = sc_bsc.sensitiveContentId',
				)
				.where('sc_bsc.booksId = book.id')
				.andWhere('sc.weight > :maxWeight');

			if (accessContext.allowSensitiveContentIds?.length) {
				subQuery.andWhere('sc.id NOT IN (:...allowScIds)', {
					allowScIds: accessContext.allowSensitiveContentIds,
				});
			}

			return `NOT EXISTS ${subQuery.getQuery()}`;
		});
		queryBuilder.setParameter('maxWeight', maxWeight);
		if (accessContext.allowSensitiveContentIds?.length) {
			queryBuilder.setParameter(
				'allowScIds',
				accessContext.allowSensitiveContentIds,
			);
		}

		if (accessContext.denySensitiveContentIds?.length) {
			queryBuilder.andWhere((qb) => {
				const subQuery = qb
					.subQuery()
					.select('1')
					.from(
						'books_sensitive_content_sensitive_content',
						'dsc_bsc',
					)
					.where('dsc_bsc.booksId = book.id')
					.andWhere('dsc_bsc.sensitiveContentId IN (:...denyScIds)');
				return `NOT EXISTS ${subQuery.getQuery()}`;
			});
			queryBuilder.setParameter(
				'denyScIds',
				accessContext.denySensitiveContentIds,
			);
		}

		if (accessContext.denyTagIds?.length) {
			queryBuilder.andWhere((qb) => {
				const subQuery = qb
					.subQuery()
					.select('1')
					.from('books_tags_tags', 'dt_bt')
					.where('dt_bt.booksId = book.id')
					.andWhere('dt_bt.tagsId IN (:...denyTagIds)');
				return `NOT EXISTS ${subQuery.getQuery()}`;
			});
			queryBuilder.setParameter('denyTagIds', accessContext.denyTagIds);
		}

		// 3. Apply Filter Strategies
		for (const strategy of filterStrategies) {
			if (strategy.canApply(options)) {
				await strategy.apply(queryBuilder, options);
			}
		}

		if (
			'scrapingStatus' in options &&
			Array.isArray(options.scrapingStatus) &&
			options.scrapingStatus.length > 0
		) {
			queryBuilder.andWhere(
				'book.scrapingStatus IN (:...scrapingStatus)',
				{
					scrapingStatus: options.scrapingStatus,
				},
			);
		}

		// 4. Random selection
		queryBuilder.orderBy('RAND()');

		try {
			return (await queryBuilder.getOne()) as unknown as DomainBook;
		} catch (error) {
			this.logger.error(
				`Error in findRandom: ${error instanceof Error ? error.message : String(error)}`,
				error instanceof Error ? error.stack : undefined,
			);
			return null;
		}
	}

	async findAllInProcess(): Promise<DomainBook[]> {
		const books = await this.repository
			.createQueryBuilder('book')
			.leftJoin('book.chapters', 'chapter')
			.where('chapter.scrapingStatus = :status', {
				status: 'process',
			})
			.getMany();
		return books as unknown as DomainBook[];
	}

	async findByIdsPreservingOrder(
		ids: string[],
		accessContext?: AccessContext,
	): Promise<DomainBook[]> {
		if (ids.length === 0 || accessContext?.blockedAll) return [];

		const escapedIds = ids.map((id) => `'${id}'`).join(',');
		const queryBuilder = this.repository
			.createQueryBuilder('book')
			.leftJoinAndSelect(
				'book.covers',
				'covers',
				'covers.selected = :selected',
				{ selected: true },
			)
			.leftJoinAndSelect(
				'book.localizedDescriptions',
				'localizedDescriptions',
			)
			.leftJoinAndSelect('book.alternativeTitles', 'alternativeTitles')
			.where('book.id IN (:...ids)', { ids })
			.orderBy(`FIELD(book.id, ${escapedIds})`);
		if (accessContext) {
			this.applyAccessPolicy(queryBuilder, accessContext);
		}
		const books = await queryBuilder.getMany();

		return books as unknown as DomainBook[];
	}

	async loadListRelations(books: DomainBook[]): Promise<DomainBook[]> {
		if (books.length === 0) return [];

		const ids = books.map((book) => book.id);
		// One query per relation keeps the rows linear in the relation sizes;
		// joining all three at once would multiply them per book.
		const [tagsByBookId, authorsByBookId, sensitiveContentByBookId] =
			await Promise.all([
				this.findRelationByBookId(ids, 'tags'),
				this.findRelationByBookId(ids, 'authors'),
				this.findRelationByBookId(ids, 'sensitiveContent'),
			]);

		return books.map((book) => ({
			...book,
			tags: tagsByBookId.get(book.id) ?? [],
			authors: authorsByBookId.get(book.id) ?? [],
			sensitiveContent: sensitiveContentByBookId.get(book.id) ?? [],
		})) as unknown as DomainBook[];
	}

	private async findRelationByBookId<
		Relation extends 'tags' | 'authors' | 'sensitiveContent',
	>(
		ids: string[],
		relation: Relation,
	): Promise<Map<string, InfrastructureBook[Relation]>> {
		const books = await this.repository
			.createQueryBuilder('book')
			// The ids come from a page that already excluded deleted books; a
			// book soft-deleted since then must not come back as "has none".
			.withDeleted()
			.select('book.id')
			.leftJoinAndSelect(`book.${relation}`, relation)
			.where('book.id IN (:...ids)', { ids })
			.getMany();

		return new Map(books.map((book) => [book.id, book[relation]]));
	}

	async checkBookTitleConflict(
		title: string,
		alternativeTitles: string[] = [],
	): Promise<{
		conflict: boolean;
		existingBook?: {
			id: string;
			title: string;
			alternativeTitles?: DomainBook['alternativeTitles'];
		};
		conflictingBooks?: Array<{
			id: string;
			title: string;
			alternativeTitles?: DomainBook['alternativeTitles'];
		}>;
	}> {
		const queryBuilder = this.repository
			.createQueryBuilder('book')
			.leftJoinAndSelect('book.alternativeTitles', 'altTitles');

		const allTitles = [title, ...alternativeTitles];

		for (let i = 0; i < allTitles.length; i++) {
			const titleToCheck = allTitles[i];
			const paramName = `title${i}`;

			if (i === 0) {
				queryBuilder.where(
					`(book.title = :${paramName} OR altTitles.title = :${paramName})`,
					{ [paramName]: titleToCheck },
				);
			} else {
				queryBuilder.orWhere(
					`(book.title = :${paramName} OR altTitles.title = :${paramName})`,
					{ [paramName]: titleToCheck },
				);
			}
		}

		const conflictingBooks = await queryBuilder.getMany();

		if (conflictingBooks.length > 0) {
			const formattedBooks = conflictingBooks.map((book) => ({
				id: book.id,
				title: book.title,
				alternativeTitles: book.alternativeTitles,
			}));

			return {
				conflict: true,
				existingBook: formattedBooks[0],
				conflictingBooks: formattedBooks,
			};
		}

		return { conflict: false };
	}

	async findBooksWithCoverIssues(
		page: number,
		limit: number,
	): Promise<[DomainBook[], number]> {
		const queryBuilder = this.repository
			.createQueryBuilder('book')
			.leftJoinAndSelect('book.covers', 'covers')
			.where('covers.id IS NULL')
			.orWhere('covers.scrapingStatus = :status', { status: 'error' })
			.skip((page - 1) * limit)
			.take(limit);

		const [books, total] = await queryBuilder.getManyAndCount();
		return [books as unknown as DomainBook[], total];
	}
}
