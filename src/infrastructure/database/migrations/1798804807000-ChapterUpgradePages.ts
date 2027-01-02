import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterUpgradePages1798804807000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE TABLE `chapter_upgrade_pages` (`id` int NOT NULL AUTO_INCREMENT, `upgradeId` varchar(36) NOT NULL, `role` varchar(20) NOT NULL, `index` int NOT NULL, `path` varchar(255) NOT NULL, `metadata` json NULL, INDEX `IDX_59b84b43626a75e6177a2374de` (`path`), PRIMARY KEY (`id`), CONSTRAINT `FK_487f0ae105eb4aa185a12309925` FOREIGN KEY (`upgradeId`) REFERENCES `chapter_upgrades`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP TABLE `chapter_upgrade_pages`');
	}
}
