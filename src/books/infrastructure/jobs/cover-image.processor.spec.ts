import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { CoverImageProcessor } from './cover-image.processor';

describe('CoverImageProcessor', () => {
	it('lets the failure of a new attempt be reported again', async () => {
		const query = {
			update: jest.fn().mockReturnThis(),
			set: jest.fn().mockReturnThis(),
			where: jest.fn().mockReturnThis(),
			andWhere: jest.fn().mockReturnThis(),
			execute: jest.fn(),
		};
		const processor: CoverImageProcessor = Object.assign(
			Object.create(CoverImageProcessor.prototype),
			{ coverRepository: { createQueryBuilder: () => query } },
		);

		await processor.onActive({
			data: { bookId: 'book-1', covers: [{ url: 'https://a.test/1' }] },
		} as never);

		expect(query.set).toHaveBeenCalledWith(
			expect.objectContaining({
				scrapingStatus: ScrapingStatus.PROCESS,
				failureReportedAt: null,
			}),
		);
	});
});
