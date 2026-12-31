import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataMigrationRecord } from './data-migration-record.entity';
import { DataMigrationRunner } from './data-migration.runner';

@Module({
	imports: [TypeOrmModule.forFeature([DataMigrationRecord])],
	providers: [DataMigrationRunner],
	exports: [DataMigrationRunner],
})
export class DataMigrationsModule {}
