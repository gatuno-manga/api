import { ProcessSyncUseCase } from './process-sync.use-case';

describe('ProcessSyncUseCase', () => {
	const stamp = new Date('2026-01-01T10:00:00.500Z');
	const services = {
		getAllProgress: jest.fn().mockResolvedValue([{ updatedAt: stamp }]),
		getSavedPages: jest.fn().mockResolvedValue([]),
	};
	const useCase = new ProcessSyncUseCase({ get: () => services } as never);

	it('adds results and cursor when no reading progress is sent', async () => {
		const result = await useCase.execute({ userId: 'user-1' } as never, {});

		expect(result.readingProgress).toMatchObject({
			results: [],
			cursor: stamp,
			lastSyncAt: result.syncedAt,
		});
	});
});
