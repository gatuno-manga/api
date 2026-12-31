import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { of } from 'rxjs';
import { TextProcessingProcessor } from './text-processing.processor';

describe('TextProcessingProcessor', () => {
	const emit = jest.fn(() => of(undefined));

	const requestedUrls = async (content: string): Promise<string[]> => {
		const processor = new TextProcessingProcessor(
			{ findOne: async () => ({ id: 'chapter-1', content }) } as never,
			{} as never,
			{ emit } as never,
			{ rustfsPublicUrl: 'https://files.gatuno.test' } as never,
			{} as never,
		);
		await processor.process({
			id: 'job-1',
			data: {
				entityId: 'chapter-1',
				source: 'CHAPTER',
				format: ContentFormat.HTML,
			},
		} as never);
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
});
