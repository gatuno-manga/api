import { ISyncResult } from '@/sync/application/types/sync-result.interface';
import { ProcessSyncUseCase } from '@/sync/application/use-cases/process-sync.use-case';
import { SyncInput } from '@/sync/infrastructure/graphql/models/sync.input';
import {
	ReadingProgressModel,
	SyncResultModel,
} from '@/sync/infrastructure/graphql/models/sync.model';
import { UseGuards } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { ReadingProgressResponseDto } from '@users/infrastructure/http/dto/reading-progress.dto';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';
import { GqlCurrentUser } from 'src/auth/infrastructure/framework/gql-current-user.decorator';
import { GqlJwtAuthGuard } from 'src/auth/infrastructure/framework/gql-jwt-auth.guard';

function toReadingProgressModel(
	progress: ReadingProgressResponseDto,
): ReadingProgressModel {
	return {
		bookId: progress.bookId,
		chapterId: progress.chapterId,
		pageIndex: progress.pageIndex,
		updatedAt: progress.updatedAt,
		totalPages: progress.totalPages,
		completed: progress.completed,
		deleted: progress.deleted,
	};
}

@Resolver()
@UseGuards(GqlJwtAuthGuard)
export class SyncResolver {
	constructor(private readonly processSyncUseCase: ProcessSyncUseCase) {}

	@Mutation(() => SyncResultModel, { name: 'sync' })
	async sync(
		@GqlCurrentUser() user: CurrentUserDto,
		@Args('input') input: SyncInput,
	): Promise<SyncResultModel> {
		// Mapeia o Input do GraphQL para o DTO que o UseCase já entende
		const syncResult: ISyncResult = await this.processSyncUseCase.execute(
			user,
			{
				lastSyncAt: input.lastSyncAt?.toISOString(),
				// A null item stays null, to be rejected alone as invalid.
				readingProgress: input.readingProgress?.map(
					(p) =>
						p && {
							bookId: p.bookId,
							chapterId: p.chapterId,
							pageIndex: p.pageIndex,
							totalPages: p.totalPages,
							completed: p.completed,
							baseUpdatedAt: p.baseUpdatedAt,
						},
				),
				savedPages: input.savedPages?.map((p) => ({
					bookId: p.bookId,
					chapterId: p.chapterId,
					pageId: p.pageIndex,
				})),
				comments: input.comments?.map((c) => ({
					chapterId: c.chapterId,
					parentId: c.parentId,
					content: c.content,
					isPublic: c.isPublic,
				})),
			},
		);

		// Formata o retorno para o modelo GraphQL
		const { synced, results, cursor } = syncResult.readingProgress;
		const syncedProgress = synced.map((p) => toReadingProgressModel(p));
		const progressResults = results.map((result) => ({
			...result,
			progress: result.progress
				? toReadingProgressModel(result.progress)
				: undefined,
		}));

		const savedPagesIds: string[] = syncResult.savedPages.map((p) => p.id);

		const syncedComments = syncResult.comments.map((c) => ({
			id: c.id,
			userId: c.userId,
			userName: c.userName,
			profileImageUrl: c.profileImageUrl,
			content: c.content,
			isPublic: c.isPublic,
			isDeleted: c.isDeleted,
			createdAt: c.createdAt,
			updatedAt: c.updatedAt,
			replies: [], // Simplificado para o retorno da mutation
		}));

		return {
			readingProgress: syncedProgress,
			readingProgressResults: progressResults,
			readingProgressCursor: cursor,
			savedPagesIds,
			comments: syncedComments,
			syncedAt: syncResult.syncedAt,
		};
	}
}
