import { Field, ID, InputType, Int } from '@nestjs/graphql';
import { MAX_PUSHED_PROGRESS_ROWS } from '@users/infrastructure/http/dto/reading-progress.dto';
import { Type } from 'class-transformer';
import {
	ArrayMaxSize,
	IsArray,
	IsBoolean,
	IsDate,
	IsInt,
	IsNotEmpty,
	IsOptional,
	IsString,
	IsUUID,
	ValidateNested,
} from 'class-validator';

@InputType('ReadingProgressInput')
export class ReadingProgressInput {
	@Field(() => ID)
	@IsUUID()
	bookId: string;

	@Field(() => ID)
	@IsUUID()
	chapterId: string;

	@Field()
	@IsInt()
	pageIndex: number;

	/** Ignored: the server stamps every row itself. */
	@Field({ nullable: true })
	@IsOptional()
	@IsDate()
	@Type(() => Date)
	updatedAt?: Date;

	@Field({ nullable: true })
	@IsOptional()
	@IsDate()
	@Type(() => Date)
	baseUpdatedAt?: Date;

	@Field(() => Int, { nullable: true })
	@IsOptional()
	@IsInt()
	totalPages?: number;

	@Field({ nullable: true })
	@IsOptional()
	@IsBoolean()
	completed?: boolean;
}

@InputType('SavedPageInput')
export class SavedPageInput {
	@Field(() => ID)
	@IsUUID()
	bookId: string;

	@Field(() => ID)
	@IsUUID()
	chapterId: string;

	@Field()
	@IsInt()
	pageIndex: number;
}

@InputType('CommentInput')
export class CommentInput {
	@Field(() => ID)
	@IsUUID()
	chapterId: string;

	@Field(() => ID, { nullable: true })
	@IsOptional()
	@IsUUID()
	parentId?: string;

	@Field()
	@IsString()
	@IsNotEmpty()
	content: string;

	@Field({ nullable: true })
	@IsOptional()
	@IsBoolean()
	isPublic?: boolean;
}

@InputType('SyncInput')
export class SyncInput {
	@Field({ nullable: true })
	@IsOptional()
	@IsDate()
	@Type(() => Date)
	lastSyncAt?: Date;

	@Field(() => [ReadingProgressInput], { nullable: 'itemsAndList' })
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(MAX_PUSHED_PROGRESS_ROWS)
	// Rows are validated one by one, so a bad row is rejected alone.
	readingProgress?: ReadingProgressInput[];

	@Field(() => [SavedPageInput], { nullable: 'itemsAndList' })
	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => SavedPageInput)
	savedPages?: SavedPageInput[];

	@Field(() => [CommentInput], { nullable: 'itemsAndList' })
	@IsOptional()
	@IsArray()
	@ValidateNested({ each: true })
	@Type(() => CommentInput)
	comments?: CommentInput[];
}
