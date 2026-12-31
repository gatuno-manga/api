import { AppConfigService } from '@/infrastructure/app-config/app-config.service';
import { COVER_VARIANT_WIDTHS } from '@books/domain/constants/cover.constants';
import { ImageVariant } from '@common/domain/value-objects/image-variant.vo';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { toProcessedImagePath } from '@common/utils/image.utils';
import type { EventPublisherPort } from '@files/application/ports/event-publisher.port';
import { stripTargetBucketPrefix } from '@files/application/strategies/image-update/image-update.strategy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface ReprocessRecord {
	id: string | number;
	path: string;
}

interface OutdatedRecord extends ReprocessRecord {
	variants?: ImageVariant[] | null;
	originalWidth?: number | null;
}

interface ReprocessTable {
	name: string;
	pathColumn: string;
	bucket: StorageBucket;
	/** A tabela tem coluna deletedAt; o SQL cru não aplica esse filtro sozinho. */
	softDeletes: boolean;
	/** Só capas recebem variantes por enquanto (ver cover.constants.ts). */
	widths?: number[];
}

const TABLES: ReprocessTable[] = [
	{
		name: 'user_images',
		pathColumn: 'path',
		bucket: StorageBucket.USERS,
		softDeletes: false,
	},
	{
		name: 'covers',
		pathColumn: 'url',
		bucket: StorageBucket.BOOKS,
		softDeletes: true,
		widths: COVER_VARIANT_WIDTHS,
	},
	{
		name: 'pages',
		pathColumn: 'path',
		bucket: StorageBucket.BOOKS,
		softDeletes: true,
	},
];

/**
 * As varreduras não avançam cursor (ORDER BY id LIMIT n), então uma linha que
 * nunca sai do filtro — como uma soft-deletada cujo arquivo já foi removido —
 * ficaria para sempre na frente do lote.
 */
function notDeletedClause(table: ReprocessTable): string {
	return table.softDeletes ? ' AND deletedAt IS NULL' : '';
}

/**
 * Uma largura maior ou igual à da original não conta como faltante: o
 * file-processor nunca a gera, e a capa ficaria para sempre no filtro.
 */
function missingWidthsClause(table: ReprocessTable): string {
	return (table.widths ?? [])
		.map(
			(width) =>
				` OR (JSON_EXTRACT(metadata, '$.width') > ${width} AND NOT JSON_CONTAINS(COALESCE(variants, JSON_ARRAY()), JSON_OBJECT('width', ${width})))`,
		)
		.join('');
}

function findMissingWidths(
	table: ReprocessTable,
	record: OutdatedRecord,
): number[] | undefined {
	const originalWidth = record.originalWidth ?? Number.POSITIVE_INFINITY;
	const storedWidths = (record.variants ?? []).map(({ width }) => width);
	const missing = table.widths?.filter(
		(width) => width < originalWidth && !storedWidths.includes(width),
	);
	return missing?.length ? missing : undefined;
}

/**
 * Identifica e reenvia ao file-processor imagens que precisam de processamento:
 * uploads que nunca terminaram, imagens sem metadados e (só capas) imagens sem
 * alguma das variantes de resolução menor. Usado tanto pelo cron recorrente quanto pelo
 * endpoint admin de disparo manual.
 */
@Injectable()
export class ImageReprocessingService {
	private readonly logger = new Logger(ImageReprocessingService.name);

	constructor(
		private readonly dataSource: DataSource,
		@Inject('EVENT_PUBLISHER_PORT')
		private readonly eventPublisher: EventPublisherPort,
		private readonly appConfigService: AppConfigService,
	) {}

	/**
	 * Varre as 3 tabelas e reenfileira tudo que precisa de (re)processamento.
	 * Paginado por id e limitado a `batchSize` por tabela por execução, para
	 * não afogar o file-processor (que ainda é serial/1-CPU por imagem).
	 */
	async reprocessAll(): Promise<{ totalRequested: number }> {
		this.logger.log(
			'🚀 Iniciando varredura de reprocessamento de imagens...',
		);

		const batchSize = this.appConfigService.imageReprocessing.batchSize;
		let totalRequested = 0;

		for (const table of TABLES) {
			const stuck = await this.reprocessStuck(table, batchSize);
			const outdated = await this.reprocessOutdated(table, batchSize);
			totalRequested += stuck + outdated;
		}

		this.logger.log(
			`🎉 Varredura finalizada. Total de ${totalRequested} solicitações enviadas ao Kafka.`,
		);

		return { totalRequested };
	}

