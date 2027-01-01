import {
	ApplyChapterUpgradeDto,
	RequestChapterUpgradeDto,
} from '@books/application/dto/chapter-upgrade.dto';
import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';

const ApiChapterParam = () =>
	ApiParam({
		name: 'idChapter',
		description: 'ID do capítulo',
		example: '550e8400-e29b-41d4-a716-446655440000',
	});

const ApiUpgradeParam = () =>
	ApiParam({
		name: 'idUpgrade',
		description: 'ID da comparação',
		example: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
	});

const ApiNotFound = () =>
	ApiResponse({
		status: 404,
		description: 'Capítulo, fonte ou comparação não encontrada',
	});

const ApiRefused = (description: string) =>
	ApiResponse({ status: 409, description });

export function ApiDocsListSources() {
	return applyDecorators(
		ApiOperation({
			summary: 'Listar as fontes de um capítulo',
			description:
				'Lista os sites que têm o capítulo, com a prioridade, a última falha e a última comparação. A fonte atual pode vir com id nulo (Admin only)',
		}),
		ApiChapterParam(),
		ApiResponse({ status: 200, description: 'Fontes do capítulo' }),
		ApiNotFound(),
	);
}

export function ApiDocsListUpgrades() {
	return applyDecorators(
		ApiOperation({
			summary: 'Listar as comparações de um capítulo',
			description:
				'Lista as versões baixadas para comparar, da mais nova para a mais antiga, com as páginas e a nota dos dois lados (Admin only)',
		}),
		ApiChapterParam(),
		ApiResponse({ status: 200, description: 'Comparações do capítulo' }),
	);
}

export function ApiDocsRequestUpgrade() {
	return applyDecorators(
		ApiOperation({
			summary: 'Baixar outra versão do capítulo para comparar',
			description:
				'Baixa o capítulo de um site com prioridade maior. As páginas atuais não mudam até a troca ser confirmada (Admin only)',
		}),
		ApiChapterParam(),
		ApiBody({ type: RequestChapterUpgradeDto }),
		ApiResponse({ status: 201, description: 'Download pedido' }),
		ApiNotFound(),
		ApiRefused(
			'O site não tem prioridade maior, o capítulo está em scraping, tem páginas enviadas à mão ou já tem uma comparação aberta',
		),
	);
}

export function ApiDocsApplyUpgrade() {
	return applyDecorators(
		ApiOperation({
			summary: 'Trocar as páginas do capítulo pela versão baixada',
			description:
				'Troca as páginas, a URL e os créditos, e leva as páginas salvas e o progresso dos leitores. Pode ser desfeita por 30 dias (Admin only)',
		}),
		ApiChapterParam(),
		ApiUpgradeParam(),
		ApiBody({ type: ApplyChapterUpgradeDto }),
		ApiResponse({ status: 204, description: 'Páginas trocadas' }),
		ApiNotFound(),
		ApiRefused(
			'A decisão da comparação mudou, o site passou a listar a página como outro capítulo, ou o capítulo está em scraping ou tem páginas enviadas à mão',
		),
	);
}

export function ApiDocsRefuseUpgrade() {
	return applyDecorators(
		ApiOperation({
			summary: 'Recusar a versão baixada',
			description:
				'Encerra a comparação e apaga os arquivos da versão baixada (Admin only)',
		}),
		ApiChapterParam(),
		ApiUpgradeParam(),
		ApiResponse({ status: 204, description: 'Comparação encerrada' }),
		ApiNotFound(),
		ApiRefused('A comparação não terminou ou já foi encerrada'),
	);
}

export function ApiDocsRevertUpgrade() {
	return applyDecorators(
		ApiOperation({
			summary: 'Desfazer a troca das páginas',
			description:
				'Devolve as páginas, a URL e os créditos anteriores (Admin only)',
		}),
		ApiChapterParam(),
		ApiUpgradeParam(),
		ApiResponse({ status: 204, description: 'Troca desfeita' }),
		ApiNotFound(),
		ApiRefused('As páginas mudaram depois da troca, ou o prazo terminou'),
	);
}
