import { ChapterService } from '@books/application/services/chapter.service';
import { CacheModule } from '@nestjs/cache-manager';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from 'src/auth/infrastructure/framework/jwt-auth.guard';
import { OptionalAuthGuard } from 'src/auth/infrastructure/framework/optional-auth.guard';
import { UserAwareCacheInterceptor } from 'src/common/interceptors/user-aware-cache.interceptor';
import { UserPermissionsService } from 'src/users/application/services/user-permissions.service';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import request from 'supertest';
import { ChapterController } from './chapter.controller';

describe('ChapterController', () => {
	let app: INestApplication;
	const chapterService = {
		getChapter: jest.fn(),
		getChaptersBatch: jest.fn(),
	};
	const userPermissionsService = {
		getPermissions: jest.fn(),
		getGuestPermissions: jest.fn(),
	};

	// Signs the request in as the user named by the x-user header.
	const signInByHeader = {
		canActivate: (context: ExecutionContext) => {
			const incoming = context.switchToHttp().getRequest();
			const userId = incoming.headers['x-user'];
			if (userId) {
				incoming.user = { userId, maxWeightSensitiveContent: 18 };
			}
			return true;
		},
	};

	const readings = {
		'GET /chapters/:id': () =>
			request(app.getHttpServer()).get('/chapters/chapter-1'),
		'POST /chapters/batch/data': () =>
			request(app.getHttpServer())
				.post('/chapters/batch/data')
				.send(['chapter-1']),
	};

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [CacheModule.register({ isGlobal: true })],
			controllers: [ChapterController],
			providers: [
				UserAwareCacheInterceptor,
				{ provide: ChapterService, useValue: chapterService },
				{
					provide: UserPermissionsService,
					useValue: userPermissionsService,
				},
			],
		})
			.overrideGuard(JwtAuthGuard)
			.useValue(signInByHeader)
			.overrideGuard(OptionalAuthGuard)
			.useValue(signInByHeader)
			.compile();

		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		jest.clearAllMocks();
		chapterService.getChapter.mockResolvedValue({ id: 'chapter-1' });
		chapterService.getChaptersBatch.mockResolvedValue([
			{ id: 'chapter-1' },
		]);
		userPermissionsService.getPermissions.mockResolvedValue([]);
		userPermissionsService.getGuestPermissions.mockResolvedValue([]);
	});

	describe.each(Object.entries(readings))('%s', (_route, readChapter) => {
		it('should refuse a visitor when guests may not view chapters', async () => {
			await readChapter().expect(403);

			expect(chapterService.getChapter).not.toHaveBeenCalled();
			expect(chapterService.getChaptersBatch).not.toHaveBeenCalled();
		});

		it('should serve a visitor while guests may view chapters', async () => {
			userPermissionsService.getGuestPermissions.mockResolvedValue([
				PermissionsEnum.CHAPTERS_VIEW,
			]);

			const { status } = await readChapter();

			expect(status).toBeLessThan(300);
		});

		it('should judge a signed-in user by their own permissions, not by those of guests', async () => {
			userPermissionsService.getGuestPermissions.mockResolvedValue([
				PermissionsEnum.CHAPTERS_VIEW,
			]);

			await readChapter().set('x-user', 'user-1').expect(403);

			expect(userPermissionsService.getPermissions).toHaveBeenCalledWith(
				'user-1',
			);
		});
	});

	it('should read chapters as the signed-in user, whose limit decides what they may open', async () => {
		userPermissionsService.getPermissions.mockResolvedValue([
			PermissionsEnum.CHAPTERS_VIEW,
		]);

		for (const readChapter of Object.values(readings)) {
			await readChapter().set('x-user', 'user-1');
		}

		expect(chapterService.getChapter).toHaveBeenCalledWith(
			'chapter-1',
			18,
			'user-1',
		);
		expect(chapterService.getChaptersBatch).toHaveBeenCalledWith(
			['chapter-1'],
			18,
			'user-1',
		);
	});
});
