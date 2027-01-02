import { BookChaptersCursorPageDto } from '@books/application/dto/book-chapters-cursor-page.dto';
import {
	BookListCoverVariantDto,
	BookListCursorPageDto,
	BookListPageDto,
} from '@books/application/dto/book-list-page.dto';
import { BookRelationshipsPageDto } from '@books/application/dto/book-relationships-page.dto';
import { applyDecorators } from '@nestjs/common';
import {
	ApiExtraModels,
	ApiOperation,
	ApiParam,
	ApiQuery,
	ApiResponse,
	getSchemaPath,
} from '@nestjs/swagger';
import { COMMON_RESPONSES } from 'src/common/swagger/common-responses';

/** Only `coverVariants` is typed; the other properties stay undescribed. */
function withCoverVariants(description: string) {
	return {
		type: 'object',
		additionalProperties: true,
		required: ['coverVariants'],
		properties: {
			coverVariants: {
				type: 'array',
				description,
				items: { $ref: getSchemaPath(BookListCoverVariantDto) },
			},
		},
	};
}

export function ApiDocsGetAllBooks() {
	return applyDecorators(
		ApiOperation({
			summary: 'Listar livros',
			description:
				'Retorna uma lista paginada de livros com filtros (page/limit ou cursor). ' +
				'Com `paginationMode=cursor` (ou um `cursor`) a resposta é `{ data, nextCursor, hasNextPage }`, sem total; ' +
				'envie `nextCursor` como `cursor` com os mesmos filtros, orderBy, order e search. ' +
				'Um livro cuja chave de ordenação muda durante a navegação (ex.: `updatedAt`) pode não aparecer até a lista ser recarregada; ' +
				'livros que não mudam nunca se repetem nem são pulados.',
		}),
		ApiExtraModels(BookListPageDto, BookListCursorPageDto),
		ApiResponse({
			status: 200,
			description:
				'Livros retornados com sucesso: BookListPageDto no modo offset, BookListCursorPageDto no modo cursor',
			schema: {
				oneOf: [
					{ $ref: getSchemaPath(BookListPageDto) },
					{ $ref: getSchemaPath(BookListCursorPageDto) },
				],
			},
		}),
		ApiResponse({
			...COMMON_RESPONSES.BAD_REQUEST,
			description:
				'Cursor inválido, ou emitido para outro orderBy, order ou search',
		}),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsGetRandomBook() {
	return applyDecorators(
		ApiOperation({
			summary: 'Obter livro aleatorio',
			description: 'Retorna um livro aleatorio com base nos filtros',
		}),
		ApiResponse({
			status: 200,
			description: 'Livro aleatorio retornado com sucesso',
		}),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsCheckBookTitle() {
	return applyDecorators(
		ApiOperation({
			summary: 'Verificar se titulo do livro ja existe',
			description:
				'Verifica se ja existe livro com o titulo informado ou titulos alternativos antes de criar um novo. Retorna todos os conflitos.',
		}),
		ApiParam({
			name: 'title',
			description: 'Titulo do livro para verificacao',
			example: 'One Piece',
		}),
		ApiQuery({
			name: 'alternativeTitles',
			description:
				'Titulos alternativos para verificar (separados por virgula)',
			required: false,
			example: 'ワンピース,Wan Pīsu',
		}),
		ApiResponse({
			status: 200,
			description:
				'Title check completed. Returns all books that conflict with the provided titles.',
			schema: {
				type: 'object',
				properties: {
					conflict: { type: 'boolean', example: true },
					existingBook: {
						type: 'object',
						description:
							'First conflicting book (for backwards compatibility)',
						properties: {
							id: {
								type: 'string',
								example: '550e8400-e29b-41d4-a716-446655440000',
							},
							title: { type: 'string', example: 'One Piece' },
							alternativeTitles: {
								type: 'array',
								items: {
									type: 'object',
									properties: {
										title: {
											type: 'string',
											example: 'ワンピース',
										},
										languageCode: {
											type: 'string',
											example: 'ja-JP',
											nullable: true,
										},
									},
								},
							},
						},
					},
					conflictingBooks: {
						type: 'array',
						description: 'All books that have conflicting titles',
						items: {
							type: 'object',
							properties: {
								id: {
									type: 'string',
									example:
										'550e8400-e29b-41d4-a716-446655440000',
								},
								title: { type: 'string', example: 'One Piece' },
								alternativeTitles: {
									type: 'array',
									items: {
										type: 'object',
										properties: {
											title: {
												type: 'string',
												example: 'ワンピース',
											},
											languageCode: {
												type: 'string',
												example: 'ja-JP',
												nullable: true,
											},
										},
									},
								},
							},
						},
					},
				},
			},
		}),
	);
}

export function ApiDocsGetBook() {
	return applyDecorators(
		ApiOperation({
			summary: 'Obter livro por ID',
			description:
				'Retorna informacoes detalhadas de um livro especifico',
		}),
		ApiParam({
			name: 'idBook',
			description: 'Identificador unico do livro',
			example: '550e8400-e29b-41d4-a716-446655440000',
		}),
		ApiExtraModels(BookListCoverVariantDto),
		ApiResponse({
			status: 200,
			description: 'Livro encontrado',
			schema: withCoverVariants(
				'Renditions of the selected cover, for clients to pick by display size; empty until they are generated',
			),
		}),
		ApiResponse(COMMON_RESPONSES.NOT_FOUND),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsGetBookChapters() {
	return applyDecorators(
		ApiOperation({
			summary: 'Obter capitulos do livro',
			description: 'Retorna capitulos de um livro especifico',
		}),
		ApiParam({
			name: 'idBook',
			description: 'Identificador unico do livro',
			example: '550e8400-e29b-41d4-a716-446655440000',
		}),
		ApiQuery({
			name: 'cursor',
			required: false,
			description:
				'`nextCursor` da página anterior. Vale apenas para o mesmo `order` e `languageCode`.',
		}),
		ApiQuery({
			name: 'limit',
			required: false,
			description: 'Quantidade de capítulos por página',
			example: 200,
		}),
		ApiResponse({
			status: 200,
			description: 'Capitulos retornados com sucesso',
			type: BookChaptersCursorPageDto,
		}),
		ApiResponse({
			status: 400,
			description:
				'Cursor inválido, ou emitido para outro `order` ou `languageCode`',
		}),
		ApiResponse(COMMON_RESPONSES.NOT_FOUND),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsGetBookCovers() {
	return applyDecorators(
		ApiOperation({
			summary: 'Obter capas do livro',
			description: 'Retorna todas as capas disponiveis de um livro',
		}),
		ApiParam({
			name: 'idBook',
			description: 'Identificador unico do livro',
			example: '550e8400-e29b-41d4-a716-446655440000',
		}),
		ApiExtraModels(BookListCoverVariantDto),
		ApiResponse({
			status: 200,
			description: 'Capas retornadas com sucesso',
			schema: {
				type: 'array',
				items: withCoverVariants(
					'Renditions of this cover, for clients to pick by display size; empty until they are generated',
				),
			},
		}),
		ApiResponse(COMMON_RESPONSES.NOT_FOUND),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsGetBookRelationships() {
	return applyDecorators(
		ApiOperation({
			summary: 'Obter relacionamentos do livro',
			description:
				'Retorna livros relacionados a um livro especifico, aplicando politicas de acesso e limites de conteudo sensivel (offset/limit ou cursor)',
		}),
		ApiParam({
			name: 'idBook',
			description: 'Identificador unico do livro',
			example: '550e8400-e29b-41d4-a716-446655440000',
		}),
		ApiResponse({
			status: 200,
			description: 'Relacionamentos retornados com sucesso',
			type: BookRelationshipsPageDto,
		}),
		ApiResponse(COMMON_RESPONSES.NOT_FOUND),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsGetBookInfos() {
	return applyDecorators(
		ApiOperation({
			summary: 'Obter informacoes do livro',
			description:
				'Retorna informacoes adicionais e metadados de um livro',
		}),
		ApiParam({
			name: 'idBook',
			description: 'Identificador unico do livro',
			example: '550e8400-e29b-41d4-a716-446655440000',
		}),
		ApiResponse({
			status: 200,
			description: 'Informacoes do livro retornadas com sucesso',
		}),
		ApiResponse(COMMON_RESPONSES.NOT_FOUND),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}

export function ApiDocsGetOfflineSync() {
	return applyDecorators(
		ApiOperation({
			summary: 'Sincronização offline de capítulos',
			description:
				'Retorna capítulos e páginas (incluindo deltas se updatedSince for informado) para sincronização offline.',
		}),
		ApiParam({
			name: 'idBook',
			description: 'Identificador único do livro',
			example: '550e8400-e29b-41d4-a716-446655440000',
		}),
		ApiQuery({
			name: 'updatedSince',
			required: false,
			description:
				'Data da última sincronização para buscar apenas o que mudou (ISO-8601)',
			example: '2023-01-01T00:00:00Z',
		}),
		ApiResponse({
			status: 200,
			description: 'Dados de sincronização retornados com sucesso',
		}),
		ApiResponse(COMMON_RESPONSES.NOT_FOUND),
		ApiResponse(COMMON_RESPONSES.TOO_MANY_REQUESTS),
	);
}
