import { DashboardTagsFilterDto } from '@/dashboard/application/dto/dashboard-filter.dto';
import {
	DashboardRepositoryPort,
	NameCount,
} from '@/dashboard/application/ports/dashboard-repository.port';
import { Inject, Injectable } from '@nestjs/common';

@Injectable()
export class GetDashboardTagsUseCase {
	constructor(
		@Inject('DashboardRepositoryPort')
		private readonly dashboardRepository: DashboardRepositoryPort,
	) {}

	execute(filter: DashboardTagsFilterDto): Promise<NameCount[]> {
		return this.dashboardRepository.getTopTags(filter.sensitiveContent);
	}
}
