import { JwtAuthGuard } from '@auth/infrastructure/framework/jwt-auth.guard';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PermissionsGuard } from '@users/application/services/permissions.guard';
import { WebsiteService } from '@websites/application/services/website.service';
import { configureValidationPipe } from 'src/infrastructure/http/config/validation-pipe.config';
import request from 'supertest';
import { WebsiteController } from './website.controller';

const WEBSITE_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('WebsiteController (HTTP)', () => {
	let app: INestApplication;
	const service = { registerWebsite: jest.fn(), update: jest.fn() };
	const website = { url: 'https://example.com', selector: 'img' };

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			controllers: [WebsiteController],
			providers: [{ provide: WebsiteService, useValue: service }],
		})
			.overrideGuard(JwtAuthGuard)
			.useValue({ canActivate: () => true })
			.overrideGuard(PermissionsGuard)
			.useValue({ canActivate: () => true })
			.compile();

		app = moduleRef.createNestApplication();
		configureValidationPipe(app);
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		jest.resetAllMocks();
	});

	it('accepts the chapter script and string headers', async () => {
		const body = {
			...website,
			chapterExtractScript: 'async ({ targetUrl }) => [targetUrl]',
			headers: { Referer: 'https://example.com/', 'X-Api': '1' },
		};

		await request(app.getHttpServer())
			.post('/website')
			.send(body)
			.expect(201);

		expect(service.registerWebsite).toHaveBeenCalledWith(
			expect.objectContaining(body),
		);
	});

	// The scraper decodes headers as map[string]string: one bad value would
	// make the whole website configuration unreadable.
	it.each([
		['a number', { 'X-Api': 1 }],
		['null', { 'X-Api': null }],
		['an object', { 'X-Api': { nested: 'value' } }],
		['a list of headers', ['X-Api: 1']],
		['a string', 'X-Api: 1'],
	])('rejects %s in headers on register and update', async (_, headers) => {
		await request(app.getHttpServer())
			.post('/website')
			.send({ ...website, headers })
			.expect(400);
		await request(app.getHttpServer())
			.patch(`/website/${WEBSITE_ID}`)
			.send({ headers })
			.expect(400);

		expect(service.registerWebsite).not.toHaveBeenCalled();
		expect(service.update).not.toHaveBeenCalled();
	});

	it('lets an update clear both fields with null', async () => {
		const body = { chapterExtractScript: null, headers: null };

		await request(app.getHttpServer())
			.patch(`/website/${WEBSITE_ID}`)
			.send(body)
			.expect(200);

		expect(service.update).toHaveBeenCalledWith(
			WEBSITE_ID,
			expect.objectContaining(body),
		);
	});
});
