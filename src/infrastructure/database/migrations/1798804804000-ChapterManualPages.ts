import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterManualPages1798804804000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `chapters` ADD `manualPages` tinyint NOT NULL DEFAULT 0',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `chapters` DROP COLUMN `manualPages`',
		);
	}
}
