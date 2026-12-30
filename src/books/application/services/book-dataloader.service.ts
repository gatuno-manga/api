import {
	IAuthorRepository,
	I_AUTHOR_REPOSITORY,
} from '@books/application/ports/author-repository.interface';
import {
	IBookReadingProgressRepository,
	I_BOOK_READING_PROGRESS_REPOSITORY,
} from '@books/application/ports/book-reading-progress-repository.interface';
import {
	IChapterReadRepository,
	I_CHAPTER_READ_REPOSITORY,
} from '@books/application/ports/chapter-read-repository.interface';
import {
	IChapterRepository,
	I_CHAPTER_REPOSITORY,
} from '@books/application/ports/chapter-repository.interface';
import {
	ICoverRepository,
	I_COVER_REPOSITORY,
} from '@books/application/ports/cover-repository.interface';
import {
	ITagRepository,
	I_TAG_REPOSITORY,
} from '@books/application/ports/tag-repository.interface';
import { Author } from '@books/domain/entities/author';
import { Chapter } from '@books/domain/entities/chapter';
import { Cover } from '@books/domain/entities/cover';
import { Tag } from '@books/domain/entities/tag';
import { BookReadingProgress } from '@books/domain/types/book-reading-progress.types';
import { Inject, Injectable, Scope } from '@nestjs/common';
import DataLoader from 'dataloader';

@Injectable({ scope: Scope.REQUEST })
export class BookDataLoaderService {
	constructor(
		@Inject(I_CHAPTER_REPOSITORY)
		private readonly chapterRepository: IChapterRepository,
		@Inject(I_COVER_REPOSITORY)
		private readonly coverRepository: ICoverRepository,
		@Inject(I_AUTHOR_REPOSITORY)
		private readonly authorRepository: IAuthorRepository,
		@Inject(I_TAG_REPOSITORY)
		private readonly tagRepository: ITagRepository,
		@Inject(I_CHAPTER_READ_REPOSITORY)
		private readonly chapterReadRepository: IChapterReadRepository,
		@Inject(I_BOOK_READING_PROGRESS_REPOSITORY)
		private readonly bookReadingProgressRepository: IBookReadingProgressRepository,
	) {}

	private readonly readingProgressLoaders = new Map<
		string,
		DataLoader<string, BookReadingProgress | null>
	>();

	/**
	 * DataLoader do progresso de um usuário em cada livro. Um loader por usuário,
	 * para que as respostas nunca se misturem.
	 */
	public readingProgressLoader(
		userId: string,
	): DataLoader<string, BookReadingProgress | null> {
		const existing = this.readingProgressLoaders.get(userId);
		if (existing) return existing;

		const loader = new DataLoader<string, BookReadingProgress | null>(
			async (bookIds: readonly string[]) => {
				const progress =
					await this.bookReadingProgressRepository.findByBookIds(
						userId,
						[...bookIds],
					);
				return bookIds.map((bookId) => progress.get(bookId) ?? null);
			},
		);
		this.readingProgressLoaders.set(userId, loader);
		return loader;
	}

	private readonly chapterReadLoaders = new Map<
		string,
		DataLoader<string, boolean>
	>();

	/**
	 * DataLoader que diz, para um usuário, quais capítulos ele marcou como
	 * lidos. Um loader por usuário, para que as respostas nunca se misturem.
	 */
	public chapterReadLoader(userId: string): DataLoader<string, boolean> {
		let loader = this.chapterReadLoaders.get(userId);
		if (!loader) {
			loader = new DataLoader<string, boolean>(
				async (chapterIds: readonly string[]) => {
					const readIds = new Set(
						await this.chapterReadRepository.findReadChapterIds(
							userId,
							[...chapterIds],
						),
					);
					return chapterIds.map((id) => readIds.has(id));
				},
				// An unfiltered books -> chapters query can ask for thousands
				// of ids at once; keep each IN list bounded.
				{ maxBatchSize: 500 },
			);
			this.chapterReadLoaders.set(userId, loader);
		}
		return loader;
	}

	/**
	 * DataLoader para buscar capítulos de vários livros em uma única query.
	 */
	public readonly chaptersLoader = new DataLoader<string, Chapter[]>(
		async (bookIds: readonly string[]) => {
			const chapters = await this.chapterRepository.findByBookIds([
				...bookIds,
			]);

			// Mapeia os capítulos para seus respectivos livros
			const chaptersByBookId = bookIds.reduce(
				(acc, bookId) => {
					acc[bookId] = chapters.filter(
						(chapter) => chapter.book.id === bookId,
					);
					return acc;
				},
				{} as Record<string, Chapter[]>,
			);

			return bookIds.map((bookId) => chaptersByBookId[bookId] || []);
		},
	);

	/**
	 * DataLoader para buscar capas de vários livros em uma única query.
	 */
	public readonly coversLoader = new DataLoader<string, Cover[]>(
		async (bookIds: readonly string[]) => {
			const covers = await this.coverRepository.findByBookIds([
				...bookIds,
			]);

			// Mapeia as capas para seus respectivos livros
			const coversByBookId = bookIds.reduce(
				(acc, bookId) => {
					acc[bookId] = covers.filter(
						(cover) => cover.book.id === bookId,
					);
					return acc;
				},
				{} as Record<string, Cover[]>,
			);

			return bookIds.map((bookId) => coversByBookId[bookId] || []);
		},
	);

	/**
	 * DataLoader para buscar autores de vários livros em uma única query.
	 */
	public readonly authorsLoader = new DataLoader<string, Author[]>(
		async (bookIds: readonly string[]) => {
			const authorsWithBookId = await this.authorRepository.findByBookIds(
				[...bookIds],
			);

			const authorsByBookId = bookIds.reduce(
				(acc, bookId) => {
					acc[bookId] = authorsWithBookId.filter(
						(a) => a.bookId === bookId,
					);
					return acc;
				},
				{} as Record<string, Author[]>,
			);

			return bookIds.map((bookId) => authorsByBookId[bookId] || []);
		},
	);

	/**
	 * DataLoader para buscar tags de vários livros em uma única query.
	 */
	public readonly tagsLoader = new DataLoader<string, Tag[]>(
		async (bookIds: readonly string[]) => {
			const tagsWithBookId = await this.tagRepository.findByBookIds([
				...bookIds,
			]);

			const tagsByBookId = bookIds.reduce(
				(acc, bookId) => {
					acc[bookId] = tagsWithBookId.filter(
						(t) => t.bookId === bookId,
					);
					return acc;
				},
				{} as Record<string, Tag[]>,
			);

			return bookIds.map((bookId) => tagsByBookId[bookId] || []);
		},
	);
}
