import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { DocumentFormat } from '@books/domain/enums/document-format.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import {
	Column,
	CreateDateColumn,
	DeleteDateColumn,
	Entity,
	Index,
	JoinColumn,
	JoinTable,
	ManyToMany,
	ManyToOne,
	OneToMany,
	PrimaryGeneratedColumn,
	Relation,
	Unique,
	UpdateDateColumn,
} from 'typeorm';
import { Book } from './book.entity';
import { ChapterComment } from './chapter-comment.entity';
import { Page } from './page.entity';
import { ScanGroup } from './scan-group.entity';

export const SCAN_GROUPS_JOIN_TABLE = 'chapters_scan_groups';

@Entity('chapters')
@Unique(['index', 'languageCode', 'book'])
@Index(['scrapingStatus', 'deletedAt', 'book'])
export class Chapter {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	@Column({
		type: 'varchar',
		length: 255,
		nullable: true,
	})
	title: string | null;

	@Column({
		type: 'varchar',
		length: 10,
		default: 'pt-BR',
	})
	languageCode: string;

	@Column({
		type: 'varchar',
		length: 500,
		nullable: true,
	})
	originalUrl: string | null;

	@Column({ type: 'decimal', precision: 15, scale: 5 })
	index: number;

	@Column({
		type: 'varchar',
		length: 255,
		nullable: true,
		default: null,
	})
	specificSelector: string | null;

	/**
	 * Tipo de conteúdo do capítulo
	 * - IMAGE: Páginas de imagem (mangás) - usa relação 'pages'
	 * - TEXT: Texto (novels) - usa campo 'content'
	 * - DOCUMENT: Arquivo (PDF/EPUB) - usa campo 'documentPath'
	 */
	@Column({
		type: 'enum',
		enum: ContentType,
		default: ContentType.IMAGE,
	})
	contentType: ContentType;

	/**
	 * Conteúdo textual do capítulo (usado quando contentType = TEXT)
	 * Suporta Markdown, HTML ou texto puro
	 */
	@Column({
		type: 'longtext',
		nullable: true,
	})
	content: string | null;

	/**
	 * Formato do conteúdo textual (MARKDOWN, HTML, PLAIN)
	 */
	@Column({
		type: 'enum',
		enum: ContentFormat,
		nullable: true,
	})
	contentFormat: ContentFormat | null;

	/**
	 * Caminho do arquivo de documento (usado quando contentType = DOCUMENT)
	 * Armazena PDFs, EPUBs, etc.
	 */
	@Column({
		type: 'varchar',
		length: 500,
		nullable: true,
	})
	documentPath: string | null;

	/**
	 * Formato do documento (PDF, EPUB)
	 */
	@Column({
		type: 'enum',
		enum: DocumentFormat,
		nullable: true,
	})
	documentFormat: DocumentFormat | null;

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

	@ManyToOne(() => Book, {
		onDelete: 'CASCADE',
	})
	@JoinColumn({ name: 'bookId' })
	book: Relation<Book>;

	@OneToMany(
		() => Page,
		(page) => page.chapter,
		{ cascade: true },
	)
	pages: Relation<Page[]>;

	@OneToMany(
		() => ChapterComment,
		(comment) => comment.chapter,
	)
	comments: Relation<ChapterComment[]>;

	@ManyToMany(() => ScanGroup)
	@JoinTable({
		name: SCAN_GROUPS_JOIN_TABLE,
		joinColumn: { name: 'chapterId' },
		inverseJoinColumn: { name: 'scanGroupId' },
	})
	scanGroups: Relation<ScanGroup[]>;

	@Column({
		type: 'boolean',
		default: false,
	})
	isFinal: boolean;

	/** Some page was uploaded by a person since the chapter was last scraped. */
	@Column({ type: 'boolean', default: false })
	manualPages: boolean;

	@CreateDateColumn()
	createdAt: Date;

	@UpdateDateColumn()
	updatedAt: Date;

	@DeleteDateColumn()
	deletedAt: Date;
}
