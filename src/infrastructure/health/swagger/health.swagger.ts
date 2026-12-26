import { applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';

export function ApiDocsCheck() {
	return applyDecorators(
		ApiOperation({
			summary: 'Health check completo',
			description:
				'Verifica status do banco, Redis, Kafka, Meilisearch, RustFS, memória e disco',
		}),
		ApiResponse({
			status: 200,
			description: 'Aplicação saudável',
		}),
	);
}

export function ApiDocsLiveness() {
	return applyDecorators(
		ApiOperation({
			summary: 'Liveness probe',
			description:
				'Verifica se a aplicação está rodando (para Kubernetes)',
		}),
		ApiResponse({
			status: 200,
			description: 'Aplicação está viva',
			schema: {
				type: 'object',
				required: ['status', 'version'],
				properties: {
					status: { type: 'string', example: 'ok' },
					info: {
						type: 'object',
						example: { liveness: { status: 'up' } },
					},
					error: { type: 'object', example: {} },
					details: {
						type: 'object',
						example: { liveness: { status: 'up' } },
					},
					version: {
						type: 'string',
						description: 'Versão da API em execução',
						example: '1.19.0',
					},
				},
			},
		}),
		ApiResponse({
			status: 503,
			description: 'Aplicação está encerrando',
		}),
	);
}

export function ApiDocsReadiness() {
	return applyDecorators(
		ApiOperation({
			summary: 'Readiness probe',
			description:
				'Verifica se a aplicação está pronta para receber tráfego (para Kubernetes)',
		}),
		ApiResponse({
			status: 200,
			description: 'Aplicação está pronta',
		}),
		ApiResponse({
			status: 503,
			description: 'Aplicação não está pronta',
		}),
	);
}

export function ApiDocsStartup() {
	return applyDecorators(
		ApiOperation({
			summary: 'Startup probe',
			description:
				'Verifica se a aplicação terminou de inicializar (para Kubernetes)',
		}),
		ApiResponse({
			status: 200,
			description: 'Aplicação inicializada',
		}),
	);
}
