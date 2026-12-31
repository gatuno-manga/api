import { CacheModule } from '@nestjs/cache-manager';
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfigModule } from 'src/infrastructure/app-config/app-config.module';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { openMigratedDataSource } from './migrated-data-source';
import { config as primaryDatabaseConfig } from './primary-database.config';
import { config as redisCacheConfig } from './redis-cache.config';
@Global()
@Module({
	imports: [
		TypeOrmModule.forRootAsync({
			imports: [AppConfigModule],
			inject: [AppConfigService],
			useFactory: primaryDatabaseConfig,
			dataSourceFactory: openMigratedDataSource,
		}),
		CacheModule.registerAsync(redisCacheConfig),
	],
})
export class DatabaseModule {}
