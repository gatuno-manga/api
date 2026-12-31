import { IScanGroupRepository } from '@books/application/ports/scan-group-repository.interface';
import { ScanGroupService } from './scan-group.service';

describe('ScanGroupService', () => {
	const BOOK_ID = 'book-1';
	const repository: jest.Mocked<IScanGroupRepository> = {
		findOrCreate: jest.fn(),
		findUncreditedChapters: jest.fn(),
		credit: jest.fn(),
	};
	const service = new ScanGroupService(repository);

	beforeEach(() => {
		jest.resetAllMocks();
		repository.findOrCreate.mockImplementation(async (groups) =>
			groups.map((group) => ({ id: `id-${group.name}`, ...group })),
		);
	});

	it('credits every group of a chapter, and creates a shared group once', async () => {
		repository.findUncreditedChapters.mockResolvedValue([
			{ id: 'c1', originalUrl: 'https://site.com/1' },
			{ id: 'c2', originalUrl: 'https://site.com/2' },
		]);

		await service.creditChapters(BOOK_ID, [
			{
				url: 'https://www.site.com/1/',
				scanGroups: [
					{ name: 'Alfa', url: 'https://alfa.com' },
					{ name: 'Beta' },
				],
			},
			{ url: 'https://site.com/2', scanGroups: [{ name: ' Beta ' }] },
		]);

		expect(repository.findOrCreate).toHaveBeenCalledWith([
			{ name: 'Alfa', url: 'https://alfa.com' },
			{ name: 'Beta', url: null },
		]);
		expect(repository.credit).toHaveBeenCalledWith([
			{ chapterId: 'c1', scanGroupId: 'id-Alfa' },
			{ chapterId: 'c1', scanGroupId: 'id-Beta' },
			{ chapterId: 'c2', scanGroupId: 'id-Beta' },
		]);
	});

	it('does not create the groups of chapters that are not waiting for a credit', async () => {
		repository.findUncreditedChapters.mockResolvedValue([
			{ id: 'c1', originalUrl: 'https://site.com/1' },
		]);

		await service.creditChapters(BOOK_ID, [
			{ url: 'https://site.com/other', scanGroups: [{ name: 'Alfa' }] },
		]);

		expect(repository.findOrCreate).not.toHaveBeenCalled();
		expect(repository.credit).not.toHaveBeenCalled();
	});

	it('does not query the database when the website gives no group', async () => {
		await service.creditChapters(BOOK_ID, [{ url: 'https://site.com/1' }]);

		expect(repository.findUncreditedChapters).not.toHaveBeenCalled();
	});

	// The page links to this address, and the website's script chooses it.
	it.each(['javascript:alert(1)', 'alfa.com', 42])(
		'drops the address %p of a group and keeps the credit',
		async (url) => {
			repository.findUncreditedChapters.mockResolvedValue([
				{ id: 'c1', originalUrl: 'https://site.com/1' },
			]);

			await service.creditChapters(BOOK_ID, [
				{
					url: 'https://site.com/1',
					scanGroups: [{ name: 'Alfa', url: url as string }],
				},
			]);

			expect(repository.findOrCreate).toHaveBeenCalledWith([
				{ name: 'Alfa', url: null },
			]);
		},
	);
});
