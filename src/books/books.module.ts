import { RedisModule } from '@/infrastructure/redis/redis.module';
import { SyncModule } from '@/sync/sync.module';
import { AppConfigModule } from '@app-config/app-config.module';
import { AuthModule } from '@auth/auth.module';
import { FilesModule } from '@files/files.module';
import { LoggingModule } from '@logging/logging.module';
import { MetricsModule } from '@metrics/metrics.module';
import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@users/infrastructure/database/entities/user.entity';
import { UsersModule } from '@users/users.module';
import { WebsitesModule } from '@websites/websites.module';
import { I_UNIT_OF_WORK } from 'src/common/application/ports/unit-of-work.interface';
import { I_AUTHOR_REPOSITORY } from './application/ports/author-repository.interface';
import { I_BOOK_READING_PROGRESS_REPOSITORY } from './application/ports/book-reading-progress-repository.interface';
import { I_BOOK_RELATIONSHIP_REPOSITORY } from './application/ports/book-relationship-repository.interface';
import { I_BOOK_REPOSITORY } from './application/ports/book-repository.interface';
import { I_CHAPTER_COMMENT_REPOSITORY } from './application/ports/chapter-comment-repository.interface';
import { I_CHAPTER_READ_REPOSITORY } from './application/ports/chapter-read-repository.interface';
import { I_CHAPTER_REPOSITORY } from './application/ports/chapter-repository.interface';
import { I_CHAPTER_SOURCE_REPOSITORY } from './application/ports/chapter-source-repository.interface';
import { I_CHAPTER_UPGRADE_REPOSITORY } from './application/ports/chapter-upgrade-repository.interface';
import { I_COVER_REPOSITORY } from './application/ports/cover-repository.interface';
import { I_HTML_SANITIZER } from './application/ports/html-sanitizer.interface';
import { I_PAGE_REPOSITORY } from './application/ports/page-repository.interface';
import { I_SCAN_GROUP_REPOSITORY } from './application/ports/scan-group-repository.interface';
import { I_SENSITIVE_CONTENT_REPOSITORY } from './application/ports/sensitive-content-repository.interface';
import { I_TAG_REPOSITORY } from './application/ports/tag-repository.interface';
import { ChapterCommentsSyncProvider } from './application/providers/chapter-comments-sync.provider';
import { AdminSystemManagementService } from './application/services/admin-system-management.service';
import { AuthorsService } from './application/services/authors.service';
import { BookBookRelationshipService } from './application/services/book-book-relationship.service';
import { BookContentUpdateService } from './application/services/book-content-update.service';
import { BookCreationService } from './application/services/book-creation.service';
import { BookDataLoaderService } from './application/services/book-dataloader.service';
import { BookDeletionService } from './application/services/book-deletion.service';
import { BookQueryService } from './application/services/book-query.service';
import { BookRelationshipService } from './application/services/book-relationship.service';
import { BookUpdateService } from './application/services/book-update.service';
import { BookUploadService } from './application/services/book-upload.service';
import { BooksService } from './application/services/books.service';
import { ChapterCommentsService } from './application/services/chapter-comments.service';
import { ChapterManagementService } from './application/services/chapter-management.service';
import { ChapterSourceService } from './application/services/chapter-source.service';
import { ChapterTextSanitizerService } from './application/services/chapter-text-sanitizer.service';
import { ChapterUpgradeService } from './application/services/chapter-upgrade.service';
import { ChapterService } from './application/services/chapter.service';
import { CoverSelectionService } from './application/services/cover-selection.service';
import { DownloadModule } from './application/services/download.module';
import { ScanGroupService } from './application/services/scan-group.service';
import { SensitiveContentService } from './application/services/sensitive-content.service';
import { TagsService } from './application/services/tags.service';
import { TypeOrmAuthorRepositoryAdapter } from './infrastructure/database/adapters/typeorm-author-repository.adapter';
import { TypeOrmBookReadingProgressRepositoryAdapter } from './infrastructure/database/adapters/typeorm-book-reading-progress-repository.adapter';
import { TypeOrmBookRelationshipRepositoryAdapter } from './infrastructure/database/adapters/typeorm-book-relationship-repository.adapter';
import { TypeOrmBookRepositoryAdapter } from './infrastructure/database/adapters/typeorm-book-repository.adapter';
import { TypeOrmChapterCommentRepositoryAdapter } from './infrastructure/database/adapters/typeorm-chapter-comment-repository.adapter';
import { TypeOrmChapterReadRepositoryAdapter } from './infrastructure/database/adapters/typeorm-chapter-read-repository.adapter';
import { TypeOrmChapterRepositoryAdapter } from './infrastructure/database/adapters/typeorm-chapter-repository.adapter';
import { TypeOrmChapterSourceRepositoryAdapter } from './infrastructure/database/adapters/typeorm-chapter-source-repository.adapter';
import { TypeOrmChapterUpgradeRepositoryAdapter } from './infrastructure/database/adapters/typeorm-chapter-upgrade-repository.adapter';
import { TypeOrmCoverRepositoryAdapter } from './infrastructure/database/adapters/typeorm-cover-repository.adapter';
import { TypeOrmPageRepositoryAdapter } from './infrastructure/database/adapters/typeorm-page-repository.adapter';
import { TypeOrmScanGroupRepositoryAdapter } from './infrastructure/database/adapters/typeorm-scan-group-repository.adapter';
import { TypeOrmSensitiveContentRepositoryAdapter } from './infrastructure/database/adapters/typeorm-sensitive-content-repository.adapter';
import { TypeOrmTagRepositoryAdapter } from './infrastructure/database/adapters/typeorm-tag-repository.adapter';
import { TypeOrmUnitOfWorkAdapter } from './infrastructure/database/adapters/typeorm-unit-of-work.adapter';
import { AuthorBiography } from './infrastructure/database/entities/author-biography.entity';
import { Author } from './infrastructure/database/entities/author.entity';
import { BookDescription } from './infrastructure/database/entities/book-description.entity';
import { BookRelationship } from './infrastructure/database/entities/book-relationship.entity';
import { Book } from './infrastructure/database/entities/book.entity';
import { ChapterComment } from './infrastructure/database/entities/chapter-comment.entity';
import { ChapterRead } from './infrastructure/database/entities/chapter-read.entity';
import { ChapterSource } from './infrastructure/database/entities/chapter-source.entity';
import { ChapterUpgradePage } from './infrastructure/database/entities/chapter-upgrade-page.entity';
import { ChapterUpgrade } from './infrastructure/database/entities/chapter-upgrade.entity';
import { Chapter } from './infrastructure/database/entities/chapter.entity';
import { Cover } from './infrastructure/database/entities/cover.entity';
import { Page } from './infrastructure/database/entities/page.entity';
import { ScanGroup } from './infrastructure/database/entities/scan-group.entity';
import { SensitiveContent } from './infrastructure/database/entities/sensitive-content.entity';
import { Tag } from './infrastructure/database/entities/tags.entity';
import { ChapterSubscriber } from './infrastructure/database/subscribers/chapter.subscriber';
import { BookInitEvents } from './infrastructure/events/book.init.events';
import { BookScrapingEvents } from './infrastructure/events/book.scraping.events';
import { FileDeletionEvents } from './infrastructure/events/file-deletion.events';
import { ChapterUpgradeRefusedFilter } from './infrastructure/filters/chapter-upgrade-refused.filter';
import { EmptyChapterTextFilter } from './infrastructure/filters/empty-chapter-text.filter';
import { InvalidBookListCursorFilter } from './infrastructure/filters/invalid-book-list-cursor.filter';
import { BooksGateway } from './infrastructure/gateways/books.gateway';
import { AdminTroubleshootingResolver } from './infrastructure/graphql/resolvers/admin-troubleshooting.resolver';
import { BookResolver } from './infrastructure/graphql/resolvers/book.resolver';
import { ChapterResolver } from './infrastructure/graphql/resolvers/chapter.resolver';
import {
	CoverResolver,
	PageResolver,
} from './infrastructure/graphql/resolvers/media.resolver';
import { AdminBookRelationshipsController } from './infrastructure/http/controllers/admin-book-relationships.controller';
import { AdminBooksDashboardController } from './infrastructure/http/controllers/admin-books-dashboard.controller';
import { AdminBooksUploadController } from './infrastructure/http/controllers/admin-books-upload.controller';
import { AdminBooksController } from './infrastructure/http/controllers/admin-books.controller';
import { AdminChapterUpgradesController } from './infrastructure/http/controllers/admin-chapter-upgrades.controller';
import { AdminSystemManagementController } from './infrastructure/http/controllers/admin-system-management.controller';
import { AuthorsController } from './infrastructure/http/controllers/authors.controller';
import { BooksController } from './infrastructure/http/controllers/books.controller';
import { ChapterCommentsController } from './infrastructure/http/controllers/chapter-comments.controller';
import { ChapterController } from './infrastructure/http/controllers/chapter.controller';
import { SensitiveContentController } from './infrastructure/http/controllers/sensitive-content.controller';
import { TagsController } from './infrastructure/http/controllers/tags.controller';
import { BookUpdateProcessor } from './infrastructure/jobs/book-update.processor';
import { BookUpdateScheduler } from './infrastructure/jobs/book-update.scheduler';
import { BookUpdateJobService } from './infrastructure/jobs/book-update.service';
import { ChapterScrapingJob } from './infrastructure/jobs/chapter-scraping.job';
import { ChapterScrapingService } from './infrastructure/jobs/chapter-scraping.service';
import { ChapterScrapingSharedService } from './infrastructure/jobs/chapter-scraping.shared';
import { ChapterUpgradeCron } from './infrastructure/jobs/chapter-upgrade.cron';
import { CoverImageProcessor } from './infrastructure/jobs/cover-image.processor';
import { CoverImageService } from './infrastructure/jobs/cover-image.service';
import { FixChapterProcessor } from './infrastructure/jobs/fix-chapter.processor';
import { FixChapterService } from './infrastructure/jobs/fix-chapter.service';
import { QueueAutoPauseListener } from './infrastructure/jobs/queue-auto-pause.listener';
import { ScrapingRecoveryScheduler } from './infrastructure/jobs/scraping-recovery.scheduler';
import { TextProcessingProcessor } from './infrastructure/jobs/text-processing.processor';
import { BooksKafkaConsumer } from './infrastructure/messaging/books-kafka.consumer';
import { BooksNotifier } from './infrastructure/notifiers/books.notifier';
import { ContentUploadedListener } from './infrastructure/notifiers/content-uploaded.listener';
import { SanitizeHtmlAdapter } from './infrastructure/sanitizers/sanitize-html.adapter';

