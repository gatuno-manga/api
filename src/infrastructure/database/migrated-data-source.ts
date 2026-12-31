import { Logger } from '@nestjs/common';
import {
	DataSource,
	DataSourceOptions,
	MigrationExecutor,
	QueryRunner,
} from 'typeorm';

const logger = new Logger('SchemaMigrations');

/** Applies the pending schema migrations before anything queries the database. */
export async function openMigratedDataSource(
	options?: DataSourceOptions,
): Promise<DataSource> {
	if (!options) throw new Error('Missing database options');

	const dataSource = await new DataSource(options).initialize();
	try {
		await runMigrations(dataSource);
		return dataSource;
	} catch (error) {
		await dataSource.destroy();
		throw error;
	}
}

async function runMigrations(dataSource: DataSource): Promise<void> {
	const queryRunner = readFromMaster(dataSource.createQueryRunner());
	try {
		const executor = new MigrationExecutor(dataSource, queryRunner);
		executor.transaction = 'each';
		const executed = await executor.executePendingMigrations();
		for (const { name } of executed) {
			logger.log(`Schema migration applied: ${name}`);
		}
	} catch (error) {
		logger.error('Schema migration failed; the API will not start', error);
		throw error;
	} finally {
		await queryRunner.release();
	}
}

/**
 * ProxySQL sends every SELECT to the replicas. One that is behind would hide a
 * migration, or a table, that already exists on the master.
 */
function readFromMaster(queryRunner: QueryRunner): QueryRunner {
	const query = queryRunner.query.bind(queryRunner);
	queryRunner.query = (sql: string, ...rest: unknown[]) =>
		query(`/* force_master */ ${sql}`, ...(rest as [])) as Promise<never>;
	return queryRunner;
}
