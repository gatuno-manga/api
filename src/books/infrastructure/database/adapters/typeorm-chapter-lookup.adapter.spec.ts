import { TypeOrmChapterLookupAdapter } from './typeorm-chapter-lookup.adapter';

describe('TypeOrmChapterLookupAdapter', () => {
	const repository = { find: jest.fn() };
	const adapter = new TypeOrmChapterLookupAdapter(repository as never);

	it('has no entry for a chapter whose book is deleted', async () => {
		// Deleting a book keeps its chapters, and the join drops the book.
		repository.find.mockResolvedValue([
			{ id: 'chapter-1', book: null },
			{ id: 'chapter-2', book: { id: 'book-2' } },
		]);

		const bookIds = await adapter.findBookIds(['chapter-1', 'chapter-2']);

		expect([...bookIds]).toEqual([['chapter-2', 'book-2']]);
	});
});
