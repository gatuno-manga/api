import { Logger } from '@nestjs/common';
import { DataSource, MigrationExecutor, QueryRunner } from 'typeorm';
import { openMigratedDataSource } from './migrated-data-source';

describe('openMigratedDataSource', () => {
	const sentQueries: string[] = [];
	const release = jest.fn();
	const destroy = jest.fn();
	let pendingMigrations: jest.SpyInstance;

	beforeEach(() => {
		sentQueries.length = 0;
		jest.clearAllMocks();
		jest.spyOn(DataSource.prototype, 'initialize').mockImplementation(
			async function (this: DataSource) {
				return this;
			},
		);
		jest.spyOn(DataSource.prototype, 'destroy').mockImplementation(destroy);
		jest.spyOn(DataSource.prototype, 'createQueryRunner').mockReturnValue({
			query: async (sql: string) => sentQueries.push(sql),
			release,
		} as unknown as QueryRunner);
		pendingMigrations = jest.spyOn(
			MigrationExecutor.prototype,
			'executePendingMigrations',
		);
	});

	afterEach(() => jest.restoreAllMocks());

	it('reads from the master, because a replica may not know the last migration', async () => {
		pendingMigrations.mockImplementation(async function (this: {
			queryRunner: QueryRunner;
		}) {
			await this.queryRunner.query('SELECT * FROM `migrations`');
			return [];
		});

		await openMigratedDataSource({ type: 'mysql' });

		expect(sentQueries).toEqual([
			'/* force_master */ SELECT * FROM `migrations`',
		]);
		expect(release).toHaveBeenCalled();
		expect(destroy).not.toHaveBeenCalled();
	});

	it('does not hand over a database whose migration failed', async () => {
		jest.spyOn(Logger.prototype, 'error').mockReturnValue();
		pendingMigrations.mockRejectedValue(new Error('duplicate column'));

		await expect(openMigratedDataSource({ type: 'mysql' })).rejects.toThrow(
			'duplicate column',
		);

		expect(release).toHaveBeenCalled();
		expect(destroy).toHaveBeenCalled();
	});
});
