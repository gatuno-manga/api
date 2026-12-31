import { CollectionsModule } from '@/collections/collections.module';
import { SyncModule } from '@/sync/sync.module';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from 'src/auth/auth.module';
import { TypeOrmChapterLookupAdapter } from 'src/books/infrastructure/database/adapters/typeorm-chapter-lookup.adapter';
import { Book } from 'src/books/infrastructure/database/entities/book.entity';
import { Chapter } from 'src/books/infrastructure/database/entities/chapter.entity';
import { Page } from 'src/books/infrastructure/database/entities/page.entity';
import { Tag } from 'src/books/infrastructure/database/entities/tags.entity';
import { FilesModule } from 'src/files/files.module';
import { AppConfigModule } from 'src/infrastructure/app-config/app-config.module';
import { EncryptionModule } from 'src/infrastructure/encryption/encryption.module';
import { UserResourcesMapper } from './application/mappers/user-resources.mapper';
import { I_CHAPTER_LOOKUP } from './application/ports/chapter-lookup.interface';
import { I_READING_PROGRESS_WRITER } from './application/ports/reading-progress-writer.interface';
import { I_SAVED_PAGES_REPOSITORY } from './application/ports/saved-pages-repository.interface';
import { I_USER_IMAGE_REPOSITORY } from './application/ports/user-image-repository.interface';
import { I_USER_PREFERENCES_REPOSITORY } from './application/ports/user-preferences-repository.interface';
import { I_USER_REPOSITORY } from './application/ports/user-repository.interface';
import { ReadingProgressSyncProvider } from './application/providers/reading-progress-sync.provider';
import { SavedPagesSyncProvider } from './application/providers/saved-pages-sync.provider';
import { AdminUsersService } from './application/use-cases/admin-users.service';
import { ReadingProgressService } from './application/use-cases/reading-progress.service';
import { UserAccessPolicyService } from './application/use-cases/user-access-policy.service';
import { UserPreferencesService } from './application/use-cases/user-preferences.service';
import { UsersService } from './application/use-cases/users.service';
import { AdminAccessPoliciesController } from './infrastructure/controllers/admin-access-policies.controller';
import { AdminGroupsController } from './infrastructure/controllers/admin-groups.controller';
import { AdminRolesController } from './infrastructure/controllers/admin-roles.controller';
import { AdminUsersController } from './infrastructure/controllers/admin-users.controller';
import { ReadingProgressController } from './infrastructure/controllers/reading-progress.controller';
import {
	SavedPage,
	SavedPagesController,
	SavedPagesService,
} from './infrastructure/controllers/saved-pages.index';
import { UserBookSavedPagesController } from './infrastructure/controllers/user-book-saved-pages.controller';
import { UserPreferencesController } from './infrastructure/controllers/user-preferences.controller';
import { UserPublicResourcesController } from './infrastructure/controllers/user-public-resources.controller';
import { UsersController } from './infrastructure/controllers/users.controller';
import { TypeOrmUserImageRepositoryAdapter } from './infrastructure/database/adapters/typeorm-user-image-repository.adapter';
import { TypeOrmUserPreferencesRepositoryAdapter } from './infrastructure/database/adapters/typeorm-user-preferences-repository.adapter';
import { TypeOrmUserRepositoryAdapter } from './infrastructure/database/adapters/typeorm-user-repository.adapter';
import { AccessPolicy } from './infrastructure/database/entities/access-policy.entity';
import { Permission } from './infrastructure/database/entities/permission.entity';
import { ReadingProgress } from './infrastructure/database/entities/reading-progress.entity';
import { Role } from './infrastructure/database/entities/role.entity';
import { UserGroup } from './infrastructure/database/entities/user-group.entity';
import { UserImage } from './infrastructure/database/entities/user-image.entity';
import { User } from './infrastructure/database/entities/user.entity';
import { WebPushSubscription } from './infrastructure/database/entities/web-push-subscription.entity';
import { ReadingProgressWriter } from './infrastructure/database/repositories/typeorm-reading-progress.writer';
import { TypeOrmSavedPagesRepository } from './infrastructure/database/repositories/typeorm-saved-pages.repository';
import { ReadingProgressGateway } from './infrastructure/gateways/reading-progress.gateway';
import { UserImageResolver } from './infrastructure/graphql/resolvers/user-image.resolver';
import { UserResolver } from './infrastructure/graphql/resolvers/user.resolver';
import { WebPushController } from './infrastructure/http/controllers/web-push.controller';
import { ReadingProgressNotifier } from './infrastructure/notifiers/reading-progress.notifier';
import { RbacSeederService } from './infrastructure/seeding/rbac-seeder.service';
import { WebPushService } from './infrastructure/web-push/web-push.service';
import { RbacModule } from './rbac.module';

@Module({
	imports: [
		forwardRef(() => AuthModule),
		AppConfigModule,
		EncryptionModule,
		forwardRef(() => FilesModule),
		forwardRef(() => CollectionsModule),
		forwardRef(() => SyncModule),
		RbacModule,
		TypeOrmModule.forFeature([
			User,
			WebPushSubscription,
			UserImage,
			Role,
			Permission,
			Book,
			ReadingProgress,
			SavedPage,
			Chapter,
			Page,
			Tag,
			UserGroup,
			AccessPolicy,
		]),
	],
	controllers: [
		UsersController,
		AdminUsersController,
		AdminRolesController,
		AdminGroupsController,
		AdminAccessPoliciesController,
		UserPublicResourcesController,
		UserBookSavedPagesController,
		ReadingProgressController,
		SavedPagesController,
		UserPreferencesController,
		WebPushController,
	],
	providers: [
		{ provide: I_USER_REPOSITORY, useClass: TypeOrmUserRepositoryAdapter },
		{
			provide: I_USER_IMAGE_REPOSITORY,
			useClass: TypeOrmUserImageRepositoryAdapter,
		},
		UsersService,
		AdminUsersService,
		UserAccessPolicyService,
		ReadingProgressService,
		RbacSeederService,
		ReadingProgressGateway,
		ReadingProgressNotifier,
		SavedPagesService,
		UserPreferencesService,
		{
			provide: I_USER_PREFERENCES_REPOSITORY,
			useClass: TypeOrmUserPreferencesRepositoryAdapter,
		},
		UserResourcesMapper,
		{
			provide: I_READING_PROGRESS_WRITER,
			useClass: ReadingProgressWriter,
		},
		{ provide: I_CHAPTER_LOOKUP, useClass: TypeOrmChapterLookupAdapter },
		UserResolver,
		UserImageResolver,
		ReadingProgressSyncProvider,
		SavedPagesSyncProvider,
		WebPushService,
		{
			provide: I_SAVED_PAGES_REPOSITORY,
			useClass: TypeOrmSavedPagesRepository,
		},
	],
	exports: [
		AdminUsersService,
		UserAccessPolicyService,
		I_USER_REPOSITORY,
		I_USER_IMAGE_REPOSITORY,
		ReadingProgressService,
		SavedPagesService,
		RbacModule,
		WebPushService,
	],
})
export class UsersModule {}
