import { applyDecorators } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';

export function ApiDocsGetOverview() {
	return applyDecorators(
		ApiOperation({ summary: 'Obter visão geral do dashboard' }),
	);
}

export function ApiDocsGetTopTags() {
	return applyDecorators(
		ApiOperation({
			summary: 'Listar as tags com mais livros',
			description:
				'As 10 tags com mais livros, contando só os livros das categorias de conteúdo sensível pedidas',
		}),
	);
}
