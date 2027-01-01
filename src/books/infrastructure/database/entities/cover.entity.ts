import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { ImageMetadata } from 'src/common/domain/value-objects/image-metadata.vo';
import { ImageVariant } from 'src/common/domain/value-objects/image-variant.vo';
import {
	Column,
	CreateDateColumn,
	DeleteDateColumn,
	Entity,
	Index,
	ManyToOne,
	PrimaryGeneratedColumn,
	Relation,
	UpdateDateColumn,
} from 'typeorm';
import { Book } from './book.entity';

@Entity('covers')
export class Cover {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column()
	url: string;

	@Column()
	title: string;

	@Column({ default: 0 })
	index: number;

	@Column({ type: 'json', nullable: true })
	metadata: ImageMetadata | null;

	@Column({ type: 'json', nullable: true })
	variants: ImageVariant[] | null;

	@Column({ type: 'varchar', length: 255, nullable: true })
	@Index()
	imageHash: string | null;

	@Column({ type: 'text', nullable: true })
	originalUrl: string | null;

	/** Page of the website that listed the cover. */
	@Column({ type: 'text', nullable: true })
	sourceUrl: string | null;

	@Column({ default: false })
	selected: boolean;

	/** False when a person chose the cover, which then is never replaced. */
	@Column({ default: false })
	autoSelected: boolean;

	@Column({
		type: 'enum',
		enum: ScrapingStatus,
		nullable: true,
		default: null,
	})
	scrapingStatus: ScrapingStatus | null;

	@Column({
		default: 0,
	})
	retries: number;

	/** When the permanent failure was reported; a reset, a success, or a new attempt clears it. */
	@Column({ type: 'datetime', nullable: true, select: false })
	failureReportedAt: Date | null;

	@ManyToOne(
		() => Book,
		(book) => book.covers,
		{ onDelete: 'CASCADE' },
	)
	book: Relation<Book>;

	@CreateDateColumn()
	createdAt: Date;

	@UpdateDateColumn()
	updatedAt: Date;

	@DeleteDateColumn()
	deletedAt: Date | null;
}
