import {
	ApplyChapterUpgradeDto,
	RequestChapterUpgradeDto,
} from '@books/application/dto/chapter-upgrade.dto';
import { RankedSource } from '@books/application/services/chapter-source.service';
import {
	ChapterUpgradeDetails,
	ChapterUpgradeService,
} from '@books/application/services/chapter-upgrade.service';
import { ChapterUpgrade } from '@books/domain/entities/chapter-upgrade';
import {
	Body,
	Controller,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	ParseUUIDPipe,
	Post,
	UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/auth/infrastructure/framework/jwt-auth.guard';
import { SWAGGER_AUTH_SCHEME } from 'src/common/swagger/swagger-auth.constants';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import { Permissions } from 'src/users/domain/decorators/permissions.decorator';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import {
	ApiDocsApplyUpgrade,
	ApiDocsListSources,
	ApiDocsListUpgrades,
	ApiDocsRefuseUpgrade,
	ApiDocsRequestUpgrade,
	ApiDocsRevertUpgrade,
} from './swagger/admin-chapter-upgrades.swagger';

@ApiTags('Books Admin')
@Controller('chapters/:idChapter')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@ApiBearerAuth(SWAGGER_AUTH_SCHEME)
export class AdminChapterUpgradesController {
	constructor(
		private readonly chapterUpgradeService: ChapterUpgradeService,
	) {}

	@Get('sources')
	@Permissions(PermissionsEnum.CHAPTERS_VIEW_INTERNAL)
	@ApiDocsListSources()
	listSources(
		@Param('idChapter', ParseUUIDPipe) idChapter: string,
	): Promise<RankedSource[]> {
		return this.chapterUpgradeService.listSources(idChapter);
	}

	@Get('upgrades')
	@Permissions(PermissionsEnum.CHAPTERS_VIEW_INTERNAL)
	@ApiDocsListUpgrades()
	listUpgrades(
		@Param('idChapter', ParseUUIDPipe) idChapter: string,
	): Promise<ChapterUpgradeDetails[]> {
		return this.chapterUpgradeService.list(idChapter);
	}

	@Post('upgrades')
	@Permissions(PermissionsEnum.CHAPTERS_MANAGE)
	@ApiDocsRequestUpgrade()
	requestUpgrade(
		@Param('idChapter', ParseUUIDPipe) idChapter: string,
		@Body() { sourceId }: RequestChapterUpgradeDto,
	): Promise<ChapterUpgrade> {
		return this.chapterUpgradeService.request(idChapter, sourceId);
	}

	@Post('upgrades/:idUpgrade/apply')
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.CHAPTERS_MANAGE)
	@ApiDocsApplyUpgrade()
	applyUpgrade(
		@Param('idChapter', ParseUUIDPipe) idChapter: string,
		@Param('idUpgrade', ParseUUIDPipe) idUpgrade: string,
		@Body() { decision }: ApplyChapterUpgradeDto,
	): Promise<void> {
		return this.chapterUpgradeService.apply(idChapter, idUpgrade, decision);
	}

	@Post('upgrades/:idUpgrade/refuse')
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.CHAPTERS_MANAGE)
	@ApiDocsRefuseUpgrade()
	refuseUpgrade(
		@Param('idChapter', ParseUUIDPipe) idChapter: string,
		@Param('idUpgrade', ParseUUIDPipe) idUpgrade: string,
	): Promise<void> {
		return this.chapterUpgradeService.refuse(idChapter, idUpgrade);
	}

	@Post('upgrades/:idUpgrade/revert')
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.CHAPTERS_MANAGE)
	@ApiDocsRevertUpgrade()
	revertUpgrade(
		@Param('idChapter', ParseUUIDPipe) idChapter: string,
		@Param('idUpgrade', ParseUUIDPipe) idUpgrade: string,
	): Promise<void> {
		return this.chapterUpgradeService.revert(idChapter, idUpgrade);
	}
}
