import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What the baseline has and a database last updated by `synchronize` may not.
 * Each step is conditional because staging already received some of them.
 */
export class CatchUpWithBaseline1798704019000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		if (
			!(await queryRunner.hasColumn('websites', 'chapterExtractScript'))
		) {
			await queryRunner.query(
				'ALTER TABLE `websites` ADD `chapterExtractScript` text NULL',
			);
		}
		if (!(await queryRunner.hasColumn('websites', 'headers'))) {
			await queryRunner.query(
				'ALTER TABLE `websites` ADD `headers` json NULL',
			);
		}
		await queryRunner.query(
			'CREATE TABLE IF NOT EXISTS `data_migrations` (`name` varchar(191) NOT NULL, `durationMs` int NOT NULL, `executedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (`name`)) ENGINE=InnoDB',
		);
	}

	public async down(): Promise<void> {
		throw new Error('The columns may be older than this migration');
	}
}
