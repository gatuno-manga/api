import { ProcessingChaptersOptionsDto } from '@books/application/dto/processing-chapters-options.dto';
import { BooksService } from '@books/application/services/books.service';
import { CacheInterceptor, CacheTTL } from '@nestjs/cache-manager';
import {
	Controller,
	DefaultValuePipe,
	Get,
	ParseIntPipe,
	Query,
	UseGuards,
	UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/auth/infrastructure/framework/jwt-auth.guard';
import { SWAGGER_AUTH_SCHEME } from 'src/common/swagger/swagger-auth.constants';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import { Permissions } from 'src/users/domain/decorators/permissions.decorator';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import {
	ApiDocsDashboard,
	ApiDocsGetBooksWithCoverIssues,
	ApiDocsGetProcessingChapters,
	ApiDocsGetQueueStats,
	ApiDocsGetStuckEntities,
	ApiDocsProcessBookDashboard,
} from './swagger/admin-books-dashboard.swagger';

@ApiTags('Books Admin Dashboard')
@Controller('books')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth(SWAGGER_AUTH_SCHEME)
export class AdminBooksDashboardController {
	constructor(private readonly booksService: BooksService) {}

	@Get('dashboard/overview')
	@Permissions(PermissionsEnum.BOOKS_DASHBOARD_VIEW)
	@UseInterceptors(CacheInterceptor)
	@CacheTTL(60 * 60)
	@ApiDocsDashboard() // 1h
	dashboard() {
		return this.booksService.getDashboardOverview();
	}

	@Get('dashboard/process-book')
	@Permissions(PermissionsEnum.BOOKS_DASHBOARD_VIEW)
	@ApiDocsProcessBookDashboard()
	processBookDashboard() {
		return this.booksService.getProcessBook();
	}

	@Get('dashboard/processing-chapters')
	@Permissions(PermissionsEnum.BOOKS_DASHBOARD_VIEW)
	@ApiDocsGetProcessingChapters()
	getProcessingChapters(@Query() options: ProcessingChaptersOptionsDto) {
		return this.booksService.getProcessingChapters(options);
	}

	@Get('dashboard/queue-stats')
	@Permissions(PermissionsEnum.BOOKS_DASHBOARD_VIEW)
	@ApiDocsGetQueueStats()
	async getQueueStats() {
		return this.booksService.getQueueStats();
	}

	@Get('dashboard/stuck-entities')
	@Permissions(PermissionsEnum.BOOKS_DASHBOARD_VIEW)
	@ApiDocsGetStuckEntities()
	async getStuckEntities(
		@Query('hours', new DefaultValuePipe(24), ParseIntPipe) hours: number,
	) {
		return this.booksService.getStuckEntities(hours);
	}

	@Get('dashboard/cover-issues')
	@Permissions(PermissionsEnum.BOOKS_DASHBOARD_VIEW)
	@ApiDocsGetBooksWithCoverIssues()
	async getBooksWithCoverIssues(
		@Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
		@Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
	) {
		return this.booksService.getBooksWithCoverIssues(page, limit);
	}
}
