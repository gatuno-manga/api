import { GetMqttTopicsUseCase } from '@/interactions/application/use-cases/get-mqtt-topics.use-case';
import { AppConfigService } from '@app-config/app-config.service';
import { UserInteractionsController } from './user-interactions.controller';

function answer(advertisedBroker?: { port: number; tls: boolean }) {
	const useCase = { execute: jest.fn().mockResolvedValue(['topic']) };
	const controller = new UserInteractionsController(
		{} as never,
		useCase as unknown as GetMqttTopicsUseCase,
		{} as never,
		{ advertisedBroker } as AppConfigService,
	);
	return controller.getMqttTopics({ userId: 'user' } as never);
}

describe('UserInteractionsController.getMqttTopics', () => {
	it('tells the client the broker next to the topics', async () => {
		await expect(answer({ port: 8884, tls: true })).resolves.toEqual({
			topics: ['topic'],
			broker: { port: 8884, tls: true },
		});
	});

	it('leaves the broker key out, so the app turns live sync off', async () => {
		await expect(answer()).resolves.not.toHaveProperty('broker');
	});
});
