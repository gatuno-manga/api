import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterSourceTriedAt1798804805000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `chapter_sources` ADD `triedAt` datetime NULL',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `chapter_sources` DROP COLUMN `triedAt`',
		);
	}
}
