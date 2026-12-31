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
	const service = {
		registerWebsite: jest.fn(),
		update: jest.fn(),
		testScript: jest.fn(),
	};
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
			expect.objectContaining({ ...body, url: 'example.com' }),
		);
	});

	// Books and chapters look their website up by host: with a full URL, it
	// would be registered and never found.
	it('keeps only the host of the address, on update too', async () => {
		await request(app.getHttpServer())
			.patch(`/website/${WEBSITE_ID}`)
			.send({ url: 'https://www.example.com/manga' })
			.expect(200);

		expect(service.update).toHaveBeenCalledWith(
			WEBSITE_ID,
			expect.objectContaining({ url: 'example.com' }),
		);
	});

	it('rejects an address that has no host', async () => {
		await request(app.getHttpServer())
			.post('/website')
			.send({ ...website, url: 'not a host' })
			.expect(400);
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

	describe('POST /website/test-script', () => {
		const scriptTest = {
			targetUrl: 'https://example.com/chapter/1',
			script: 'async ({ targetUrl }) => [targetUrl]',
			context: 'PAGES',
		};

		it('passes the whole test on, with the website headers', async () => {
			const body = { ...scriptTest, headers: { 'X-Api': '1' } };

			await request(app.getHttpServer())
				.post('/website/test-script')
				.send(body)
				.expect(201);

			expect(service.testScript).toHaveBeenCalledWith(
				expect.objectContaining(body),
			);
		});

		// An unknown context would run a chapter script on the opened page and
		// report a result that no chapter would get.
		it.each([
			['an unknown context', { context: 'pages' }],
			['a header that is not a string', { headers: { 'X-Api': 1 } }],
			['a missing script', { script: undefined }],
		])('rejects %s', async (_, invalid) => {
			await request(app.getHttpServer())
				.post('/website/test-script')
				.send({ ...scriptTest, ...invalid })
				.expect(400);

			expect(service.testScript).not.toHaveBeenCalled();
		});
	});
});
