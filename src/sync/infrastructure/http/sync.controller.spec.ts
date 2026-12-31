import { SyncRegistry } from '@/sync/application/services/sync.registry';
import { SyncFeature } from '@/sync/application/types/sync-feature.enum';
import { readingProgressCursor } from '@users/domain/reading-progress-cursor';
import { SyncController } from './sync.controller';

describe('SyncController', () => {
	const user = { userId: 'user-1' } as never;
	const stamp = new Date('2026-01-01T10:00:00.500Z');
	const results = [{ index: 0, status: 'accepted' }];

	const provider = {
		getFeatureName: () => SyncFeature.READING_PROGRESS,
		pull: jest.fn().mockResolvedValue([{ updatedAt: stamp }]),
		push: jest.fn().mockResolvedValue(results),
		cursorOf: readingProgressCursor,
	};
	const registry = new SyncRegistry();
	registry.register(provider);
	const controller = new SyncController({} as never, registry);

	it('adds the pull cursor next to syncedAt and data', async () => {
		const response = await controller.pull(user, {});

		expect(response).toEqual({
			syncedAt: expect.any(Date),
			data: { readingProgress: [{ updatedAt: stamp }] },
			cursors: { readingProgress: stamp },
		});
	});

	it('adds the row results next to success and syncedAt', async () => {
		const response = await controller.push(user, { readingProgress: [{}] });

		expect(response).toEqual({
			success: true,
			syncedAt: expect.any(Date),
			results: { readingProgress: results },
		});
	});
});
