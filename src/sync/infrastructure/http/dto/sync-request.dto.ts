import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CreateSavedPageDto } from '@users/infrastructure/http/dto/create-saved-page.dto';
import {
	MAX_PUSHED_PROGRESS_ROWS,
	SaveReadingProgressDto,
} from '@users/infrastructure/http/dto/reading-progress.dto';
import { Type } from 'class-transformer';
import {
	ArrayMaxSize,
	IsArray,
	IsBoolean,
	IsDateString,
	IsNotEmpty,
	IsOptional,
	IsString,
	ValidateNested,
} from 'class-validator';

export class SyncCommentDto {
	@ApiProperty({ description: 'ID do comentário', required: false })
	@IsString()
	@IsOptional()
	id?: string;

	@ApiProperty({ description: 'ID do capítulo' })
	@IsString()
	@IsNotEmpty()
	chapterId: string;

	@ApiPropertyOptional({
		description: 'ID do comentário pai (se for resposta)',
	})
	@IsOptional()
	@IsString()
	parentId?: string;

	@ApiProperty({ description: 'Conteúdo do comentário' })
	@IsString()
	@IsNotEmpty()
	content: string;

	@ApiPropertyOptional({
		description: 'Se o comentário é público',
		default: true,
	})
	@IsOptional()
	@IsBoolean()
	isPublic?: boolean;

	@ApiPropertyOptional()
	@IsOptional()
	@IsDateString()
	deletedAt?: string;
}

export class SyncRequestDto {
	@ApiPropertyOptional({
		description: 'Timestamp da última sincronização bem-sucedida',
		example: '2026-04-24T10:00:00Z',
	})
	@IsOptional()
	@IsDateString()
	lastSyncAt?: string;

	@ApiPropertyOptional({ type: [SaveReadingProgressDto] })
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(MAX_PUSHED_PROGRESS_ROWS)
	readingProgress?: unknown[];

	@ApiPropertyOptional({ type: [CreateSavedPageDto] })
	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => CreateSavedPageDto)
	savedPages?: CreateSavedPageDto[];

	@ApiPropertyOptional({ type: [SyncCommentDto] })
	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => SyncCommentDto)
	comments?: SyncCommentDto[];
}
