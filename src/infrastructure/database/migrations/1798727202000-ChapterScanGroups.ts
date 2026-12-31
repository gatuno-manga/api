import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterScanGroups1798727202000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE TABLE `chapters_scan_groups` (`chapterId` varchar(36) NOT NULL, `scanGroupId` varchar(36) NOT NULL, INDEX `IDX_988629a0aa1b2f8bfd59ff0b07` (`chapterId`), INDEX `IDX_d6e3ec4a7f8ea0750d96af476e` (`scanGroupId`), PRIMARY KEY (`chapterId`, `scanGroupId`), CONSTRAINT `FK_988629a0aa1b2f8bfd59ff0b07a` FOREIGN KEY (`chapterId`) REFERENCES `chapters`(`id`) ON DELETE CASCADE ON UPDATE CASCADE, CONSTRAINT `FK_d6e3ec4a7f8ea0750d96af476e0` FOREIGN KEY (`scanGroupId`) REFERENCES `scan_groups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE) ENGINE=InnoDB',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP TABLE `chapters_scan_groups`');
	}
}
