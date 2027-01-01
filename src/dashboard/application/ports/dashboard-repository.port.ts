import { DashboardFilterDto } from '@/dashboard/application/dto/dashboard-filter.dto';

export interface NameCount {
	name: string;
	count: number;
}

export interface DashboardStats {
	counts: {
		books: number;
		chapters: number;
		users: number;
		pages: number;
		tags: number;
		authors: number;
		sensitiveContent: number;
	};
	status: {
		books: Array<{ status: string; count: number }>;
		chapters: Array<{ status: string; count: number }>;
	};
	/** Books in each category; `safe` counts the ones in none. */
	sensitiveContent: NameCount[];
	tags: NameCount[];
}

export interface DashboardRepositoryPort {
	getOverviewStats(filter?: DashboardFilterDto): Promise<DashboardStats>;
	getTopTags(sensitiveContent?: string[]): Promise<NameCount[]>;
}
