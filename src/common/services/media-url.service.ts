import { AppConfigService } from '@app-config/app-config.service';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { locateStoredFile } from '@common/utils/stored-file.util';
import { Injectable } from '@nestjs/common';

@Injectable()
export class MediaUrlService {
	constructor(private readonly appConfig: AppConfigService) {}

	/**
	 * Resolves a media path to an absolute URL using Real Multi-Buckets.
	 *
	 * @param path The relative path or key (e.g., '0a/uuid.webp' or 'processing/0a/uuid.jpg')
	 * @param bucket The target S3 bucket name (e.g., BOOKS, USERS)
	 * @returns The absolute URL pointing to the correct bucket (temporary or final)
	 */
	resolveUrl(path: string | null, bucket: StorageBucket): string {
		const file = locateStoredFile(path, bucket);
		if (!file) return path || '';

		return `${this.appConfig.rustfsPublicUrl}/${file.bucket}/${file.key}`;
	}
}
