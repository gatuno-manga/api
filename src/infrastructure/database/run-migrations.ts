import { DataSourceOptions } from 'typeorm';
import cliDataSource from './data-source';
import { openMigratedDataSource } from './migrated-data-source';

/** Applies the pending migrations without starting the API. */
async function main(): Promise<void> {
	const dataSource = await openMigratedDataSource(
		cliDataSource.options as DataSourceOptions,
	);
	await dataSource.destroy();
}

main().catch(() => {
	process.exitCode = 1;
});
