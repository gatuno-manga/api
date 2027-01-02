import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { ContentType } from '@books/domain/enums/content-type.enum';
import { DocumentFormat } from '@books/domain/enums/document-format.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { PageModel } from './page.model';

export const CHAPTER_READ_DESCRIPTION =
	'Whether the signed-in caller marked this chapter read; null for anonymous callers.';

registerEnumType(ContentType, { name: 'ContentType' });
registerEnumType(ContentFormat, { name: 'ContentFormat' });
registerEnumType(DocumentFormat, { name: 'DocumentFormat' });

@ObjectType('Chapter')
export class ChapterModel {
	@Field(() => ID)
	id: string;

	@Field(() => String, { nullable: true })
	title: string | null;

	@Field(() => Int)
	index: number;

	@Field(() => String)
	languageCode: string;

	@Field(() => ContentType)
	contentType: ContentType;

	@Field(() => String, { nullable: true })
	content: string | null;

	@Field(() => ContentFormat, { nullable: true })
	contentFormat: ContentFormat | null;

	@Field(() => DocumentFormat, { nullable: true })
	documentFormat: DocumentFormat | null;

	@Field(() => ScrapingStatus, { nullable: true })
	scrapingStatus: ScrapingStatus | null;

	@Field(() => [PageModel], { nullable: 'itemsAndList' })
	pages: PageModel[];

	@Field()
	isFinal: boolean;

	@Field(() => Boolean, {
		nullable: true,
		description: CHAPTER_READ_DESCRIPTION,
	})
	read?: boolean | null;
}

@ObjectType('ChapterReadResult')
export class ChapterReadResultModel {
	@Field(() => ID)
	chapterId: string;

	@Field()
	success: boolean;

	@Field(() => String, {
		nullable: true,
		description:
			'chapter_not_found, chapter_forbidden, invalid or temporary_failure',
	})
	reason: string | null;

	@Field(() => String, { nullable: true })
	error: string | null;
}
