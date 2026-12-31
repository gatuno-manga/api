import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { of } from 'rxjs';
import { TextProcessingProcessor } from './text-processing.processor';

describe('TextProcessingProcessor', () => {
	const emit = jest.fn(() => of(undefined));

	const websites: Record<string, { id: string; isActive: boolean }> = {
		'novels.test': { id: 'novels', isActive: true },
		'books.test': { id: 'books', isActive: true },
		'cdn.registered.test': { id: 'cdn', isActive: true },
		'inactive.test': { id: 'inactive', isActive: false },
	};

	const process = async (entity: object, source = 'CHAPTER') => {
		const chapters = {
			// TypeORM only loads the book when the relation is asked for, and a
			// replica may not have the text that was just written.
			find: async ({
				relations = [],
				comment,
			}: { relations?: string[]; comment?: string }) =>
				comment === 'force_master'
					? [
							{
								...entity,
								...(relations.includes('book')
									? {}
									: { book: undefined }),
							},
						]
					: [],
		} as never;
		const comments = { findOne: async () => entity } as never;
		const processor = new TextProcessingProcessor(
			chapters,
			comments,
			{ emit } as never,
			{ rustfsPublicUrl: 'https://files.gatuno.test' } as never,
			{} as never,
			{
				getByUrl: async (host: string) => websites[host] ?? null,
			} as never,
		);
		await processor.process({
			id: 'job-1',
			data: {
				entityId: 'chapter-1',
				source,
				format: ContentFormat.HTML,
			},
		} as never);
	};

	const requestedUrls = async (content: string): Promise<string[]> => {
		await process({ id: 'chapter-1', content });
		const [call] = emit.mock.calls as unknown as [
			string,
			{ imageUrls: string[] },
		][];
		return call?.[1].imageUrls ?? [];
	};

	beforeEach(() => emit.mockClear());

	it('requests a mirror once for each external image in scraped HTML', async () => {
		const urls = await requestedUrls(
			`<div><IMG SRC='https://cdn.test/a.png?x=1&amp;y=2'><p>unclosed
			<img alt="b" src=https://cdn.test/b.png><img src="https://cdn.test/b.png"/>`,
		);

		expect(urls).toEqual([
			'https://cdn.test/a.png?x=1&y=2',
			'https://cdn.test/b.png',
		]);
	});

	it('sends the fields the scraper reads and echoes back', async () => {
		await requestedUrls('<img src="https://cdn.test/a.png">');

		expect(emit).toHaveBeenCalledWith('scraping.images.requested', {
			jobId: 'job-1',
			entityId: 'chapter-1',
			source: 'CHAPTER',
			format: ContentFormat.HTML,
			imageUrls: ['https://cdn.test/a.png'],
			uploadTarget: { bucket: StorageBucket.PROCESSING },
		});
	});

	it('does not request images already hosted by us or that are not rendered', async () => {
		await requestedUrls(
			`<img src="https://files.gatuno.test/a.png"><img src="/local.png"><img>
			<!-- <img src="https://cdn.test/comment.png"> -->
			<script>const t = '<img src="https://cdn.test/script.png">';</script>`,
		);

		expect(emit).not.toHaveBeenCalled();
	});

	describe('website whose headers the scraper downloads with', () => {
		const image = '<img src="https://cdn.test/a.png">';
		const requestedWebsite = () =>
			(
				emit.mock.calls as unknown as [string, { websiteId?: string }][]
			)[0][1].websiteId;

		it.each([
			[
				'the site of the chapter, before any other',
				{
					content: image,
					originalUrl: 'https://novels.test/1',
					book: { originalUrl: ['https://books.test/1'] },
				},
				'novels',
			],
			[
				'a site of the book when the chapter was written by hand',
				{
					content: image,
					originalUrl: null,
					book: {
						originalUrl: [
							'https://inactive.test/1',
							'https://books.test/1',
						],
					},
				},
				'books',
			],
			[
				'the site that hosts an image when the text has no known site',
				{
					content: `${image}<img src="https://cdn.registered.test/b.png">`,
					originalUrl: 'not a url',
					book: { originalUrl: null },
				},
				'cdn',
			],
			[
				'none when the only match is inactive',
				{
					content: image,
					originalUrl: 'https://inactive.test/1',
					book: { originalUrl: [] },
				},
				undefined,
			],
		])('is %s', async (_case, chapter, websiteId) => {
			await process({ id: 'chapter-1', ...chapter });

			expect(requestedWebsite()).toBe(websiteId);
		});

		// Any reader picks the hosts of a comment: they must not get the headers
		// and cookies registered for a site.
		it('is none for a comment', async () => {
			await process(
				{
					id: 'comment-1',
					content: `${image}<img src="https://cdn.registered.test/b.png">`,
				},
				'COMMENT',
			);

			expect(requestedWebsite()).toBeUndefined();
		});
	});
});
