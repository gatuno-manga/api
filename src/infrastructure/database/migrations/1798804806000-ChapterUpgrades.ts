import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterUpgrades1798804806000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE TABLE `chapter_upgrades` (`id` varchar(36) NOT NULL, `chapterId` varchar(36) NOT NULL, `sourceId` varchar(36) NULL, `status` varchar(20) NOT NULL, `decision` varchar(20) NULL, `failureReason` text NULL, `previousUrl` varchar(500) NULL, `previousSelector` varchar(255) NULL, `previousScanGroupIds` json NULL, `expiresAt` datetime NOT NULL, `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX `IDX_b5deff6fe01d55cb8234bd4ffa` (`status`, `expiresAt`), PRIMARY KEY (`id`), CONSTRAINT `FK_491038792673ac92258fcab142c` FOREIGN KEY (`chapterId`) REFERENCES `chapters`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION, CONSTRAINT `FK_4f5774e2b5b9e963b5e0be8bc06` FOREIGN KEY (`sourceId`) REFERENCES `chapter_sources`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION) ENGINE=InnoDB',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP TABLE `chapter_upgrades`');
	}
}
