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
});
