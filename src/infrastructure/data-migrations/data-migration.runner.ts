import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DataMigrationRecord } from './data-migration-record.entity';
import { DataMigration } from './data-migration.interface';

/** Runs each registered migration once per database, after the API starts. */
@Injectable()
export class DataMigrationRunner implements OnApplicationBootstrap {
	private readonly logger = new Logger(DataMigrationRunner.name);
	private readonly migrations = new Map<string, DataMigration>();

	constructor(
		@InjectRepository(DataMigrationRecord)
		private readonly records: Repository<DataMigrationRecord>,
	) {}

	register(migration: DataMigration): void {
		if (this.migrations.has(migration.name)) {
			throw new Error(`Duplicate data migration: ${migration.name}`);
		}
		this.migrations.set(migration.name, migration);
	}

	onApplicationBootstrap(): void {
		// Not awaited: a long migration must not delay the health check.
		void this.runPending();
	}

	/** Stops at the first failure, since later migrations may depend on it. */
	async runPending(): Promise<void> {
		let current = 'reading the executed migrations';
		try {
			for (const migration of await this.findPending()) {
				current = migration.name;
				await this.execute(migration);
			}
		} catch (error) {
			this.logger.error(
				`Data migrations stopped at "${current}" and will be retried on the next start`,
				error instanceof Error ? error.stack : String(error),
			);
		}
	}

	private async findPending(): Promise<DataMigration[]> {
		const executed = await this.records.find({ comment: 'force_master' });
		const executedNames = new Set(executed.map((record) => record.name));
		return [...this.migrations.values()]
			.filter((migration) => !executedNames.has(migration.name))
			.sort((a, b) => a.name.localeCompare(b.name));
	}

	private async execute(migration: DataMigration): Promise<void> {
		this.logger.log(`Running data migration ${migration.name}`);
		const startedAt = Date.now();
		await migration.run();
		const durationMs = Date.now() - startedAt;
		await this.records.upsert({ name: migration.name, durationMs }, [
			'name',
		]);
		this.logger.log(
			`Data migration ${migration.name} finished in ${durationMs} ms`,
		);
	}
}
