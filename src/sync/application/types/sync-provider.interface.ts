import { CurrentUserDto } from '@/auth/application/dto/current-user.dto';
import { SyncFeature } from './sync-feature.enum';

export interface ISyncProvider<T = unknown> {
	getFeatureName(): SyncFeature;
	pull(user: CurrentUserDto, lastSyncAt?: Date): Promise<T[]>;
	/** May answer one result per pushed row. */
	push(user: CurrentUserDto, data: unknown[]): Promise<unknown>;
	/** Present on features whose pull hands out a cursor. */
	cursorOf?(rows: T[], lastSyncAt?: Date): Date | null;
}
