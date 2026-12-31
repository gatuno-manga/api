import { BookPageOptionsDto } from '@books/application/dto/book-page-options.dto';
import { AccessContext } from '@books/domain/types/criteria.types';
import { FilterLogic } from 'src/common/enum/filter-logic.enum';
import { FilterOperator } from 'src/common/enum/filter-operator.enum';

/** Sensitive content the caller has looked up, because the index holds only ids. */
export type SensitiveContentLookup = {
	/** Ids matching the `sensitiveContent` filter, without `safe`. */
	requestedIds: string[];
	/**
	 * Ids above the allowed weight that no policy allows. Only set when a policy
	 * allows some content: otherwise the weight alone decides.
	 */
	blockedIds?: string[];
};

const NO_MATCH = 'id = "__NONE__"';
const SAFE_VALUES = ['safe', '0'];

const PUBLICATION_OPERATORS: Record<FilterOperator, string> = {
	[FilterOperator.EQ]: '=',
	[FilterOperator.GT]: '>',
	[FilterOperator.LT]: '<',
	[FilterOperator.GTE]: '>=',
	[FilterOperator.LTE]: '<=',
};

/**
 * Construtor de filtros para o Meilisearch.
 * Converte as opções de busca e o contexto de acesso em uma string de filtro compatível com o Meilisearch.
 * Cada filtro tem o mesmo significado da listagem sem termo de busca.
 */
export class MeilisearchFilterBuilder {
	private constructor() {}

	/**
	 * Constrói a string de filtro combinando critérios de busca e políticas de segurança.
	 */
	static build(
		options: BookPageOptionsDto & { scrapingStatus?: string[] },
		accessContext: AccessContext,
		sensitiveContent: SensitiveContentLookup = { requestedIds: [] },
	): string {
		if (accessContext.blockedAll) return NO_MATCH;

		return [
			...MeilisearchFilterBuilder.userFilters(options, sensitiveContent),
			...MeilisearchFilterBuilder.accessFilters(
				accessContext,
				sensitiveContent.blockedIds,
			),
		]
			.filter(Boolean)
			.join(' AND ');
	}

	/** Values of the `sensitiveContent` filter that name content, not `safe`. */
	static requestedContent(values: string[] = []): string[] {
		return values.filter(
			(value) => !SAFE_VALUES.includes(value.toLowerCase()),
		);
	}

	private static userFilters(
		options: BookPageOptionsDto & { scrapingStatus?: string[] },
		sensitiveContent: SensitiveContentLookup,
	): string[] {
		return [
			MeilisearchFilterBuilder.anyOf('id', options.ids),
			MeilisearchFilterBuilder.anyOf(
				'type',
				options.type ? [options.type].flat() : [],
			),
			MeilisearchFilterBuilder.anyOf('sites', options.sites),
			MeilisearchFilterBuilder.anyOf(
				'scrapingStatus',
				options.scrapingStatus,
			),
			MeilisearchFilterBuilder.matching(
				'tagIds',
				options.tags,
				options.tagsLogic || FilterLogic.AND,
			),
			MeilisearchFilterBuilder.excluding(
				'tagIds',
				options.excludeTags,
				options.excludeTagsLogic || FilterLogic.OR,
			),
			MeilisearchFilterBuilder.matching(
				'authorIds',
				options.authors,
				options.authorsLogic || FilterLogic.AND,
			),
			MeilisearchFilterBuilder.publication(options),
			MeilisearchFilterBuilder.sensitiveContent(
				options.sensitiveContent,
				sensitiveContent.requestedIds,
			),
		];
	}

	private static accessFilters(
		accessContext: AccessContext,
		blockedIds?: string[],
	): string[] {
		return [
			MeilisearchFilterBuilder.weight(accessContext, blockedIds),
			MeilisearchFilterBuilder.noneOf('id', accessContext.denyBookIds),
			MeilisearchFilterBuilder.noneOf('tagIds', accessContext.denyTagIds),
			MeilisearchFilterBuilder.noneOf(
				'sensitiveContentIds',
				accessContext.denySensitiveContentIds,
			),
		];
	}

	// Usamos 'NOT field > value' para incluir documentos onde o campo está faltando (considerados seguros)
	// e apenas filtrar aqueles que explicitamente excedem o peso permitido.
	private static weight(
		accessContext: AccessContext,
		blockedIds?: string[],
	): string {
		if (blockedIds) {
			return MeilisearchFilterBuilder.noneOf(
				'sensitiveContentIds',
				blockedIds,
			);
		}
		return `NOT maxSensitiveWeight > ${accessContext.effectiveMaxWeightSensitiveContent}`;
	}

	private static sensitiveContent(
		values: string[] | undefined,
		requestedIds: string[],
	): string {
		if (!values?.length) return '';

		const conditions = requestedIds.map((id) =>
			MeilisearchFilterBuilder.equals('sensitiveContentIds', id),
		);
		const wantsSafe =
			MeilisearchFilterBuilder.requestedContent(values).length <
			values.length;
		if (wantsSafe) {
			conditions.push(
				'sensitiveContentIds IS NULL',
				'sensitiveContentIds IS EMPTY',
			);
		}
		if (conditions.length === 0) return NO_MATCH;

		return `(${conditions.join(' OR ')})`;
	}

	private static publication(options: BookPageOptionsDto): string {
		if (!options.publication) return '';

		const operator =
			PUBLICATION_OPERATORS[
				options.publicationOperator || FilterOperator.EQ
			];
		return `publication ${operator} ${Number(options.publication)}`;
	}

	private static matching(
		attribute: string,
		values: string[] | undefined,
		logic: FilterLogic,
	): string {
		if (!values?.length) return '';

		const joiner = logic === FilterLogic.AND ? ' AND ' : ' OR ';
		return `(${values.map((value) => MeilisearchFilterBuilder.equals(attribute, value)).join(joiner)})`;
	}

	/** `or` drops books with any of the values, `and` only those with all. */
	private static excluding(
		attribute: string,
		values: string[] | undefined,
		logic: FilterLogic,
	): string {
		if (!values?.length) return '';

		const matched = MeilisearchFilterBuilder.matching(
			attribute,
			values,
			logic,
		);
		return `NOT ${matched}`;
	}

	private static anyOf(attribute: string, values?: string[]): string {
		return MeilisearchFilterBuilder.matching(
			attribute,
			values,
			FilterLogic.OR,
		);
	}

	private static noneOf(attribute: string, values?: string[]): string {
		return MeilisearchFilterBuilder.excluding(
			attribute,
			values,
			FilterLogic.OR,
		);
	}

	/** Quoted, so a value is always read as text and never as filter syntax. */
	private static equals(attribute: string, value: string): string {
		return `${attribute} = ${JSON.stringify(String(value))}`;
	}
}
