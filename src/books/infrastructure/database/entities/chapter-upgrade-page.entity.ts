import { UpgradePageRole } from '@books/domain/enums/upgrade-page-role.enum';
import { ImageMetadata } from 'src/common/domain/value-objects/image-metadata.vo';
import {
	Column,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	PrimaryGeneratedColumn,
	Relation,
} from 'typeorm';
import { ChapterUpgrade } from './chapter-upgrade.entity';

@Entity('chapter_upgrade_pages')
export class ChapterUpgradePage {
	@PrimaryGeneratedColumn()
	id: number;

	@Column({ type: 'varchar', length: 36 })
	upgradeId: string;

	@ManyToOne(
		() => ChapterUpgrade,
		(upgrade) => upgrade.pages,
		{ onDelete: 'CASCADE' },
	)
	@JoinColumn({ name: 'upgradeId' })
	upgrade: Relation<ChapterUpgrade>;

	@Column({ type: 'varchar', length: 20 })
	role: UpgradePageRole;

	@Column()
	index: number;

	/** The result of the image processing finds the page by its path. */
	@Index()
	@Column()
	path: string;

	@Column({ type: 'json', nullable: true })
	metadata: ImageMetadata | null;
}