	/**
	 * Caso A: o raw ainda está em "processing/" e não terminou de virar a
	 * rendition final (falha, restart no meio, etc). Republica como processamento
	 * normal — o file-processor faz o encode e, se for capa, já gera as variantes.
	 */
	private async reprocessStuck(
		table: ReprocessTable,
		batchSize: number,
	): Promise<number> {
		const stuckThresholdHours =
			this.appConfigService.imageReprocessing.stuckThresholdHours;
		const stuckBefore = new Date();
		stuckBefore.setHours(stuckBefore.getHours() - stuckThresholdHours);

		const sql = [
			`SELECT id, ${table.pathColumn} as path FROM ${table.name}`,
			`WHERE ${table.pathColumn} LIKE 'processing/%' AND updatedAt < ?${notDeletedClause(table)}`,
			'ORDER BY id ASC LIMIT ?',
		].join(' ');

		const records: ReprocessRecord[] = await this.dataSource.query(sql, [
			stuckBefore,
			batchSize,
		]);

		let requested = 0;
		for (const record of records) {
			const published = await this.publish(table, {
				rawPath: record.path,
				targetPath: toProcessedImagePath(record.path),
				isBackfill: false,
				widths: table.widths,
			});
			if (published) requested++;
		}

		if (records.length > 0) {
			this.logger.log(
				`   -> [${table.name}] ${records.length} imagem(ns) travada(s) em processing/ reenviada(s).`,
			);
		}

		return requested;
	}

	/**
	 * Casos B e C: já está no bucket final, mas falta metadata (pHash) ou,
	 * exclusivamente para capas, faltam variantes de resolução menor. Só as
	 * larguras que faltam são pedidas, e isBackfill:true evita reencodar a
	 * imagem original.
	 */
	private async reprocessOutdated(
		table: ReprocessTable,
		batchSize: number,
	): Promise<number> {
		const variantColumns = table.widths
			? ", variants, JSON_EXTRACT(metadata, '$.width') as originalWidth"
			: '';

		const sql = [
			`SELECT id, ${table.pathColumn} as path${variantColumns} FROM ${table.name}`,
			`WHERE ${table.pathColumn} != ''`,
			`AND ${table.pathColumn} != 'null'`,
			`AND ${table.pathColumn} NOT LIKE '%/null'`,
			`AND ${table.pathColumn} NOT LIKE 'processing/%'`,
			`AND ${table.pathColumn} NOT LIKE 'http%'${notDeletedClause(table)}`,
			`AND ((metadata IS NULL OR JSON_EXTRACT(metadata, '$.pHash') IS NULL)${missingWidthsClause(table)})`,
			'ORDER BY id ASC LIMIT ?',
		].join(' ');

		const records: OutdatedRecord[] = await this.dataSource.query(sql, [
			batchSize,
		]);

		let requested = 0;
		for (const record of records) {
			const key = stripTargetBucketPrefix(record.path, table.bucket);
			const published = await this.publish(table, {
				rawPath: `${table.bucket}/${key}`,
				targetPath: key,
				isBackfill: true,
				widths: findMissingWidths(table, record),
			});
			if (published) requested++;
		}

		if (records.length > 0) {
			this.logger.log(
				`   -> [${table.name}] ${records.length} imagem(ns) sem metadata/variantes reenviada(s).`,
			);
		}

		return requested;
	}

	private async publish(
		table: ReprocessTable,
		event: {
			rawPath: string;
			targetPath: string;
			isBackfill: boolean;
			widths?: number[];
		},
	): Promise<boolean> {
		try {
			await this.eventPublisher.publishImageProcessingRequest({
				rawPath: event.rawPath,
				targetBucket: table.bucket,
				targetPath: event.targetPath,
				isBackfill: event.isBackfill,
				widths: event.widths,
			});
			return true;
		} catch (err) {
			this.logger.error(
				`   ❌ Erro ao publicar ${event.rawPath}: ${err instanceof Error ? err.message : String(err)}`,
			);
			return false;
		}
	}

	/**
	 * Reprocessamento pontual de uma capa específica, para corrigir na hora sem
	 * esperar o cron.
	 */
	async reprocessCoverById(coverId: string): Promise<boolean> {
		const coversTable = TABLES.find((t) => t.name === 'covers');
		if (!coversTable) {
			throw new Error('Configuração da tabela "covers" não encontrada.');
		}

		const [cover]: ReprocessRecord[] = await this.dataSource.query(
			`SELECT id, url as path FROM covers WHERE id = ?${notDeletedClause(coversTable)}`,
			[coverId],
		);

		if (!cover) {
			this.logger.warn(
				`Capa ${coverId} não encontrada para reprocessar.`,
			);
			return false;
		}

		if (
			!cover.path ||
			cover.path === 'null' ||
			cover.path.endsWith('/null')
		) {
			this.logger.warn(
				`Capa ${coverId} não tem imagem salva, não pode ser reprocessada.`,
			);
			return false;
		}

		if (cover.path.startsWith('http')) {
			this.logger.warn(
				`Capa ${coverId} aponta para uma URL externa, não pode ser reprocessada.`,
			);
			return false;
		}

		if (cover.path.startsWith('processing/')) {
			return this.publish(coversTable, {
				rawPath: cover.path,
				targetPath: toProcessedImagePath(cover.path),
				isBackfill: false,
				widths: coversTable.widths,
			});
		}

		const key = stripTargetBucketPrefix(cover.path, coversTable.bucket);
		return this.publish(coversTable, {
			rawPath: `${coversTable.bucket}/${key}`,
			targetPath: key,
			isBackfill: true,
			widths: coversTable.widths,
		});
	}
}
