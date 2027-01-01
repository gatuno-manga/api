import { BookType } from '@books/domain/enums/book-type.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { ImageMetadataModel } from '@common/infrastructure/graphql/models/image-metadata.model';
import {
	Field,
	Float,
	ID,
	Int,
	ObjectType,
	registerEnumType,
} from '@nestjs/graphql';
import { ChapterModel } from './chapter.model';

export const BOOK_READING_PROGRESS_DESCRIPTION =
	'Progress of the signed-in caller in this book; null for anonymous callers.';

registerEnumType(BookType, { name: 'BookType' });
registerEnumType(ScrapingStatus, { name: 'ScrapingStatus' });

@ObjectType('Author')
export class AuthorModel {
	@Field(() => ID)
	id: string;

	@Field()
	name: string;

	@Field(() => [LocalizedBiographyModel], { nullable: 'items' })
	localizedBiographies: LocalizedBiographyModel[];

	@Field({ nullable: true })
	biography?: string;
}

@ObjectType('Tag')
export class TagModel {
	@Field(() => ID)
	id: string;

	@Field()
	name: string;
}

@ObjectType('LocalizedDescription')
export class LocalizedDescriptionModel {
	@Field()
	description: string;

	@Field()
	languageCode: string;

	@Field(() => Int)
	rank: number;
}

@ObjectType('LocalizedBiography')
export class LocalizedBiographyModel {
	@Field()
	biography: string;

	@Field()
	languageCode: string;

	@Field(() => Int)
	rank: number;
}

@ObjectType('CoverVariant')
export class CoverVariantModel {
	@Field(() => Int)
	width: number;

	@Field()
	url: string;
}

@ObjectType('Cover')
export class CoverModel {
	@Field(() => ID)
	id: string;

	@Field()
	url: string;

	@Field()
	thumbnailUrl: string;

	@Field(() => [CoverVariantModel])
	variants: CoverVariantModel[];

	@Field()
	isMain: boolean;

	@Field(() => ImageMetadataModel, { nullable: true })
	metadata?: ImageMetadataModel;
}

@ObjectType('AlternativeTitle')
export class AlternativeTitleModel {
	@Field()
	title: string;

	@Field({ nullable: true })
	languageCode?: string;

	@Field(() => Int)
	rank: number;
}

@ObjectType('BookLastChapter')
export class BookLastChapterModel {
	@Field(() => ID)
	id: string;

	@Field(() => String, { nullable: true })
	title: string | null;

	@Field(() => Float)
	index: number;

	@Field()
	languageCode: string;
}

@ObjectType('BookReadingProgress')
export class BookReadingProgressModel {
	@Field(() => Int, {
		description:
			'Chapters the reader marked read; the same chapter in several languages counts once. Can exceed totalChapters when the languages do not have the same chapters.',
	})
	chaptersRead: number;

	@Field(() => BookLastChapterModel, {
		nullable: true,
		description:
			'Chapter whose reading progress was saved last; null when there is none.',
	})
	lastChapter: BookLastChapterModel | null;
}

@ObjectType('Book')
export class BookModel {
	@Field(() => ID)
	id: string;

	@Field()
	title: string;

	@Field(() => [AlternativeTitleModel], { nullable: 'items' })
	alternativeTitles: AlternativeTitleModel[];

	@Field(() => [LocalizedDescriptionModel], { nullable: 'items' })
	localizedDescriptions: LocalizedDescriptionModel[];

	@Field(() => String, { nullable: true })
	originalLanguageCode?: string;

	@Field(() => [String], { nullable: true })
	availableChapterLanguages?: string[];

	@Field(() => [String], { nullable: true })
	allowedScrapingLanguages?: string[];

	@Field(() => [AuthorModel], { nullable: 'itemsAndList' })
	authors: AuthorModel[];

	@Field(() => [TagModel], { nullable: 'itemsAndList' })
	tags: TagModel[];

	@Field(() => [CoverModel], { nullable: 'itemsAndList' })
	covers: CoverModel[];

	@Field({ nullable: true })
	cover?: string;

	@Field(() => [ChapterModel], { nullable: 'itemsAndList' })
	chapters: ChapterModel[];

	@Field(() => BookType)
	type: BookType;

	@Field(() => String, { nullable: true })
	description: string | null;

	@Field(() => Int, { nullable: true })
	publication: number | null;

	@Field(() => ScrapingStatus)
	scrapingStatus: ScrapingStatus;

	@Field(() => [LanguageChapterCountModel], { nullable: 'itemsAndList' })
	chaptersPerLanguage?: LanguageChapterCountModel[];

	@Field(() => Int, { defaultValue: 0 })
	totalChapters: number;

	@Field(() => BookReadingProgressModel, {
		nullable: true,
		description: BOOK_READING_PROGRESS_DESCRIPTION,
	})
	readingProgress?: BookReadingProgressModel | null;

	@Field()
	createdAt: Date;

	@Field()
	updatedAt: Date;
}

@ObjectType('LanguageChapterCount')
export class LanguageChapterCountModel {
	@Field()
	language: string;

	@Field(() => Int)
	count: number;
}
