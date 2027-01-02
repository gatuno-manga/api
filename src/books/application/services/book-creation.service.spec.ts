import { CreateBookDto } from '@books/application/dto/create-book.dto';
import { I_BOOK_REPOSITORY } from '@books/application/ports/book-repository.interface';
import { AlternativeTitle } from '@books/domain/entities/alternative-title';
import { BookType } from '@books/domain/enums/book-type.enum';
import { CoverImageService } from '@books/infrastructure/jobs/cover-image.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { WebsiteService } from '@websites/application/services/website.service';
import { plainToInstance } from 'class-transformer';
import { I_UNIT_OF_WORK } from 'src/common/application/ports/unit-of-work.interface';
import { BookCreationService } from './book-creation.service';
import { BookRelationshipService } from './book-relationship.service';
import { ChapterManagementService } from './chapter-management.service';

describe('BookCreationService - Alternative Titles', () => {
	let service: BookCreationService;
	let bookRepository: any;
	let saveChapters: jest.Mock;
	let saveCovers: jest.Mock;

	beforeEach(async () => {
		bookRepository = {
			checkBookTitleConflict: jest
				.fn()
				.mockResolvedValue({ conflict: false }),
			save: jest.fn().mockImplementation((book) => Promise.resolve(book)),
		};

		saveChapters = jest.fn().mockResolvedValue([]);
		saveCovers = jest.fn().mockResolvedValue([]);

		const unitOfWork = {
			runInTransaction: jest.fn().mockImplementation((cb) =>
				cb({
					getBookRepository: () => bookRepository,
					getTagRepository: () => ({
						findOrCreateTags: jest.fn().mockResolvedValue([]),
					}),
					getAuthorRepository: () => ({
						findOrCreateAuthors: jest.fn().mockResolvedValue([]),
					}),
					getSensitiveContentRepository: () => ({
						findOrCreateSensitiveContent: jest
							.fn()
							.mockResolvedValue([]),
					}),
					getChapterRepository: () => ({
						saveAll: saveChapters,
					}),
					getCoverRepository: () => ({
						saveAll: saveCovers,
					}),
				}),
			),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				BookCreationService,
				{ provide: I_BOOK_REPOSITORY, useValue: bookRepository },
				{ provide: I_UNIT_OF_WORK, useValue: unitOfWork },
				{
					provide: 'SCRAPER_SERVICE',
					useValue: {
						connect: jest.fn().mockResolvedValue({}),
						emit: jest
							.fn()
							.mockReturnValue({ subscribe: jest.fn() }),
					},
				},
				{ provide: WebsiteService, useValue: {} },
				{
					provide: BookRelationshipService,
					useValue: {
						findOrCreateTags: jest.fn().mockResolvedValue([]),
						findOrCreateAuthors: jest.fn().mockResolvedValue([]),
						findOrCreateSensitiveContent: jest
							.fn()
							.mockResolvedValue([]),
					},
				},
				{ provide: ChapterManagementService, useValue: {} },
				{
					provide: CoverImageService,
					useValue: { addCoverToQueue: jest.fn() },
				},
				{ provide: EventEmitter2, useValue: { emit: jest.fn() } },
			],
		}).compile();

		service = module.get<BookCreationService>(BookCreationService);
	});

	it('should consolidate alternative titles from legacy array of strings', async () => {
		const dto = new CreateBookDto();
		dto.title = 'Main Title';
		dto.alternativeTitle = ['Alt 1', 'Alt 2'];
		dto.type = BookType.MANGA;

		const result = await service.createBook(dto);

		expect(result.alternativeTitles).toBeDefined();
		expect(result.alternativeTitles).toHaveLength(2);
		expect(result.alternativeTitles[0]).toBeInstanceOf(AlternativeTitle);
		expect(result.alternativeTitles[0].title).toBe('Alt 1');
		expect(result.alternativeTitles[1].title).toBe('Alt 2');
	});

	it('should consolidate alternative titles from new field with mixed content', async () => {
		const dto = new CreateBookDto();
		dto.title = 'Main Title';
		dto.type = BookType.MANGA;
		dto.alternativeTitles = [
			'String Alt',
			{ title: 'Object Alt', languageCode: 'ja-JP' },
		] as any;

		const result = await service.createBook(dto);

		expect(result.alternativeTitles).toHaveLength(2);
		expect(result.alternativeTitles[0].title).toBe('String Alt');
		expect(result.alternativeTitles[1].title).toBe('Object Alt');
		expect(result.alternativeTitles[1].languageCode).toBe('ja-JP');
	});

	// Another website with a higher priority can still replace the first cover.
	it('shows the first cover without making it the choice of a person', async () => {
		const dto = new CreateBookDto();
		dto.title = 'Main Title';
		dto.cover = {
			urlOrigin: 'https://a.test/manga',
			urlImgs: [{ url: 'https://a.test/1.jpg' }],
		} as CreateBookDto['cover'];

		await service.createBook(dto);

		expect(saveCovers).toHaveBeenCalledWith([
			expect.objectContaining({
				sourceUrl: 'https://a.test/manga',
				selected: true,
				autoSelected: true,
			}),
		]);
	});

	// The host of the image would decide the priority and the settings.
	it('does not take the image of a cover in the older form for its page', async () => {
		const dto = plainToInstance(CreateBookDto, {
			title: 'Main Title',
			cover: { urlImg: 'https://cdn.test/1.jpg' },
		});

		await service.createBook(dto);

		expect(saveCovers).toHaveBeenCalledWith([
			expect.objectContaining({
				originalUrl: 'https://cdn.test/1.jpg',
				sourceUrl: null,
			}),
		]);
	});

	// index + language is unique within a book: without the language, the same
	// chapter in two languages would make the whole creation fail.
	it('keeps the language of each chapter', async () => {
		const dto = new CreateBookDto();
		dto.title = 'Main Title';
		dto.chapters = [
			{ url: 'https://a.test/pt/1', index: 1, languageCode: 'pt-BR' },
			{ url: 'https://a.test/en/1', index: 1, languageCode: 'en-US' },
		];

		await service.createBook(dto);

		expect(saveChapters).toHaveBeenCalledWith([
			expect.objectContaining({ index: 1, languageCode: 'pt-BR' }),
			expect.objectContaining({ index: 1, languageCode: 'en-US' }),
		]);
	});
});
