import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { ToArray } from 'src/common/pagination/decorator/to-array.decorator';

export enum SensitiveContentFilter {
	ALL = 'all',
	EXCLUDE = 'exclude',
	ONLY = 'only',
}

export class DashboardFilterDto {
	@ApiPropertyOptional({
		enum: SensitiveContentFilter,
		default: SensitiveContentFilter.ALL,
		description: 'Filter statistics by sensitive content',
	})
	@IsOptional()
	@IsEnum(SensitiveContentFilter)
	sensitiveContent?: SensitiveContentFilter = SensitiveContentFilter.ALL;
}

export class DashboardTagsFilterDto {
	@ApiPropertyOptional({
		description:
			'Count only the books with at least one of these sensitive contents; `safe` stands for the books that have none',
		example: ['safe', 'gore'],
		type: [String],
	})
	@IsOptional()
	@ToArray()
	@IsString({ each: true })
	sensitiveContent?: string[];
}
