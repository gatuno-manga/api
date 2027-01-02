import { ICoverRepository } from '@books/application/ports/cover-repository.interface';
import { Cover } from '@books/domain/entities/cover';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { WebsiteService } from '@websites/application/services/website.service';
import { CoverSelectionService } from './cover-selection.service';

describe('CoverSelectionService', () => {
	const emit = jest.fn();
	const findByBookId = jest.fn();
	const getByUrl = jest.fn(async (host: string) =>
		host === 'b.test' ? { coverPriority: 5 } : null,
	);

	function serviceFor(covers: Partial<Cover>[]): CoverSelectionService {
		findByBookId.mockResolvedValue(covers);
		return new CoverSelectionService(
			{
				findByBookId,
				reselect: async (
					_bookId: string,
					choose: (covers: Partial<Cover>[]) => Cover | null,
				) => choose(covers)?.id ?? null,
			} as unknown as ICoverRepository,
			{ getByUrl } as unknown as WebsiteService,
			{ emit } as unknown as EventEmitter2,
		);
	}

	const current = {
		id: 'a',
		sourceUrl: 'https://a.test/manga',
		selected: true,
		autoSelected: true,
		index: 0,
	};
	const other = {
		id: 'b',
		selected: false,
		index: 1,
		scrapingStatus: ScrapingStatus.READY,
	};

	beforeEach(() => jest.clearAllMocks());

	it('uses the priority of the website that listed each cover and tells the readers', async () => {
		await serviceFor([
			current,
			{ ...other, sourceUrl: 'https://b.test/manga' },
		]).selectPreferred('book-1');

		expect(emit).toHaveBeenCalledWith('cover.selected', {
			bookId: 'book-1',
			coverId: 'b',
		});
		// A replica may not have the cover that this update just saved.
		expect(findByBookId).toHaveBeenCalledWith('book-1', 'force_master');
	});

	it('does not stop the update of the book when the choice fails', async () => {
		jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
		const service = new CoverSelectionService(
			{
				findByBookId: async () => {
					throw new Error('deadlock');
				},
			} as unknown as ICoverRepository,
			{ getByUrl } as unknown as WebsiteService,
			{ emit } as unknown as EventEmitter2,
		);

		await expect(
			service.selectPreferred('book-1'),
		).resolves.toBeUndefined();
		expect(emit).not.toHaveBeenCalled();
	});

	it('changes nothing when no source has a priority', async () => {
		await serviceFor([
			current,
			{ ...other, sourceUrl: null },
		]).selectPreferred('book-1');

		expect(emit).not.toHaveBeenCalled();
	});
});
