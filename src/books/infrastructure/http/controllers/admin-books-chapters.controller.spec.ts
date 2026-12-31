import { JwtAuthGuard } from '@auth/infrastructure/framework/jwt-auth.guard';
import { BookDeletionService } from '@books/application/services/book-deletion.service';
import { BookUploadService } from '@books/application/services/book-upload.service';
import { BooksService } from '@books/application/services/books.service';
import { ChapterManagementService } from '@books/application/services/chapter-management.service';
import { BooksModule } from '@books/books.module';
import { EmptyChapterTextException } from '@books/domain/exceptions/empty-chapter-text.exception';
import { BookUpdateScheduler } from '@books/infrastructure/jobs/book-update.scheduler';
import { INestApplication } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PermissionsGuard } from '@users/application/services/permissions.guard';
import { configureValidationPipe } from 'src/infrastructure/http/config/validation-pipe.config';
import request from 'supertest';
import { AdminBooksController } from './admin-books.controller';

jest.mock('p-limit', () => () => (task: () => unknown) => task());

const moduleFilters = Reflect.getMetadata(
	MODULE_METADATA.PROVIDERS,
	BooksModule,
).filter(({ provide }: { provide?: unknown }) => provide === APP_FILTER);

describe('AdminBooksController chapters (HTTP)', () => {
	let app: INestApplication;
	const booksService = { updateChapter: jest.fn() };

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			controllers: [AdminBooksController],
			providers: [
				...moduleFilters,
				{ provide: BooksService, useValue: booksService },
				{ provide: BookUploadService, useValue: {} },
				{ provide: BookDeletionService, useValue: {} },
				{ provide: ChapterManagementService, useValue: {} },
				{ provide: BookUpdateScheduler, useValue: {} },
			],
		})
			.overrideGuard(JwtAuthGuard)
			.useValue({ canActivate: () => true })
			.overrideGuard(PermissionsGuard)
			.useValue({ canActivate: () => true })
			.compile();

		app = moduleRef.createNestApplication();
		configureValidationPipe(app);
		await app.init();
	});

	afterAll(() => app.close());

	beforeEach(() => jest.resetAllMocks());

	const controllerPath = Reflect.getMetadata('path', AdminBooksController);
	const patchChapters = (body: object) =>
		request(app.getHttpServer())
			.patch(`/${controllerPath}/book-1/chapters`)
			.send(body);

	// MySQL stores any of them as `html`, past the check that sanitizes it.
	it.each([
		['another case', { format: 'HTML' }],
		['the position in the enum', { format: 2 }],
		['another case, with a text', { format: 'HTML', content: '<p>A</p>' }],
	])('refuses a format given as %s', async (_, change) => {
		await patchChapters([{ index: 1, ...change }]).expect(400);

		expect(booksService.updateChapter).not.toHaveBeenCalled();
	});

	it('accepts the change of the text, the format or the title', async () => {
		const chapters = [
			{ index: 1, content: '<p>A</p>', format: 'html' },
			{ index: 2, format: 'plain' },
			{ index: 3, title: 'Fim' },
		];

		await patchChapters(chapters).expect(200);

		expect(booksService.updateChapter).toHaveBeenCalledWith(
			'book-1',
			chapters,
		);
	});

	it('answers 400 when nothing is left of the text', async () => {
		booksService.updateChapter.mockRejectedValue(
			new EmptyChapterTextException(),
		);

		await patchChapters([
			{ index: 1, content: '<script>1</script>', format: 'html' },
		]).expect(400);
	});
});
