import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChapterSources1798804802000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE TABLE `chapter_sources` (`id` varchar(36) NOT NULL, `chapterId` varchar(36) NOT NULL, `url` varchar(500) NOT NULL, `listedIndex` decimal(15,5) NULL, `specificSelector` varchar(255) NULL, `scanGroups` json NULL, `failedAt` datetime NULL, UNIQUE INDEX `IDX_c92db3c0b0a98a657ceb1a753b` (`chapterId`, `url`), PRIMARY KEY (`id`), CONSTRAINT `FK_d523e7073f3fb885c3ad19828c2` FOREIGN KEY (`chapterId`) REFERENCES `chapters`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION) ENGINE=InnoDB',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP TABLE `chapter_sources`');
	}
}
