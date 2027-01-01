import { CurrentUserDto } from '@/auth/application/dto/current-user.dto';
import { CollectionModel } from '@/collections/infrastructure/graphql/models/collection.model';
import { CollectionResolver } from './collection.resolver';

describe('CollectionResolver', () => {
	const execute = jest.fn();
	const resolver = new CollectionResolver(
		...([{}, { execute }] as unknown as ConstructorParameters<
			typeof CollectionResolver
		>),
	);

	it.each([
		[
			'the list size, not a smaller one,',
			[
				{ width: 600, path: 'ab/cover_w600.webp' },
				{ width: 300, path: 'ab/cover_w300.webp' },
				{ width: 75, path: 'ab/cover_w75.webp' },
			],
			'ab/cover_w300.webp',
		],
		['the original when it has no variants', null, 'ab/cover.webp'],
	])(
		'should offer %s as the thumbnail of a book cover',
		async (_case, variants, thumbnailUrl) => {
			execute.mockResolvedValue([
				{
					bookId: 'book-1',
					covers: [{ id: 'cover-1', url: 'ab/cover.webp', variants }],
				},
			]);

			const [[cover]] = await resolver.getBookCovers(
				{ id: 'collection-1' } as CollectionModel,
				{ userId: 'user-1' } as CurrentUserDto,
				4,
			);

			expect(cover.thumbnailUrl).toBe(thumbnailUrl);
			expect(cover.url).toBe('ab/cover.webp');
		},
	);

	it('should offer every size of a book cover, and none while it has no variants', async () => {
		execute.mockResolvedValue([
			{
				bookId: 'book-1',
				covers: [
					{
						id: 'cover-1',
						url: 'ab/cover.webp',
						variants: [{ width: 75, path: 'ab/cover_w75.webp' }],
					},
					{ id: 'cover-2', url: 'ab/new.webp', variants: null },
				],
			},
		]);

		const [covers] = await resolver.getBookCovers(
			{ id: 'collection-1' } as CollectionModel,
			{ userId: 'user-1' } as CurrentUserDto,
			4,
		);

		expect(covers.map((cover) => cover.variants)).toEqual([
			[{ width: 75, url: 'ab/cover_w75.webp' }],
			[],
		]);
	});
});
