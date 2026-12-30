import {
	IBookReadingProgressRepository,
	I_BOOK_READING_PROGRESS_REPOSITORY,
} from '@books/application/ports/book-reading-progress-repository.interface';
import {
	CallHandler,
	ExecutionContext,
	Inject,
	Injectable,
	NestInterceptor,
} from '@nestjs/common';
import { Observable, mergeMap } from 'rxjs';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';

interface BookListPage {
	data: { id: string }[];
}

/**
 * Adds the signed-in reader's progress to each item of a book list. It must be
 * listed before the cache interceptor: it then runs on the way out of the cache,
 * so the list can be cached while the progress is always current.
 */
@Injectable()
export class BookListProgressInterceptor implements NestInterceptor {
	constructor(
		@Inject(I_BOOK_READING_PROGRESS_REPOSITORY)
		private readonly progressRepository: IBookReadingProgressRepository,
	) {}

	intercept(
		context: ExecutionContext,
		next: CallHandler<BookListPage>,
	): Observable<BookListPage> {
		const { user } = context
			.switchToHttp()
			.getRequest<{ user?: CurrentUserDto | null }>();
		const userId = user?.userId;
		if (!userId) return next.handle();

		return next
			.handle()
			.pipe(mergeMap((page) => this.withProgress(page, userId)));
	}

	private async withProgress(
		page: BookListPage,
		userId: string,
	): Promise<BookListPage> {
		const progress = await this.progressRepository.findByBookIds(
			userId,
			page.data.map((book) => book.id),
		);

		// Copies: the page may be the very object the cache holds.
		return {
			...page,
			data: page.data.map((book) => ({
				...book,
				readingProgress: progress.get(book.id),
			})),
		};
	}
}