@Module({
	imports: [
		WebsitesModule,
		AppConfigModule,
		FilesModule,
		LoggingModule,
		MetricsModule,
		RedisModule,
		ScheduleModule.forRoot(),
		DownloadModule,
		forwardRef(() => UsersModule),
		forwardRef(() => SyncModule),
		TypeOrmModule.forFeature([
			Book,
			BookRelationship,
			Page,
			Chapter,
			ChapterComment,
			User,
			Tag,
			Author,
			AuthorBiography,
			ChapterRead,
			SensitiveContent,
			Cover,
			BookDescription,
			ScanGroup,
			ChapterSource,
			ChapterUpgrade,
			ChapterUpgradePage,
		]),
		forwardRef(() => AuthModule),
		BullModule.registerQueue(
			{
				name: 'chapter-scraping',
				defaultJobOptions: {
					attempts: 3,
					removeOnFail: 10,
					delay: 10000,
					backoff: {
						type: 'exponential',
						delay: 5000,
					},
				},
			},
			{
				name: 'cover-image-queue',
				defaultJobOptions: {
					attempts: 3,
					removeOnFail: 10,
					delay: 10000,
					backoff: {
						type: 'exponential',
						delay: 5000,
					},
				},
			},
			{
				name: 'fix-chapter-queue',
				defaultJobOptions: {
					attempts: 3,
					removeOnFail: 10,
					delay: 10000,
					backoff: {
						type: 'exponential',
						delay: 5000,
					},
				},
			},
			{
				name: 'book-update-queue',
				defaultJobOptions: {
					attempts: 3,
					removeOnFail: 10,
					delay: 30000, // 30 segundos entre jobs
					backoff: {
						type: 'exponential',
						delay: 60000, // 1 minuto de backoff
					},
				},
			},
			{
				name: 'text-processing-queue',
				defaultJobOptions: {
					attempts: 3,
					removeOnFail: 20,
					delay: 5000,
					backoff: {
						type: 'exponential',
						delay: 5000,
					},
				},
			},
		),
	],
	controllers: [
		BooksController,
		ChapterController,
		ChapterCommentsController,
		SensitiveContentController,
		TagsController,
		AuthorsController,
		AdminBooksController,
		AdminBookRelationshipsController,
		AdminBooksUploadController,
		AdminBooksDashboardController,
		AdminSystemManagementController,
		AdminChapterUpgradesController,
		BooksKafkaConsumer,
	],
	providers: [
		// Global, so every REST or GraphQL caller of the book list answers a
		// bad cursor with 400; it catches nothing else.
		{ provide: APP_FILTER, useClass: InvalidBookListCursorFilter },
		{ provide: APP_FILTER, useClass: EmptyChapterTextFilter },
		{ provide: APP_FILTER, useClass: ChapterUpgradeRefusedFilter },
		{ provide: I_HTML_SANITIZER, useClass: SanitizeHtmlAdapter },
		{ provide: I_BOOK_REPOSITORY, useClass: TypeOrmBookRepositoryAdapter },
		{
			provide: I_CHAPTER_REPOSITORY,
			useClass: TypeOrmChapterRepositoryAdapter,
		},
		{
			provide: I_COVER_REPOSITORY,
			useClass: TypeOrmCoverRepositoryAdapter,
		},
		{ provide: I_PAGE_REPOSITORY, useClass: TypeOrmPageRepositoryAdapter },
		{ provide: I_TAG_REPOSITORY, useClass: TypeOrmTagRepositoryAdapter },
		{
			provide: I_AUTHOR_REPOSITORY,
			useClass: TypeOrmAuthorRepositoryAdapter,
		},
		{
			provide: I_SENSITIVE_CONTENT_REPOSITORY,
			useClass: TypeOrmSensitiveContentRepositoryAdapter,
		},
		{
			provide: I_BOOK_RELATIONSHIP_REPOSITORY,
			useClass: TypeOrmBookRelationshipRepositoryAdapter,
		},
		{
			provide: I_CHAPTER_READ_REPOSITORY,
			useClass: TypeOrmChapterReadRepositoryAdapter,
		},
		{
			provide: I_BOOK_READING_PROGRESS_REPOSITORY,
			useClass: TypeOrmBookReadingProgressRepositoryAdapter,
		},
		{
			provide: I_CHAPTER_COMMENT_REPOSITORY,
			useClass: TypeOrmChapterCommentRepositoryAdapter,
		},
		{
			provide: I_SCAN_GROUP_REPOSITORY,
			useClass: TypeOrmScanGroupRepositoryAdapter,
		},
		{
			provide: I_CHAPTER_SOURCE_REPOSITORY,
			useClass: TypeOrmChapterSourceRepositoryAdapter,
		},
		{
			provide: I_CHAPTER_UPGRADE_REPOSITORY,
			useClass: TypeOrmChapterUpgradeRepositoryAdapter,
		},
		{
			provide: I_UNIT_OF_WORK,
			useClass: TypeOrmUnitOfWorkAdapter,
		},
		BooksService,
		ScanGroupService,
		ChapterSourceService,
		ChapterUpgradeService,
		ChapterUpgradeCron,
		CoverSelectionService,
		BookScrapingEvents,
		BookInitEvents,
		ChapterService,
		ChapterCommentsService,
		AuthorsService,
		TagsService,
		SensitiveContentService,
		ChapterScrapingJob,
		ChapterScrapingService,
		ChapterScrapingSharedService,
		ScrapingRecoveryScheduler,
		CoverImageService,
		CoverImageProcessor,
		QueueAutoPauseListener,
		FixChapterService,
		FixChapterProcessor,
		TextProcessingProcessor,
		// Book Update Jobs
		BookUpdateJobService,
		BookUpdateProcessor,
		BookUpdateScheduler,
		// serviços especializados
		BookCreationService,
		BookUpdateService,
		BookBookRelationshipService,
		BookContentUpdateService,
		ChapterCommentsSyncProvider,
		BookQueryService,
		ChapterManagementService,
		ChapterTextSanitizerService,
		BookRelationshipService,
		BookUploadService,
		BookDeletionService,
		// Listeners
		FileDeletionEvents,
		BooksNotifier,
		ContentUploadedListener,
		// WebSocket Gateway
		BooksGateway,
		AdminTroubleshootingResolver,
		BookResolver,
		ChapterResolver,
		CoverResolver,
		PageResolver,
		ChapterSubscriber,
		BookDataLoaderService,
		AdminSystemManagementService,
	],
	exports: [
		I_BOOK_REPOSITORY,
		I_CHAPTER_REPOSITORY,
		I_COVER_REPOSITORY,
		I_PAGE_REPOSITORY,
		I_TAG_REPOSITORY,
		I_AUTHOR_REPOSITORY,
		I_SENSITIVE_CONTENT_REPOSITORY,
		I_BOOK_RELATIONSHIP_REPOSITORY,
		I_CHAPTER_READ_REPOSITORY,
		I_CHAPTER_COMMENT_REPOSITORY,
		I_UNIT_OF_WORK,
		ChapterCommentsService,
		ChapterService,
		AuthorsService,
		TagsService,
		SensitiveContentService,
		BookDataLoaderService,
	],
})
export class BooksModule {}
