import { MigrationInterface, QueryRunner } from 'typeorm';

const FOREIGN_KEY_INDEX = 'FK_ff5d10b3ea5b3295cf2ac4f24e4';

export class PageChapterDeletedIndex1798751450000
	implements MigrationInterface
{
	public async up(queryRunner: QueryRunner): Promise<void> {
		await queryRunner.query(
			'CREATE INDEX `IDX_4101731a14634655f1d8795f0e` ON `pages` (`chapterId`, `deletedAt`)',
		);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		// MySQL drops the index it made for the foreign key once this one can
		// serve it, and refuses to drop this one while no other can.
		const foreignKeyIndex: unknown[] = await queryRunner.query(
			`SHOW INDEX FROM \`pages\` WHERE Key_name = '${FOREIGN_KEY_INDEX}'`,
		);
		if (foreignKeyIndex.length === 0) {
			await queryRunner.query(
				`CREATE INDEX \`${FOREIGN_KEY_INDEX}\` ON \`pages\` (\`chapterId\`)`,
			);
		}
		await queryRunner.query(
			'DROP INDEX `IDX_4101731a14634655f1d8795f0e` ON `pages`',
		);
	}
}
