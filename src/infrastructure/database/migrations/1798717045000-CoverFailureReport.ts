import { MigrationInterface, QueryRunner } from 'typeorm';

export class CoverFailureReport1798717045000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `covers` ADD `failureReportedAt` datetime NULL',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'ALTER TABLE `covers` DROP COLUMN `failureReportedAt`',
		);
	}
}
