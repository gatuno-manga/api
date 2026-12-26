import { ChapterCommentModel } from '@books/infrastructure/graphql/models/comment.model';
import { Field, ID, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('ReadingProgressModel')
export class ReadingProgressModel {
	@Field(() => ID)
	bookId: string;

	@Field(() => ID)
	chapterId: string;

	@Field()
	pageIndex: number;

	@Field()
	updatedAt: Date;

	@Field(() => Int)
	totalPages: number;

	@Field()
	completed: boolean;

	@Field()
	deleted: boolean;
}

@ObjectType('ReadingProgressResult')
export class ReadingProgressResultModel {
	@Field(() => Int)
	index: number;

	@Field(() => ID, { nullable: true })
	chapterId?: string;

	@Field({ description: 'accepted, conflict or rejected' })
	status: string;

	@Field(() => ReadingProgressModel, { nullable: true })
	progress?: ReadingProgressModel;

	@Field({ nullable: true, description: 'chapter_not_found or invalid' })
	reason?: string;
}

@ObjectType('SyncResult')
export class SyncResultModel {
	@Field(() => [ReadingProgressModel])
	readingProgress: ReadingProgressModel[];

	@Field(() => [ReadingProgressResultModel])
	readingProgressResults: ReadingProgressResultModel[];

	@Field(() => Date, { nullable: true })
	readingProgressCursor: Date | null;

	@Field(() => [ID])
	savedPagesIds: string[];

	@Field(() => [ChapterCommentModel])
	comments: ChapterCommentModel[];

	@Field()
	syncedAt: Date;
}
