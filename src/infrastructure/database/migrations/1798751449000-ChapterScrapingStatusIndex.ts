import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterScrapingStatusIndex1798751449000
	implements MigrationInterface
{
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE INDEX `IDX_0e805793931deb892b0a335874` ON `chapters` (`scrapingStatus`, `deletedAt`, `bookId`)',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'DROP INDEX `IDX_0e805793931deb892b0a335874` ON `chapters`',
		);
	}
}
