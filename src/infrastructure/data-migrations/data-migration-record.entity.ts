import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

@Entity('data_migrations')
export class DataMigrationRecord {
	@PrimaryColumn({ type: 'varchar', length: 191 })
	name: string;

	@Column({ type: 'int' })
	durationMs: number;

	@CreateDateColumn()
	executedAt: Date;
}
