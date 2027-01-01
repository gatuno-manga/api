import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Max } from 'class-validator';
import { PageOptionsDto } from 'src/common/pagination/page-options.dto';

export class ProcessingChaptersOptionsDto extends PageOptionsDto {
	@Max(100)
	override readonly limit: number = 10;

	@ApiPropertyOptional({
		description: 'Host of the site that the chapters come from',
		example: 'example.com',
	})
	@IsOptional()
	@IsString()
	site?: string;
}
