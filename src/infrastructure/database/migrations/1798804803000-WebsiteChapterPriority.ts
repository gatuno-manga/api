import { MigrationInterface, QueryRunner } from 'typeorm';

export class WebsiteChapterPriority1798804803000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `websites` ADD `chapterPriority` int NOT NULL DEFAULT 0',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `websites` DROP COLUMN `chapterPriority`',
		);
	}
}
