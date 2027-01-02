import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { BookUpdateService } from './book-update.service';

describe('BookUpdateService cover resets', () => {
	const originalUrl = 'https://a.test/cover.jpg';

	it.each<[string, (service: BookUpdateService) => Promise<void>]>([
		[
			'scrapeCover',
			(service) =>
				service.scrapeCover('book-1', { url: originalUrl } as never),
		],
		['fixBookCovers', (service) => service.fixBookCovers('book-1')],
		['fixCover', (service) => service.fixCover('book-1', 'cover-1')],
	])('%s gives the cover a clean start', async (_name, reset) => {
		const cover = {
			id: 'cover-1',
			originalUrl,
			retries: 5,
			failureReportedAt: new Date(),
			scrapingStatus: ScrapingStatus.ERROR,
		};
		const book = { id: 'book-1', covers: [cover] };
		const saved: unknown[] = [];
		const service: BookUpdateService = Object.assign(
			Object.create(BookUpdateService.prototype),
			{
				logger: { log: jest.fn() },
				bookRepository: { findById: async () => book },
				findBookWith: async () => book,
				coverRepository: {
					save: async (item: object) => saved.push({ ...item }),
					saveAll: async (items: object[]) =>
						saved.push(...items.map((item) => ({ ...item }))),
				},
				coverImageService: { addCoverToQueue: jest.fn() },
			},
		);

		await reset(service);

		expect(saved).toEqual([
			expect.objectContaining({
				id: 'cover-1',
				retries: 0,
				failureReportedAt: null,
				scrapingStatus: ScrapingStatus.PROCESS,
			}),
		]);
	});

	it('fixes the covers of each website with the page that listed them', async () => {
		const addCoverToQueue = jest.fn();
		const covers = [
			{
				originalUrl: 'https://cdn.test/1.jpg',
				sourceUrl: 'https://a.test/manga',
			},
			{
				originalUrl: 'https://cdn.test/2.jpg',
				sourceUrl: 'https://b.test/manga',
			},
			{ originalUrl: 'https://cdn.test/3.jpg', sourceUrl: null },
		];
		const book = {
			id: 'book-1',
			originalUrl: ['https://a.test/manga', 'https://b.test/manga'],
			covers,
		};
		const service: BookUpdateService = Object.assign(
			Object.create(BookUpdateService.prototype),
			{
				logger: { log: jest.fn() },
				bookRepository: { findById: async () => book },
				coverRepository: { saveAll: jest.fn() },
				coverImageService: { addCoverToQueue },
			},
		);

		await service.fixBookCovers('book-1');

		expect(
			addCoverToQueue.mock.calls.map(([, source, images]) => [
				source,
				images.map(({ url }: { url: string }) => url),
			]),
		).toEqual([
			[
				'https://a.test/manga',
				['https://cdn.test/1.jpg', 'https://cdn.test/3.jpg'],
			],
			['https://b.test/manga', ['https://cdn.test/2.jpg']],
		]);
	});

	it.each<[string, (service: BookUpdateService) => Promise<void>]>([
		[
			'scrapeCover',
			(service) =>
				service.scrapeCover('book-1', { url: originalUrl } as never),
		],
		['fixCover', (service) => service.fixCover('book-1', 'cover-1')],
	])('%s uses the page that listed the cover', async (_name, download) => {
		const addCoverToQueue = jest.fn();
		const book = {
			id: 'book-1',
			originalUrl: ['https://a.test/manga'],
			covers: [
				{
					id: 'cover-1',
					originalUrl,
					sourceUrl: 'https://b.test/manga',
				},
			],
		};
		const service: BookUpdateService = Object.assign(
			Object.create(BookUpdateService.prototype),
			{
				logger: { log: jest.fn() },
				bookRepository: { findById: async () => book },
				findBookWith: async () => book,
				coverRepository: { save: jest.fn() },
				coverImageService: { addCoverToQueue },
			},
		);

		await download(service);

		expect(addCoverToQueue).toHaveBeenCalledWith(
			'book-1',
			'https://b.test/manga',
			[expect.objectContaining({ url: originalUrl })],
		);
	});

	it('refuses to select a cover that the book does not have', async () => {
		const emit = jest.fn();
		const service: BookUpdateService = Object.assign(
			Object.create(BookUpdateService.prototype),
			{
				logger: { warn: jest.fn() },
				coverRepository: { select: async () => false },
				eventEmitter: { emit },
			},
		);

		await expect(service.selectCover('book-1', 'other')).rejects.toThrow(
			'not found',
		);
		expect(emit).not.toHaveBeenCalled();
	});

	it.each([
		[
			'the page that listed it',
			'https://b.test/manga',
			'https://b.test/manga',
		],
		[
			'no page in the older form, which repeats the image',
			originalUrl,
			null,
		],
	])(
		'keeps the page that listed each cover added by an update, with %s',
		async (_case, urlOrigin, sourceUrl) => {
			const saveAll = jest.fn();
			const book = { id: 'book-1', covers: [] };
			const service: BookUpdateService = Object.assign(
				Object.create(BookUpdateService.prototype),
				{
					logger: { log: jest.fn(), debug: jest.fn() },
					bookRepository: {
						exists: async () => true,
						update: jest.fn(),
						findById: async () => book,
						save: jest.fn(),
					},
					findBookWith: async () => book,
					coverRepository: { saveAll },
					coverImageService: { addCoverToQueue: jest.fn() },
					eventEmitter: { emit: jest.fn() },
				},
			);

			await service.updateBook('book-1', {
				cover: {
					urlOrigin,
					urlImgs: [
						{ url: originalUrl },
						{ url: 'https://cdn.test/second.jpg' },
					],
				},
			} as never);

			const [[[first, second]]] = saveAll.mock.calls;
			expect(first).toMatchObject({
				sourceUrl,
				selected: true,
				autoSelected: true,
			});
			expect(second).toMatchObject({
				selected: false,
				autoSelected: false,
			});
		},
	);
});
