import { AppConfigModule } from '@app-config/app-config.module';
import { AppConfigService } from '@app-config/app-config.service';
import { AuthModule } from '@auth/auth.module';
import { Module, forwardRef } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '@users/users.module';
import { Partitioners } from 'kafkajs';
import { I_WEBSITE_CACHE } from './application/ports/website-cache.interface';
import { I_WEBSITE_REPOSITORY } from './application/ports/website-repository.interface';
import { WebsiteService } from './application/services/website.service';
import { RedisWebsiteCacheAdapter } from './infrastructure/cache/adapters/redis-website-cache.adapter';
import { TypeOrmWebsiteRepositoryAdapter } from './infrastructure/database/adapters/typeorm-website-repository.adapter';
import { Website } from './infrastructure/database/entities/website.entity';
import { WebsiteController } from './infrastructure/http/controllers/website.controller';
import { ReplyKafkaClient } from './infrastructure/messaging/reply-kafka.client';

@Module({
	controllers: [WebsiteController],
	providers: [
		{
			provide: I_WEBSITE_REPOSITORY,
			useClass: TypeOrmWebsiteRepositoryAdapter,
		},
		{
			provide: I_WEBSITE_CACHE,
			useClass: RedisWebsiteCacheAdapter,
		},
		WebsiteService,
	],
	exports: [I_WEBSITE_REPOSITORY, WebsiteService, ClientsModule],
	imports: [
		forwardRef(() => AuthModule),
		forwardRef(() => UsersModule),
		AppConfigModule,
		TypeOrmModule.forFeature([Website]),
		ClientsModule.registerAsync([
			{
				name: 'SCRAPER_SERVICE',
				imports: [AppConfigModule],
				inject: [AppConfigService],
				useFactory: (configService: AppConfigService) => ({
					transport: Transport.KAFKA,
					options: {
						client: {
							clientId: 'gatuno-api',
							brokers: [configService.kafkaBroker],
						},
						consumer: {
							groupId: 'scraper-consumer',
						},
						producer: {
							createPartitioner: Partitioners.LegacyPartitioner,
						},
					},
				}),
			},
			{
				// Separado do SCRAPER_SERVICE: uma falha ao assinar a resposta do
				// teste de script não pode parar os envios de scraping.
				name: 'SCRIPT_TEST_CLIENT',
				imports: [AppConfigModule],
				inject: [AppConfigService],
				useFactory: (configService: AppConfigService) => ({
					customClass: ReplyKafkaClient,
					options: {
						client: {
							clientId: 'gatuno-api-script-test',
							brokers: [configService.kafkaBroker],
						},
						consumer: {
							groupId: 'script-test-consumer',
						},
						// Sem isto, uma resposta que chegue antes da primeira leitura
						// de um grupo novo seria pulada.
						subscribe: { fromBeginning: true },
						producer: {
							createPartitioner: Partitioners.LegacyPartitioner,
						},
					},
				}),
			},
		]),
	],
})
export class WebsitesModule {}
