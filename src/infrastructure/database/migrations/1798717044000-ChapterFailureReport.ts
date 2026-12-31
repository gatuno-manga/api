import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterFailureReport1798717044000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `chapters` ADD `failureReportedAt` datetime NULL',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `chapters` DROP COLUMN `failureReportedAt`',
		);
	}
}
