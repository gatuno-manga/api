import { ChapterService } from '@books/application/services/chapter.service';
import { CacheTTL } from '@nestjs/cache-manager';
import {
	Body,
	Controller,
	Delete,
	Get,
	Param,
	Patch,
	Post,
	UseGuards,
	UseInterceptors,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';
import { CurrentUser } from 'src/auth/infrastructure/framework/current-user.decorator';
import { OptionalAuthGuard } from 'src/auth/infrastructure/framework/optional-auth.guard';
import { UserAwareCacheInterceptor } from 'src/common/interceptors/user-aware-cache.interceptor';
import { AuthenticatedApi } from 'src/common/swagger/auth-api.decorators';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import { Permissions } from 'src/users/domain/decorators/permissions.decorator';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import {
	ApiDocsGetChapter,
	ApiDocsGetChaptersBatch,
	ApiDocsGetChaptersWithLessPages,
	ApiDocsMarkChapterAsRead,
	ApiDocsMarkChapterAsUnread,
	ApiDocsMarkChaptersAsRead,
	ApiDocsMarkChaptersAsUnread,
	ApiDocsResetAllChapters,
	ApiDocsResetChapter,
} from './swagger/chapter.swagger';

@ApiTags('Chapters')
@Controller('chapters')
export class ChapterController {
	constructor(private readonly chapterService: ChapterService) {}

	@Get(':idChapter')
	@Permissions(PermissionsEnum.CHAPTERS_VIEW)
	@Throttle({ long: { limit: 200, ttl: 60000 } })
	@UseInterceptors(UserAwareCacheInterceptor)
	@CacheTTL(600)
	@ApiDocsGetChapter()
	@UseGuards(OptionalAuthGuard, PermissionsGuard)
	getChapter(
		@Param('idChapter') idChapter: string,
		@CurrentUser() user?: CurrentUserDto,
	) {
		return this.chapterService.getChapter(
			idChapter,
			user?.maxWeightSensitiveContent,
			user?.userId,
		);
	}

	@Patch(':idChapter/reset')
	@Permissions(PermissionsEnum.BOOKS_MAINTENANCE)
	@AuthenticatedApi()
	@ApiDocsResetChapter()
	resetChapter(@Param('idChapter') idChapter: string) {
		return this.chapterService.resetChapter(idChapter);
	}

	@Patch('/reset')
	@Permissions(PermissionsEnum.BOOKS_MAINTENANCE)
	@AuthenticatedApi()
	@ApiDocsResetAllChapters()
	resetAllChapters(@Body() body: string[]) {
		return this.chapterService.resetAllChapters(body);
	}

	// Declared before '/:idChapter/read/', which would otherwise take "batch" as an id.
	@Post('batch/read')
	@Permissions(PermissionsEnum.READING_PROGRESS_MANAGE)
	@Throttle({ medium: { limit: 20, ttl: 60000 } })
	@AuthenticatedApi()
	@ApiDocsMarkChaptersAsRead()
	markChaptersAsRead(
		@Body() chapterIds: string[],
		@CurrentUser() user: CurrentUserDto,
	) {
		return this.chapterService.markChaptersAsRead(
			chapterIds,
			user.userId,
			user.maxWeightSensitiveContent,
		);
	}

	@Post('/:idChapter/read/')
	@Permissions(PermissionsEnum.READING_PROGRESS_MANAGE)
	@Throttle({ medium: { limit: 50, ttl: 60000 } })
	@AuthenticatedApi()
	@ApiDocsMarkChapterAsRead()
	markChapterAsRead(
		@Param('idChapter') idChapter: string,
		@CurrentUser() user: CurrentUserDto,
	) {
		return this.chapterService.markChapterAsRead(
			idChapter,
			user.userId,
			user.maxWeightSensitiveContent,
		);
	}

	@Delete('/:idChapter/read/')
	@Permissions(PermissionsEnum.READING_PROGRESS_MANAGE)
	@Throttle({ medium: { limit: 50, ttl: 60000 } })
	@AuthenticatedApi()
	@ApiDocsMarkChapterAsUnread()
	markChapterAsUnread(
		@Param('idChapter') idChapter: string,
		@CurrentUser() user: CurrentUserDto,
	) {
		return this.chapterService.markChapterAsUnread(
			idChapter,
			user.userId,
			user.maxWeightSensitiveContent,
		);
	}

	@Post('batch/unread')
	@Permissions(PermissionsEnum.READING_PROGRESS_MANAGE)
	@Throttle({ medium: { limit: 20, ttl: 60000 } })
	@AuthenticatedApi()
	@ApiDocsMarkChaptersAsUnread()
	markChaptersAsUnread(
		@Body() chapterIds: string[],
		@CurrentUser() user: CurrentUserDto,
	) {
		return this.chapterService.markChaptersAsUnread(
			chapterIds,
			user.userId,
			user.maxWeightSensitiveContent,
		);
	}

	@Get('less-pages/:pages')
	@Permissions(PermissionsEnum.BOOKS_MAINTENANCE)
	@AuthenticatedApi()
	@ApiDocsGetChaptersWithLessPages()
	getChaptersWithLessPages(@Param('pages') pages: number) {
		return this.chapterService.listLessPages(pages);
	}

	@Post('batch/data')
	@Permissions(PermissionsEnum.CHAPTERS_VIEW)
	@Throttle({ long: { limit: 100, ttl: 60000 } })
	@ApiDocsGetChaptersBatch()
	@UseGuards(OptionalAuthGuard, PermissionsGuard)
	getChaptersBatch(
		@Body() chapterIds: string[],
		@CurrentUser() user?: CurrentUserDto,
	) {
		return this.chapterService.getChaptersBatch(
			chapterIds,
			user?.maxWeightSensitiveContent,
			user?.userId,
		);
	}
}
