import {
	CoverModel,
	CoverVariantModel,
} from '@books/infrastructure/graphql/models/book.model';
import { PageModel } from '@books/infrastructure/graphql/models/page.model';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { MediaUrlService } from 'src/common/services/media-url.service';

@Resolver(() => CoverModel)
export class CoverResolver {
	constructor(private readonly mediaUrlService: MediaUrlService) {}

	@ResolveField(() => String, { name: 'url' })
	resolveUrl(@Parent() cover: CoverModel): string {
		return this.mediaUrlService.resolveUrl(cover.url, StorageBucket.BOOKS);
	}

	@ResolveField(() => String, {
		name: 'thumbnailUrl',
		description:
			'Smallest rendition of the cover, or the original while it has none.',
	})
	resolveThumbnailUrl(@Parent() cover: CoverModel): string {
		return this.mediaUrlService.resolveUrl(
			cover.thumbnailUrl,
			StorageBucket.BOOKS,
		);
	}

	@ResolveField(() => [CoverVariantModel], {
		name: 'variants',
		description:
			'Every rendition of the cover, by width in pixels; empty while it has none.',
	})
	resolveVariants(@Parent() cover: CoverModel): CoverVariantModel[] {
		return cover.variants.map(({ width, url }) => ({
			width,
			url: this.mediaUrlService.resolveUrl(url, StorageBucket.BOOKS),
		}));
	}
}

@Resolver(() => PageModel)
export class PageResolver {
	constructor(private readonly mediaUrlService: MediaUrlService) {}

	@ResolveField(() => String, { name: 'path' })
	resolvePath(@Parent() page: PageModel): string {
		return this.mediaUrlService.resolveUrl(page.path, StorageBucket.BOOKS);
	}
}
