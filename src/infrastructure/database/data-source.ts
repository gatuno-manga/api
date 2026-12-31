import { ConfigService } from '@nestjs/config';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { DataSource, DataSourceOptions } from 'typeorm';
import { config } from './primary-database.config';

/** Used only by the TypeORM CLI. */
export default new DataSource(
	config(new AppConfigService(new ConfigService())) as DataSourceOptions,
);
