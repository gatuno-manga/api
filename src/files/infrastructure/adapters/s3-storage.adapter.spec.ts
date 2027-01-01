import { AppConfigService } from '@/infrastructure/app-config/app-config.service';
import { S3Client } from '@aws-sdk/client-s3';
import { Logger } from '@nestjs/common';
import { S3StorageAdapter } from './s3-storage.adapter';

describe('S3StorageAdapter', () => {
	// The cleanup removes the row of a file that was deleted, so a failure that
	// stays silent leaves a file that nothing refers to.
	it('tells the caller that a file was not deleted', async () => {
		jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
		jest.spyOn(S3Client.prototype, 'send').mockImplementation(async () => {
			throw new Error('AccessDenied');
		});
		const adapter = new S3StorageAdapter({
			rustfs: { endpoint: 'http://storage.test', bucket: 'books' },
		} as unknown as AppConfigService);

		await expect(adapter.delete('ab/1.webp', 'books')).rejects.toThrow(
			'AccessDenied',
		);
	});
});
