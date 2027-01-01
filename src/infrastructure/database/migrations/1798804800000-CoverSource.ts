import { MigrationInterface, QueryRunner } from 'typeorm';

export class CoverSource1798804800000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `covers` ADD `sourceUrl` text NULL, ADD `autoSelected` tinyint NOT NULL DEFAULT 0',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `covers` DROP COLUMN `autoSelected`, DROP COLUMN `sourceUrl`',
		);
	}
}
