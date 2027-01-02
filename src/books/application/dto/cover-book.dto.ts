import { NormalizeUrl } from '@common/decorators/normalize-url.decorator';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsUrl, ValidateNested } from 'class-validator';
import { UrlImageDto } from './url-image.dto';

export class CoverBookDto {
	@IsArray()
	@ValidateNested({ each: true })
	@ArrayMinSize(1, { message: 'At least one image is required' })
	@Type(() => UrlImageDto)
	urlImgs: UrlImageDto[];

	@NormalizeUrl()
	@IsUrl()
	urlOrigin: string;

	static fromLegacyFormat(data: {
		urlImg: string;
		urlOrigin: string;
	}): CoverBookDto {
		const cover = new CoverBookDto();
		const urlImage = new UrlImageDto();
		urlImage.url = data.urlImg;
		urlImage.title = 'cover image';

		cover.urlImgs = [urlImage];
		cover.urlOrigin = data.urlOrigin;

		return cover;
	}
}

/** The older form of a cover has no page, and repeats the image in its place. */
export function findCoverPage(
	cover: Pick<CoverBookDto, 'urlOrigin'>,
	image: Pick<UrlImageDto, 'url'>,
): string | null {
	return cover.urlOrigin === image.url ? null : cover.urlOrigin;
}
