import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Logger } from '@nestjs/common';
import { BookScrapingEvents } from './book.scraping.events';

describe('BookScrapingEvents', () => {
	it('gives a chapter to fix a clean start', async () => {
		jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
		const chapterRepository = { save: jest.fn() };
		const fixChapterService = { addChapterToFixQueue: jest.fn() };
		const events = new BookScrapingEvents(
			chapterRepository as never,
			{} as never,
			fixChapterService as never,
		);

		await events.handleFixBook({
			id: 'chapter-1',
			retries: 5,
			failureReportedAt: new Date(),
			scrapingStatus: ScrapingStatus.ERROR,
		} as Chapter);

		expect(chapterRepository.save).toHaveBeenCalledWith([
			{
				id: 'chapter-1',
				retries: 0,
				failureReportedAt: null,
				scrapingStatus: ScrapingStatus.PROCESS,
			},
		]);
		expect(fixChapterService.addChapterToFixQueue).toHaveBeenCalledWith(
			'chapter-1',
		);
	});
});
