import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Columns that `synchronize` never created in production: the last image
 * released before the migrations is v1.18.1, which is older than them.
 */
export class CatchUpWithLastRelease1798707000000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		if (!(await queryRunner.hasColumn('pages', 'updatedAt'))) {
			await queryRunner.query(
				'ALTER TABLE `pages` ADD `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)',
			);
		}
		if (!(await queryRunner.hasColumn('covers', 'variants'))) {
			await queryRunner.query(
				'ALTER TABLE `covers` ADD `variants` json NULL',
			);
		}
	}

	public async down(): Promise<void> {
		throw new Error('The columns may be older than this migration');
	}
}
