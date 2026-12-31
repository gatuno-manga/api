import { ProcessSyncUseCase } from './process-sync.use-case';

describe('ProcessSyncUseCase', () => {
	const synced = { synced: [], results: [], cursor: null };
	const services = {
		syncProgress: jest.fn().mockResolvedValue(synced),
		getSavedPages: jest.fn().mockResolvedValue([]),
	};
	const useCase = new ProcessSyncUseCase({ get: () => services } as never);

	// Its cursor moves past the deletes, so they have to come in the answer.
	it('pulls the progress, deletes included, when none is sent', async () => {
		const lastSyncAt = '2026-01-01T10:00:00.500Z';

		const result = await useCase.execute({ userId: 'user-1' } as never, {
			lastSyncAt,
		});

		expect(services.syncProgress).toHaveBeenCalledWith('user-1', {
			progress: [],
			lastSyncAt: new Date(lastSyncAt),
		});
		expect(result.readingProgress).toBe(synced);
	});
});
