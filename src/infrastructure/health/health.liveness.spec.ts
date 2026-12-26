import { CustomLogger } from '@/custom.logger';
import { REDIS_CLIENT } from '@/infrastructure/redis/redis.constants';
import { AppConfigService } from '@app-config/app-config.service';
import { EtagInterceptor } from '@common/interceptors/etag.interceptor';
import { LoggingInterceptor } from '@common/interceptors/logging.interceptor';
import { MetricsInterceptor } from '@common/interceptors/metrics.interceptor';
import { INestApplication } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { getToken } from '@willsoto/nestjs-prometheus';
import request from 'supertest';
import { HealthModule } from './health.module';

const METRICS = [
	'http_requests_total',
	'http_request_duration_seconds',
	'http_request_size_bytes',
	'http_response_size_bytes',
];

describe('GET /api/health/liveness', () => {
	const previousVersion = process.env.APP_VERSION;
	let app: INestApplication;

	beforeAll(async () => {
		process.env.APP_VERSION = '1.19.0';
		const metric = { inc: jest.fn(), observe: jest.fn() };
		const logger = {
			setContext: jest.fn(),
			debug: jest.fn(),
			warn: jest.fn(),
			logHttpRequest: jest.fn(),
		};
		const moduleFixture = await Test.createTestingModule({
			imports: [HealthModule],
			providers: [
				{ provide: CustomLogger, useValue: logger },
				...METRICS.map((name) => ({
					provide: getToken(name),
					useValue: metric,
				})),
				{ provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
				{ provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
				{ provide: APP_INTERCEPTOR, useClass: EtagInterceptor },
			],
		})
			.overrideProvider(REDIS_CLIENT)
			.useValue({ quit: jest.fn() })
			.overrideProvider(AppConfigService)
			.useValue({})
			.compile();

		app = moduleFixture.createNestApplication();
		app.setGlobalPrefix('api');
		await app.init();
	});

	afterAll(async () => {
		process.env.APP_VERSION = previousVersion ?? '';
		await app?.close();
	});

	it('should give the app the version at the top level, without credentials', async () => {
		// Act
		const response = await request(app.getHttpServer()).get(
			'/api/health/liveness',
		);

		// Assert
		expect(response.status).toBe(200);
		expect(response.body).toEqual({
			status: 'ok',
			info: { liveness: { status: 'up' } },
			error: {},
			details: { liveness: { status: 'up' } },
			version: '1.19.0',
		});
		expect(response.headers['cache-control']).toBe(
			'no-cache, no-store, must-revalidate',
		);
	});

	it('should publish the version in the OpenAPI document', () => {
		// Act
		const document = SwaggerModule.createDocument(
			app,
			new DocumentBuilder().build(),
		);

		// Assert
		expect(
			document.paths['/api/health/liveness'].get?.responses['200'],
		).toMatchObject({
			content: {
				'application/json': {
					schema: {
						required: ['status', 'version'],
						properties: { version: { type: 'string' } },
					},
				},
			},
		});
	});
});
