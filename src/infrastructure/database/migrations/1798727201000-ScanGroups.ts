import { MigrationInterface, QueryRunner } from 'typeorm';

export class ScanGroups1798727201000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE TABLE `scan_groups` (`id` varchar(36) NOT NULL, `name` varchar(255) COLLATE utf8mb4_bin NOT NULL, `url` varchar(500) NULL, UNIQUE INDEX `IDX_fb4d48461c75238ebe91c235bb` (`name`), PRIMARY KEY (`id`)) ENGINE=InnoDB',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query('DROP TABLE `scan_groups`');
	}
}
