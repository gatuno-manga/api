import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { ReplicationDatabaseType } from './database-types';

export const config = (
	configService: AppConfigService,
): TypeOrmModuleOptions => ({
	type: configService.database.type as ReplicationDatabaseType,
	host: configService.database.host,
	port: configService.database.port,
	username: configService.database.username,
	password: configService.database.password,
	database: configService.database.name,
	entities: [`${__dirname}/../../**/*.entity{.ts,.js}`],
	synchronize: false,
	migrations: [`${__dirname}/migrations/*{.ts,.js}`],
	poolSize: 20,
	extra: {
		connectionLimit: 20,
		waitForConnections: true,
		queueLimit: 0,
		connectTimeout: 10000,
	},
	maxQueryExecutionTime: 5000,
	retryAttempts: 10,
	retryDelay: 3000,
});
