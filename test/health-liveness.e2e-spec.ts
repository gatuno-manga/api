import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createE2EApp } from './helpers/e2e-app.helper';

describe('Liveness (e2e)', () => {
	const previousVersion = process.env.APP_VERSION;
	let app: INestApplication;

	beforeAll(async () => {
		process.env.APP_VERSION = '1.19.0';
		app = await createE2EApp();
	});

	afterAll(async () => {
		process.env.APP_VERSION = previousVersion ?? '';
		await app?.close();
	});

	it('should give an anonymous client the version at the top level', async () => {
		// Act
		const response = await request(app.getHttpServer()).get(
			'/api/health/liveness',
		);

		// Assert
		expect(response.status).toBe(200);
		expect(response.body.version).toBe('1.19.0');
		expect(response.body.status).toBe('ok');
	});
});
