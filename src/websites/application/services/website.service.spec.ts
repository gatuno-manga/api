import {
	BadGatewayException,
	GatewayTimeoutException,
	NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { RegisterWebSiteDto } from '@websites/application/dto/register-website.dto';
import { UpdateWebsiteDto } from '@websites/application/dto/update-website.dto';
import { I_WEBSITE_CACHE } from '@websites/application/ports/website-cache.interface';
import { I_WEBSITE_REPOSITORY } from '@websites/application/ports/website-repository.interface';
import { Website } from '@websites/domain/entities/website';
import { NEVER, of, throwError } from 'rxjs';
import { WebsiteService } from './website.service';

describe('WebsiteService', () => {
	let service: WebsiteService;
	let websiteRepositoryMock: any;
	let websiteCacheMock: any;
	let scriptTestClientMock: any;

	beforeEach(async () => {
		websiteRepositoryMock = {
			save: jest.fn(),
			findAll: jest.fn(),
			findById: jest.fn(),
			findByUrl: jest.fn(),
			delete: jest.fn(),
		};

		websiteCacheMock = {
			set: jest.fn(),
			delete: jest.fn(),
		};

		scriptTestClientMock = {
			send: jest.fn(),
			subscribeToResponseOf: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				WebsiteService,
				{
					provide: I_WEBSITE_REPOSITORY,
					useValue: websiteRepositoryMock,
				},
				{
					provide: I_WEBSITE_CACHE,
					useValue: websiteCacheMock,
				},
				{
					provide: 'SCRIPT_TEST_CLIENT',
					useValue: scriptTestClientMock,
				},
			],
		}).compile();

		service = module.get<WebsiteService>(WebsiteService);
	});

	it('should be defined', () => {
		expect(service).toBeDefined();
	});

	describe('registerWebsite', () => {
		it('should save the website and cache it', async () => {
			const dto = new RegisterWebSiteDto();
			dto.url = 'https://test.com';
			dto.selector = 'body';
			dto.preScript = 'console.log("test")';

			const savedWebsite = new Website();
			savedWebsite.id = '123';
			websiteRepositoryMock.save.mockResolvedValue(savedWebsite);

			const result = await service.registerWebsite(dto);

			expect(websiteRepositoryMock.save).toHaveBeenCalled();
			expect(websiteCacheMock.set).toHaveBeenCalledWith(savedWebsite);
			expect(result).toEqual(savedWebsite);
		});
	});

	describe('update', () => {
		it('should update the website and update the cache', async () => {
			const dto = new UpdateWebsiteDto();
			dto.url = 'https://updated.com';

			const existingWebsite = new Website();
			existingWebsite.id = '123';
			websiteRepositoryMock.findById.mockResolvedValue(existingWebsite);

			const updatedWebsite = new Website();
			updatedWebsite.id = '123';
			updatedWebsite.url = 'https://updated.com';
			websiteRepositoryMock.save.mockResolvedValue(updatedWebsite);

			const result = await service.update('123', dto);

			expect(websiteRepositoryMock.findById).toHaveBeenCalledWith('123');
			expect(websiteRepositoryMock.save).toHaveBeenCalled();
			expect(websiteCacheMock.set).toHaveBeenCalledWith(updatedWebsite);
			expect(result).toEqual(updatedWebsite);
		});

		it('should throw NotFoundException if website does not exist', async () => {
			websiteRepositoryMock.findById.mockResolvedValue(null);
			const dto = new UpdateWebsiteDto();

			await expect(service.update('123', dto)).rejects.toThrow(
				NotFoundException,
			);
			expect(websiteCacheMock.set).not.toHaveBeenCalled();
		});
	});

	describe('remove', () => {
		it('should delete from repository and remove from cache', async () => {
			await service.remove('123');

			expect(websiteRepositoryMock.delete).toHaveBeenCalledWith('123');
			expect(websiteCacheMock.delete).toHaveBeenCalledWith('123');
		});
	});

	describe('getByUrl', () => {
		const registered = (url: string) =>
			websiteRepositoryMock.findByUrl.mockImplementation(
				async (host: string) => (host === url ? { url } : null),
			);

		it.each([
			['example.com', 'example.com'],
			['www.example.com', 'example.com'],
			['www.example.com', 'www.example.com'],
		])('finds, for %s, the website registered as %s', async (host, url) => {
			registered(url);

			await expect(service.getByUrl(host)).resolves.toEqual({ url });
		});
	});

	describe('testScript', () => {
		const scriptTest = { targetUrl: 'https://test.com', script: 'script' };

		afterEach(() => jest.useRealTimers());

		it('should call scriptTestClient.send and return result', async () => {
			const expectedResult = { title: 'Test' };
			scriptTestClientMock.send.mockReturnValue(of(expectedResult));

			const result = await service.testScript(scriptTest);

			expect(scriptTestClientMock.send).toHaveBeenCalledWith(
				'scraping.test',
				scriptTest,
			);
			expect(result).toEqual({ isValid: true, result: expectedResult });
		});

		it('tells the scraper to run a chapter script as in a chapter, with the website headers', async () => {
			const pages = ['https://cdn.test.com/1.jpg'];
			scriptTestClientMock.send.mockReturnValue(of(pages));

			const result = await service.testScript({
				...scriptTest,
				context: 'PAGES',
				headers: { 'X-Api-Key': 'key' },
			});

			expect(scriptTestClientMock.send).toHaveBeenCalledWith(
				'scraping.test',
				expect.objectContaining({
					context: 'PAGES',
					headers: { 'X-Api-Key': 'key' },
				}),
			);
			expect(result).toEqual({
				isValid: true,
				errors: [],
				result: pages,
			});
		});

		// The extraction accepts both formats, so the test must too.
		it.each(['NEW_BOOK', 'UPDATE_BOOK'] as const)(
			'accepts %s chapters as a list or as a list per language',
			async (context) => {
				const test = async (chapters: unknown) => {
					scriptTestClientMock.send.mockReturnValue(
						of({ title: 'Book', covers: [], chapters }),
					);
					return service.testScript({ ...scriptTest, context });
				};

				await expect(test([])).resolves.toMatchObject({
					isValid: true,
				});
				await expect(
					test({ 'pt-BR': [], 'en-US': [] }),
				).resolves.toMatchObject({ isValid: true });
				await expect(test({ 'pt-BR': 'one' })).resolves.toMatchObject({
					isValid: false,
				});
				await expect(test(undefined)).resolves.toMatchObject({
					isValid: false,
				});
			},
		);

		it('subscribes to the reply, without which every test is rejected', () => {
			expect(
				scriptTestClientMock.subscribeToResponseOf,
			).toHaveBeenCalledWith('scraping.test');
		});

		it('answers 502 with the reason when the scraper reports an error', async () => {
			scriptTestClientMock.send.mockReturnValue(
				throwError(() => 'ReferenceError: foo is not defined'),
			);

			const test = service.testScript(scriptTest);

			await expect(test).rejects.toThrow(BadGatewayException);
			await expect(test).rejects.toThrow('foo is not defined');
		});

		it('answers 504 when the scraper stays silent', async () => {
			jest.useFakeTimers();
			scriptTestClientMock.send.mockReturnValue(NEVER);

			const test = expect(service.testScript(scriptTest)).rejects.toThrow(
				GatewayTimeoutException,
			);
			await jest.advanceTimersByTimeAsync(180_000);

			await test;
		}, 5_000);
	});

	describe('API-based chapters', () => {
		const script = `async ({ targetUrl }) => {
			// the reader API returns the pages in order
			const id = targetUrl.split('/').pop();
			const response = await fetch(\`https://api.example.com/chapters/\${id}\`);
			/* absolute URLs only */
			const pages = await response.json();
			return pages.map((page) => "https://cdn.example.com/" + page);
		}`;
		const minifiedScript = `async ({ targetUrl }) => {
const id = targetUrl.split('/').pop();
const response = await fetch(\`https://api.example.com/chapters/\${id}\`);
const pages = await response.json();
return pages.map((page) => "https://cdn.example.com/" + page);
}`;
		const headers = { Referer: 'https://example.com/' };

		beforeEach(() => {
			websiteRepositoryMock.save.mockImplementation(
				async (website: Website) => website,
			);
		});

		it('registers the headers and the minified script, and sends both to the scraper cache', async () => {
			const dto = new RegisterWebSiteDto();
			dto.url = 'https://example.com';
			dto.selector = 'img';
			dto.chapterExtractScript = script;
			dto.headers = headers;

			await service.registerWebsite(dto);

			const expected = expect.objectContaining({
				chapterExtractScript: minifiedScript,
				headers,
			});
			expect(websiteRepositoryMock.save).toHaveBeenCalledWith(expected);
			expect(websiteCacheMock.set).toHaveBeenCalledWith(expected);
		});

		it('updates both fields and refreshes the scraper cache', async () => {
			websiteRepositoryMock.findById.mockResolvedValue(new Website());
			const dto = new UpdateWebsiteDto();
			dto.chapterExtractScript = script;
			dto.headers = headers;

			await service.update('123', dto);

			const expected = expect.objectContaining({
				chapterExtractScript: minifiedScript,
				headers,
			});
			expect(websiteRepositoryMock.save).toHaveBeenCalledWith(expected);
			expect(websiteCacheMock.set).toHaveBeenCalledWith(expected);
		});
	});
});
