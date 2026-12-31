import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
	ArrayMaxSize,
	ArrayMinSize,
	IsArray,
	IsBoolean,
	IsDate,
	IsInt,
	IsOptional,
	IsUUID,
	Max,
	Min,
	ValidateNested,
} from 'class-validator';

/** Largest value of a MySQL INT: above it the INSERT fails, and the whole push with it. */
const MAX_PAGE_NUMBER = 2_147_483_647;

export class SaveReadingProgressDto {
	@IsUUID('all')
	chapterId: string;

	@IsUUID('all')
	bookId: string;

	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(MAX_PAGE_NUMBER)
	pageIndex: number;

	@Type(() => Number)
	@IsInt()
	@Min(0)
	@Max(MAX_PAGE_NUMBER)
	@IsOptional()
	totalPages?: number;

	@IsBoolean()
	@IsOptional()
	completed?: boolean;

	/** The `updatedAt` the client last received for this chapter. */
	@IsOptional()
	@IsDate()
	@Type(() => Date)
	baseUpdatedAt?: Date;
}

export class ReadingProgressResponseDto {
	id: string;
	chapterId: string;
	bookId: string;
	pageIndex: number;
	totalPages: number;
	completed: boolean;
	updatedAt: Date;
	deleted: boolean;
}

export const MAX_PUSHED_PROGRESS_ROWS = 500;

export class ReadingProgressResultDto {
	index: number;
	chapterId?: string;
	status: 'accepted' | 'conflict' | 'rejected';
	progress?: ReadingProgressResponseDto;
	reason?: 'chapter_not_found' | 'invalid';
}

export class SyncReadingProgressDto {
	/** Rows are validated one by one, see parseReadingProgressRow. */
	@ApiProperty({ type: () => [SaveReadingProgressDto] })
	@IsArray()
	@ArrayMinSize(1)
	@ArrayMaxSize(MAX_PUSHED_PROGRESS_ROWS)
	progress: unknown[];

	@IsOptional()
	@IsDate()
	@Type(() => Date)
	lastSyncAt?: Date;
}

export class SyncResponseDto {
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => ReadingProgressResponseDto)
	synced: ReadingProgressResponseDto[];

	@IsArray()
	conflicts: Array<{
		local: SaveReadingProgressDto;
		remote: ReadingProgressResponseDto;
	}>;

	@IsDate()
	@Type(() => Date)
	lastSyncAt: Date;

	results: ReadingProgressResultDto[];

	cursor: Date | null;
}

export class BulkReadingProgressDto {
	bookId: string;
	progress: ReadingProgressResponseDto[];
}
