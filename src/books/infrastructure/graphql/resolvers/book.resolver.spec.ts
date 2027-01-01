import { AuthorsService } from '@books/application/services/authors.service';
import { BookDataLoaderService } from '@books/application/services/book-dataloader.service';
import { BooksService } from '@books/application/services/books.service';
import { ChapterCommentsService } from '@books/application/services/chapter-comments.service';
import { ChapterService } from '@books/application/services/chapter.service';
import { TagsService } from '@books/application/services/tags.service';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Test, TestingModule } from '@nestjs/testing';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { PermissionsGuard } from 'src/users/application/services/permissions.guard';
import { BookModel, CoverModel } from '../models/book.model';
import { PageModel } from '../models/page.model';
import { BookResolver } from './book.resolver';
import { CoverResolver, PageResolver } from './media.resolver';

describe('Media Resolvers', () => {
	let coverResolver: CoverResolver;
	let pageResolver: PageResolver;
	let mediaUrlService: MediaUrlService;

	beforeEach(async () => {
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				CoverResolver,
				PageResolver,
				{
					provide: MediaUrlService,
					useValue: {
						resolveUrl: jest.fn((path) => `http://s3.com/${path}`),
					},
				},
			],
		}).compile();

		coverResolver = module.get<CoverResolver>(CoverResolver);
		pageResolver = module.get<PageResolver>(PageResolver);
		mediaUrlService = module.get<MediaUrlService>(MediaUrlService);
	});

	it('CoverResolver should resolve cover URLs', () => {
		const mockCover = { url: 'path/to/cover.jpg' } as CoverModel;
		const result = coverResolver.resolveUrl(mockCover);

		expect(result).toBe('http://s3.com/path/to/cover.jpg');
		expect(mediaUrlService.resolveUrl).toHaveBeenCalledWith(
			'path/to/cover.jpg',
			StorageBucket.BOOKS,
		);
	});

	it('CoverResolver should resolve thumbnail URLs', () => {
		const mockCover = { thumbnailUrl: 'ab/cover_w300.webp' } as CoverModel;

		const result = coverResolver.resolveThumbnailUrl(mockCover);

		expect(result).toBe('http://s3.com/ab/cover_w300.webp');
		expect(mediaUrlService.resolveUrl).toHaveBeenCalledWith(
			'ab/cover_w300.webp',
			StorageBucket.BOOKS,
		);
	});

	it('CoverResolver should resolve the URL of each variant', () => {
		const mockCover = {
			variants: [
				{ width: 300, url: 'ab/cover_w300.webp' },
				{ width: 75, url: 'ab/cover_w75.webp' },
			],
		} as CoverModel;

		const result = coverResolver.resolveVariants(mockCover);

		expect(result).toEqual([
			{ width: 300, url: 'http://s3.com/ab/cover_w300.webp' },
			{ width: 75, url: 'http://s3.com/ab/cover_w75.webp' },
		]);
		expect(mediaUrlService.resolveUrl).toHaveBeenCalledWith(
			'ab/cover_w75.webp',
			StorageBucket.BOOKS,
		);
	});

	it('PageResolver should resolve page paths', () => {
		const mockPage = { path: 'path/to/page.jpg' } as PageModel;
		const result = pageResolver.resolvePath(mockPage);

		expect(result).toBe('http://s3.com/path/to/page.jpg');
		expect(mediaUrlService.resolveUrl).toHaveBeenCalledWith(
			'path/to/page.jpg',
			StorageBucket.BOOKS,
		);
	});
});

