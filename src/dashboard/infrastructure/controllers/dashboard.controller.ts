import {
	DashboardFilterDto,
	DashboardTagsFilterDto,
} from '@/dashboard/application/dto/dashboard-filter.dto';
import { GetDashboardOverviewUseCase } from '@/dashboard/application/use-cases/get-dashboard-overview.use-case';
import { GetDashboardTagsUseCase } from '@/dashboard/application/use-cases/get-dashboard-tags.use-case';
import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PermissionsEnum } from '@users/domain/enums/permissions.enum';
import { Permissions } from 'src/users/domain/decorators/permissions.decorator';
import {
	ApiDocsGetOverview,
	ApiDocsGetTopTags,
} from './swagger/dashboard.swagger';

import { AdminApi } from 'src/common/swagger/auth-api.decorators';

@ApiTags('Dashboard')
@Controller('dashboard')
@AdminApi()
export class DashboardController {
	constructor(
		private readonly getDashboardOverviewUseCase: GetDashboardOverviewUseCase,
		private readonly getDashboardTagsUseCase: GetDashboardTagsUseCase,
	) {}

	@Get('overview')
	@Permissions(PermissionsEnum.INTERNAL_PANEL_ACCESS)
	@ApiDocsGetOverview()
	async getOverview(@Query() filter: DashboardFilterDto) {
		return this.getDashboardOverviewUseCase.execute(filter);
	}

	@Get('tags')
	@Permissions(PermissionsEnum.INTERNAL_PANEL_ACCESS)
	@ApiDocsGetTopTags()
	getTopTags(@Query() filter: DashboardTagsFilterDto) {
		return this.getDashboardTagsUseCase.execute(filter);
	}
}
