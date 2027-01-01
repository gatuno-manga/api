import { MigrationInterface, QueryRunner } from 'typeorm';

export class WebsiteCoverPriority1798804801000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `websites` ADD `coverPriority` int NOT NULL DEFAULT 0',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `websites` DROP COLUMN `coverPriority`',
		);
	}
}
