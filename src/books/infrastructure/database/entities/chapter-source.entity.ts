import {
	Column,
	Entity,
	JoinColumn,
	ManyToOne,
	PrimaryGeneratedColumn,
	Relation,
	Unique,
} from 'typeorm';
import { Chapter } from './chapter.entity';

@Entity('chapter_sources')
@Unique(['chapterId', 'url'])
export class ChapterSource {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({ type: 'varchar', length: 36 })
	chapterId: string;

	@ManyToOne(() => Chapter, { onDelete: 'CASCADE' })
	@JoinColumn({ name: 'chapterId' })
	chapter: Relation<Chapter>;

	@Column({ length: 500 })
	url: string;

	/** The index in the list of the website; unknown for a page that the chapter left. */
	@Column({ type: 'decimal', precision: 15, scale: 5, nullable: true })
	listedIndex: number | null;

	@Column({ type: 'varchar', length: 255, nullable: true })
	specificSelector: string | null;

	/** As the website's script gave them. */
	@Column({ type: 'json', nullable: true })
	scanGroups: unknown;

	/** Last failure since the chapter was last stored. */
	@Column({ type: 'datetime', nullable: true })
	failedAt: Date | null;

	/** Last time its version was compared with the current one. */
	@Column({ type: 'datetime', nullable: true })
	triedAt: Date | null;
}
