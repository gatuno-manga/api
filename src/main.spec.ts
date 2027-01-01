import { NestFactory } from '@nestjs/core';
import { AppConfigService } from './infrastructure/app-config/app-config.service';

jest.mock('./app.module', () => ({ AppModule: class {} }));
jest.mock('./infrastructure/http/config/body-parser.config');
jest.mock('./infrastructure/http/config/cors.config');
jest.mock('./infrastructure/http/config/kafka.config');
jest.mock('./infrastructure/http/config/static-assets.config');
jest.mock('./infrastructure/http/config/swagger.config');
jest.mock('./infrastructure/http/config/validation-pipe.config');

describe('bootstrap', () => {
	afterEach(() => jest.restoreAllMocks());

	it('serves HTTP before the Kafka consumers start, because EMQX authenticates their MQTT publishes over HTTP', async () => {
		const startupSteps: string[] = [];
		const consumersStarted = new Promise<void>((resolve, reject) => {
			jest.spyOn(process, 'exit').mockReturnValue(undefined as never);
			jest.spyOn(console, 'error').mockImplementation((_message, error) =>
				reject(error),
			);
			const app = {
				useLogger: jest.fn(),
				get: jest.fn((token: unknown) =>
					token === AppConfigService ? { port: 3000 } : {},
				),
				enableShutdownHooks: jest.fn(),
				use: jest.fn(),
				setGlobalPrefix: jest.fn(),
				getHttpAdapter: () => ({
					getInstance: () => ({ set: jest.fn() }),
				}),
				listen: jest.fn(async () => {
					await new Promise(setImmediate);
					startupSteps.push('http listening');
				}),
				startAllMicroservices: jest.fn(async () => {
					startupSteps.push('consumers started');
					resolve();
				}),
			};
			jest.spyOn(NestFactory, 'create').mockResolvedValue(app as never);
		});

		await import('./main');
		await consumersStarted;

		expect(startupSteps).toEqual(['http listening', 'consumers started']);
	});
});