describe('BookResolver', () => {
	let resolver: BookResolver;
	let dataLoaderService: BookDataLoaderService;
	let mediaUrlService: MediaUrlService;

	beforeEach(async () => {
		const module: TestingModule = await Test.createTestingModule({
			providers: [
				BookResolver,
				{
					provide: BooksService,
					useValue: {},
				},
				{
					provide: ChapterService,
					useValue: {},
				},
				{
					provide: ChapterCommentsService,
					useValue: {},
				},
				{
					provide: AuthorsService,
					useValue: {},
				},
				{
					provide: TagsService,
					useValue: {},
				},
				{
					provide: BookDataLoaderService,
					useValue: {
						coversLoader: {
							load: jest.fn(),
						},
					},
				},
				{
					provide: MediaUrlService,
					useValue: {
						resolveUrl: jest.fn((path) => `http://s3.com/${path}`),
					},
				},
				{
					provide: CACHE_MANAGER,
					useValue: {
						get: jest.fn(),
						set: jest.fn(),
					},
				},
			],
		})
			.overrideGuard(PermissionsGuard)
			.useValue({ canActivate: () => true })
			.compile();

		resolver = module.get<BookResolver>(BookResolver);
		dataLoaderService = module.get<BookDataLoaderService>(
			BookDataLoaderService,
		);
		mediaUrlService = module.get<MediaUrlService>(MediaUrlService);
	});

	it('should return cover data in getBookCovers', async () => {
		const mockCovers = [
			{
				id: 'cover-1',
				url: 'path/to/cover1.jpg',
				selected: true,
				metadata: {},
			},
		];

		(dataLoaderService.coversLoader.load as jest.Mock).mockResolvedValue(
			mockCovers,
		);

		const result = await resolver.getBookCovers({ id: '1' } as any);

		expect(result[0].url).toBe('path/to/cover1.jpg');
	});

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
		'should offer %s as the cover thumbnail',
		async (_case, variants, thumbnailUrl) => {
			(
				dataLoaderService.coversLoader.load as jest.Mock
			).mockResolvedValue([
				{ id: 'cover-1', url: 'ab/cover.webp', variants },
			]);

			const [cover] = await resolver.getBookCovers({
				id: '1',
			} as BookModel);

			expect(cover.thumbnailUrl).toBe(thumbnailUrl);
			expect(cover.url).toBe('ab/cover.webp');
		},
	);

	it('should offer every size of the cover, and none while it has no variants', async () => {
		(dataLoaderService.coversLoader.load as jest.Mock).mockResolvedValue([
			{
				id: 'cover-1',
				url: 'ab/cover.webp',
				variants: [
					{ width: 300, path: 'ab/cover_w300.webp' },
					{ width: 75, path: 'ab/cover_w75.webp' },
				],
			},
			{ id: 'cover-2', url: 'ab/new.webp', variants: null },
		]);

		const covers = await resolver.getBookCovers({ id: '1' } as BookModel);

		expect(covers.map((cover) => cover.variants)).toEqual([
			[
				{ width: 300, url: 'ab/cover_w300.webp' },
				{ width: 75, url: 'ab/cover_w75.webp' },
			],
			[],
		]);
	});

	it('should resolve the main cover URL in getBookCover', async () => {
		const result = await resolver.getBookCover({
			cover: 'path/to/main.jpg',
		} as any);

		expect(result).toBe('http://s3.com/path/to/main.jpg');
		expect(mediaUrlService.resolveUrl).toHaveBeenCalledWith(
			'path/to/main.jpg',
			StorageBucket.BOOKS,
		);
	});
});

describe('BookResolver chapters filter', () => {
	const getChapters = jest.fn().mockResolvedValue({ data: [] });
	const resolver = new BookResolver(
		...([{ getChapters }] as unknown as ConstructorParameters<
			typeof BookResolver
		>),
	);

	it.each([
		[10000, 500],
		[500, 500],
		[30, 30],
		[undefined, 100],
	])(
		'should ask for at most the REST maximum (%s -> %s)',
		async (limit, expected) => {
			await resolver.getBookChapters({ id: 'book-1' } as BookModel, {
				limit,
			});

			expect(getChapters.mock.lastCall?.[1].limit).toBe(expected);
		},
	);
});

describe('BookResolver readingProgress', () => {
	const progress = { chaptersRead: 3, lastChapter: null };
	const readingProgressLoader = jest.fn().mockReturnValue({
		load: jest.fn().mockResolvedValue(progress),
	});
	const resolver = new BookResolver(
		...([
			undefined,
			undefined,
			undefined,
			undefined,
			undefined,
			{ readingProgressLoader },
		] as unknown as ConstructorParameters<typeof BookResolver>),
	);
	const book = { id: 'book-1' } as BookModel;

	beforeEach(() => {
		readingProgressLoader.mockClear();
	});

	it('answers with the progress of the signed-in caller', async () => {
		const user = { userId: 'reader-1' } as CurrentUserDto;

		await expect(resolver.getReadingProgress(book, user)).resolves.toBe(
			progress,
		);
		expect(readingProgressLoader).toHaveBeenCalledWith('reader-1');
	});

	it('is null for visitors, without looking progress up', async () => {
		await expect(resolver.getReadingProgress(book)).resolves.toBeNull();
		expect(readingProgressLoader).not.toHaveBeenCalled();
	});
});
