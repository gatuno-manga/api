import { DataMigrationsModule } from '@/infrastructure/data-migrations/data-migrations.module';
import { RedisModule } from '@/infrastructure/redis/redis.module';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '@users/users.module';
import { AuthModule } from 'src/auth/auth.module';
import { I_CHAPTER_UPGRADE_REPOSITORY } from 'src/books/application/ports/chapter-upgrade-repository.interface';
import { I_COVER_REPOSITORY } from 'src/books/application/ports/cover-repository.interface';
import { I_PAGE_REPOSITORY } from 'src/books/application/ports/page-repository.interface';
import { TypeOrmChapterUpgradeRepositoryAdapter } from 'src/books/infrastructure/database/adapters/typeorm-chapter-upgrade-repository.adapter';
import { TypeOrmCoverRepositoryAdapter } from 'src/books/infrastructure/database/adapters/typeorm-cover-repository.adapter';
import { TypeOrmPageRepositoryAdapter } from 'src/books/infrastructure/database/adapters/typeorm-page-repository.adapter';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { ChapterUpgradePage } from 'src/books/infrastructure/database/entities/chapter-upgrade-page.entity';
import { ChapterUpgrade } from 'src/books/infrastructure/database/entities/chapter-upgrade.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import { Cover } from 'src/books/infrastructure/database/entities/cover.entity';
import { Page } from 'src/books/infrastructure/database/entities/page.entity';
import { AppConfigModule } from 'src/infrastructure/app-config/app-config.module';
import { I_USER_IMAGE_REPOSITORY } from 'src/users/application/ports/user-image-repository.interface';
import { TypeOrmUserImageRepositoryAdapter } from 'src/users/infrastructure/database/adapters/typeorm-user-image-repository.adapter';
import { UserImage } from 'src/users/infrastructure/database/entities/user-image.entity';
import { User } from 'src/users/infrastructure/database/entities/user.entity';
import { IFileCompressor } from './application/ports/file-compressor.interface';
import { STORED_FILE_REFERENCES_PORT } from './application/ports/stored-file-references.port';
import { FileCleanupService } from './application/services/file-cleanup.service';
import { FilesService } from './application/services/files.service';
import { ImageReprocessingService } from './application/services/image-reprocessing.service';
import { BooksImageUpdateStrategy } from './application/strategies/image-update/books-image-update.strategy';
import { UsersImageUpdateStrategy } from './application/strategies/image-update/users-image-update.strategy';
import {
	HandleImageProcessingCompletedUseCase,
	IMAGE_UPDATE_STRATEGIES,
} from './application/use-cases/handle-image-processing-completed.use-case';
import { FileCompressorFactory } from './infrastructure/adapters/file-compressor.factory';
import { KafkaEventPublisherAdapter } from './infrastructure/adapters/kafka-event-publisher.adapter';
import { NoCompressionAdapter } from './infrastructure/adapters/no-compression.adapter';
import { S3StorageAdapter } from './infrastructure/adapters/s3-storage.adapter';
import { SharpAdapter } from './infrastructure/adapters/sharp.adapter';
import { TypeOrmStoredFileReferencesAdapter } from './infrastructure/adapters/typeorm-stored-file-references.adapter';
import { FileCleanupController } from './infrastructure/controllers/file-cleanup.controller';
import { FilesController } from './infrastructure/controllers/files.controller';
import { ImageBackfillController } from './infrastructure/controllers/image-backfill.controller';
import { ImageProcessingController } from './infrastructure/controllers/image-processing.controller';
import { RecoverCutTallPagesMigration } from './infrastructure/data-migrations/recover-cut-tall-pages.migration';
import { FileCleanupCron } from './infrastructure/framework/file-cleanup.cron';
import { ImageReprocessingCron } from './infrastructure/framework/image-reprocessing.cron';

@Module({
	controllers: [
		FileCleanupController,
		FilesController,
		ImageProcessingController,
		ImageBackfillController,
	],
	providers: [
		FilesService,
		FileCleanupService,
		ImageReprocessingService,
		FileCleanupCron,
		ImageReprocessingCron,
		RecoverCutTallPagesMigration,
		FileCompressorFactory,
		SharpAdapter,
		NoCompressionAdapter,
		S3StorageAdapter,
		KafkaEventPublisherAdapter,
		HandleImageProcessingCompletedUseCase,
		BooksImageUpdateStrategy,
		UsersImageUpdateStrategy,
		{
			provide: IMAGE_UPDATE_STRATEGIES,
			useFactory: (
				books: BooksImageUpdateStrategy,
				users: UsersImageUpdateStrategy,
			) => [books, users],
			inject: [BooksImageUpdateStrategy, UsersImageUpdateStrategy],
		},
		{
			provide: STORED_FILE_REFERENCES_PORT,
			useClass: TypeOrmStoredFileReferencesAdapter,
		},
		{ provide: I_PAGE_REPOSITORY, useClass: TypeOrmPageRepositoryAdapter },
		{
			provide: I_COVER_REPOSITORY,
			useClass: TypeOrmCoverRepositoryAdapter,
		},
		{
			provide: I_CHAPTER_UPGRADE_REPOSITORY,
			useClass: TypeOrmChapterUpgradeRepositoryAdapter,
		},
		{
			provide: I_USER_IMAGE_REPOSITORY,
			useClass: TypeOrmUserImageRepositoryAdapter,
		},
		{
			provide: 'STORAGE_PORT',
			useClass: S3StorageAdapter,
		},
		{
			provide: 'EVENT_PUBLISHER_PORT',
			useClass: KafkaEventPublisherAdapter,
		},
		{
			provide: 'FILE_COMPRESSORS',
			useFactory: (noCompressionAdapter: NoCompressionAdapter) => {
				return [
					noCompressionAdapter, // Único ativo localmente agora
				];
			},
			inject: [NoCompressionAdapter],
		},
		{
			provide: 'COMPRESSOR_FACTORY_INIT',
			useFactory: (
				factory: FileCompressorFactory,
				compressors: IFileCompressor[],
			) => {
				factory.registerCompressors(compressors);
				return factory;
			},
			inject: [FileCompressorFactory, 'FILE_COMPRESSORS'],
		},
	],
	imports: [
		AppConfigModule,
		DataMigrationsModule,
		forwardRef(() => AuthModule),
		forwardRef(() => UsersModule),
		RedisModule,
		TypeOrmModule.forFeature([
			Page,
			Cover,
			Book,
			Chapter,
			ChapterUpgrade,
			ChapterUpgradePage,
			User,
			UserImage,
		]),
	],
	exports: [FilesService, FileCleanupService],
})
export class FilesModule {}
