import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('scan_groups')
export class ScanGroup {
	@PrimaryGeneratedColumn('uuid')
	id: string;

	/** Compared byte by byte, so the code and the unique index agree on which names are the same. */
	@Column({ length: 255, unique: true, collation: 'utf8mb4_bin' })
	name: string;

	@Column({ type: 'varchar', length: 500, nullable: true })
	url: string | null;
}
