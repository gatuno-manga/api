import { ContentType } from '@books/domain/enums/content-type.enum';
import { ScrapingStatus } from '@books/domain/enums/scrapingStatus.enum';
import { ChapterRead } from '@books/infrastructure/database/entities/chapter-read.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { ChapterService } from './chapter.service';

describe('ChapterService', () => {
	let service: ChapterService;
	let chapterRepository: {
		createQueryBuilder: jest.Mock;
		findOne: jest.Mock;
		find: jest.Mock;
		save: jest.Mock;
	};
	let chapterReadRepository: Record<string, jest.Mock>;

	const chapter = {
		id: 'chapter-1',
		index: 1,
		languageCode: 'en',
		contentType: ContentType.TEXT,
		book: { id: 'book-1', title: 'Book', totalChapters: 3 },
	};

	const queryBuilder = (one: unknown) => {
		const qb: Record<string, jest.Mock> = {};
		for (const method of [
			'leftJoinAndSelect',
			'where',
			'andWhere',
			'orderBy',
			'select',
		]) {
			qb[method] = jest.fn(() => qb);
		}
		qb.getOne = jest.fn().mockResolvedValue(one);
		qb.getMany = jest.fn().mockResolvedValue([]);
		return qb;
	};

	beforeEach(async () => {
		chapterRepository = {
			createQueryBuilder: jest
				.fn()
				.mockReturnValueOnce(queryBuilder(chapter))
				.mockImplementation(() => queryBuilder(null)),
			findOne: jest.fn(),
			find: jest.fn(),
			save: jest.fn(),
		};
		chapterReadRepository = {
			findOne: jest.fn(),
			create: jest.fn(),
			save: jest.fn(),
			delete: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				ChapterService,
				{
					provide: getRepositoryToken(Chapter),
					useValue: chapterRepository,
				},
				{
					provide: getRepositoryToken(ChapterRead),
					useValue: chapterReadRepository,
				},
				{
					provide: MediaUrlService,
					useValue: { resolveUrl: jest.fn((path: string) => path) },
				},
				{ provide: EventEmitter2, useValue: { emit: jest.fn() } },
			],
		}).compile();

		service = module.get(ChapterService);
	});

	describe('getChapter', () => {
		it('returns the chapter without writing read state', async () => {
			const markSpy = jest.spyOn(service, 'markChapterAsRead');
			const result = await service.getChapter('chapter-1');
			await new Promise(setImmediate);

			expect(result).toMatchObject({
				id: 'chapter-1',
				bookId: 'book-1',
				bookTitle: 'Book',
			});
			expect(markSpy).not.toHaveBeenCalled();
			expect(chapterReadRepository.findOne).not.toHaveBeenCalled();
			expect(chapterReadRepository.create).not.toHaveBeenCalled();
			expect(chapterReadRepository.save).not.toHaveBeenCalled();
		});
	});

	describe('reset', () => {
		const exhausted = (id: string) => ({
			id,
			retries: 5,
			failureReportedAt: new Date(),
			scrapingStatus: ScrapingStatus.ERROR,
			book: { id: 'book-1' },
		});
		const withAllAttempts = (id: string) =>
			expect.objectContaining({
				id,
				retries: 0,
				failureReportedAt: null,
				scrapingStatus: ScrapingStatus.PROCESS,
			});

		it('gives a chapter its attempts back', async () => {
			chapterRepository.findOne.mockResolvedValue(exhausted('chapter-1'));

			await service.resetChapter('chapter-1');

			expect(chapterRepository.save).toHaveBeenCalledWith(
				withAllAttempts('chapter-1'),
			);
		});

		it('gives every chapter of a list its attempts back', async () => {
			chapterRepository.find.mockResolvedValue([
				exhausted('chapter-1'),
				exhausted('chapter-2'),
			]);

			await service.resetAllChapters(['chapter-1', 'chapter-2']);

			expect(chapterRepository.save).toHaveBeenCalledWith([
				withAllAttempts('chapter-1'),
				withAllAttempts('chapter-2'),
			]);
		});
	});
});
