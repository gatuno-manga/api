import { DownloadChapterQueryDto } from '@books/application/dto/download-chapter-query.dto';
import { DownloadService } from '@books/application/services/download.service';
import {
	Controller,
	Get,
	Logger,
	Param,
	Query,
	Res,
	StreamableFile,
	UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';
import { CurrentUser } from 'src/auth/infrastructure/framework/current-user.decorator';
import { JwtAuthGuard } from 'src/auth/infrastructure/framework/jwt-auth.guard';
import { SWAGGER_AUTH_SCHEME } from 'src/common/swagger/swagger-auth.constants';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import { Permissions } from 'src/users/domain/decorators/permissions.decorator';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import { ApiDocsDownloadChapter } from './swagger/chapter-download.swagger';

@ApiTags('Downloads')
@Controller('chapters')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth(SWAGGER_AUTH_SCHEME)
export class ChapterDownloadController {
	private readonly logger = new Logger(ChapterDownloadController.name);

	constructor(private readonly downloadService: DownloadService) {}

	@Get(':idChapter/download')
	@Permissions(PermissionsEnum.BOOKS_DOWNLOAD)
	@Throttle({ default: { limit: 5, ttl: 60000 } })
	@ApiDocsDownloadChapter()
	async downloadChapter(
		@Param('idChapter') idChapter: string,
		@Query() query: DownloadChapterQueryDto,
		@Res({ passthrough: true }) res: Response,
		@CurrentUser() user: CurrentUserDto,
	): Promise<StreamableFile> {
		this.logger.log(`Download request for chapter ${idChapter}`);

		const { file, fileName, contentType } =
			await this.downloadService.downloadChapter(
				idChapter,
				query,
				user.maxWeightSensitiveContent,
				user.userId,
			);

		// Definir header Content-Disposition para download com nome correto
		res.set({
			'Content-Type': contentType,
			'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
		});

		this.logger.log(`Sending file: ${fileName} (${contentType})`);
		return file;
	}
}
