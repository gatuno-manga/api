import { CurrentUserDto } from '@/auth/application/dto/current-user.dto';
import { SyncRegistry } from '@/sync/application/services/sync.registry';
import { SyncFeature } from '@/sync/application/types/sync-feature.enum';
import { ISyncProvider } from '@/sync/application/types/sync-provider.interface';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { readingProgressCursor } from '@users/domain/reading-progress-cursor';
import {
	ReadingProgressResponseDto,
	ReadingProgressResultDto,
	SyncReadingProgressDto,
} from '@users/infrastructure/http/dto/reading-progress.dto';
import { ReadingProgressService } from '../use-cases/reading-progress.service';

@Injectable()
export class ReadingProgressSyncProvider
	implements ISyncProvider<ReadingProgressResponseDto>, OnModuleInit
{
	constructor(
		private readonly syncRegistry: SyncRegistry,
		private readonly readingProgressService: ReadingProgressService,
	) {}

	onModuleInit() {
		this.syncRegistry.register(this);
	}

	getFeatureName(): SyncFeature {
		return SyncFeature.READING_PROGRESS;
	}

	async pull(
		user: CurrentUserDto,
		lastSyncAt?: Date,
	): Promise<ReadingProgressResponseDto[]> {
		const syncDto: SyncReadingProgressDto = {
			progress: [],
			lastSyncAt: lastSyncAt,
		};
		const result = await this.readingProgressService.syncProgress(
			user.userId,
			syncDto,
		);
		return result.synced;
	}

	cursorOf(
		rows: ReadingProgressResponseDto[],
		lastSyncAt?: Date,
	): Date | null {
		return readingProgressCursor(rows, lastSyncAt);
	}

	async push(
		user: CurrentUserDto,
		data: unknown[],
	): Promise<ReadingProgressResultDto[]> {
		return this.readingProgressService.pushProgress(user.userId, data);
	}
}
