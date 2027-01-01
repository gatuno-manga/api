import { ChapterUpgradeStatus } from '@books/domain/enums/chapter-upgrade-status.enum';
import { UpgradeDecision } from '@books/domain/policies/chapter-quality.policy';
import {
	Column,
	CreateDateColumn,
	Entity,
	Index,
	JoinColumn,
	ManyToOne,
	OneToMany,
	PrimaryGeneratedColumn,
	Relation,
	UpdateDateColumn,
} from 'typeorm';
import { ChapterSource } from './chapter-source.entity';
import { ChapterUpgradePage } from './chapter-upgrade-page.entity';
import { Chapter } from './chapter.entity';

@Entity('chapter_upgrades')
@Index(['status', 'expiresAt'])
export class ChapterUpgrade {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({ type: 'varchar', length: 36 })
	chapterId: string;

	@ManyToOne(() => Chapter, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'chapterId' })
	chapter: Relation<Chapter>;

	/** Null when the website says that the page is another chapter. */
	@Column({ type: 'varchar', length: 36, nullable: true })
	sourceId: string | null;

	@ManyToOne(() => ChapterSource, { nullable: true, onDelete: 'SET NULL' })
	@JoinColumn({ name: 'sourceId' })
	source: Relation<ChapterSource> | null;

	@Column({ type: 'varchar', length: 20 })
	status: ChapterUpgradeStatus;

	@Column({ type: 'varchar', length: 20, nullable: true })
	decision: UpgradeDecision | null;

	@Column({ type: 'text', nullable: true })
	failureReason: string | null;

	/** What the chapter had before the swap, to undo it. */
	@Column({ type: 'varchar', length: 500, nullable: true })
	previousUrl: string | null;

	@Column({ type: 'varchar', length: 255, nullable: true })
	previousSelector: string | null;

	@Column({ type: 'json', nullable: true })
	previousScanGroupIds: string[] | null;

	/** Limit of the current status: to answer, to decide, or to undo. */
	@Column({ type: 'datetime' })
	expiresAt: Date;

	@OneToMany(
		() => ChapterUpgradePage,
		(page) => page.upgrade,
	)
	pages: Relation<ChapterUpgradePage[]>;

	@CreateDateColumn()
	createdAt: Date;

	@UpdateDateColumn()
	updatedAt: Date;
}
