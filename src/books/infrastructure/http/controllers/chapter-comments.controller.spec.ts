import { ChapterCommentsService } from '@books/application/services/chapter-comments.service';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from 'src/auth/infrastructure/framework/jwt-auth.guard';
import { OptionalAuthGuard } from 'src/auth/infrastructure/framework/optional-auth.guard';
import { UserPermissionsService } from 'src/users/application/services/user-permissions.service';
import { PermissionsEnum } from 'src/users/domain/enums/permissions.enum';
import request from 'supertest';
import { ChapterCommentsController } from './chapter-comments.controller';

describe('ChapterCommentsController', () => {
	let app: INestApplication;
	const user = { userId: 'user-1' };
	const service = {
		createComment: jest.fn(),
		createReply: jest.fn(),
		updateComment: jest.fn(),
		deleteComment: jest.fn(),
	};
	const userPermissionsService = {
		getPermissions: jest.fn(),
		getGuestPermissions: jest.fn(),
	};
	const signIn = {
		canActivate: (context: ExecutionContext) => {
			context.switchToHttp().getRequest().user = user;
			return true;
		},
	};

	const comments = '/chapters/0190a0a0-0000-7000-8000-000000000001/comments';
	const comment = `${comments}/0190a0a0-0000-7000-8000-000000000002`;
	const { CHAPTER_COMMENTS_CREATE, CHAPTER_COMMENTS_MANAGE_OWN } =
		PermissionsEnum;
	const http = () => request(app.getHttpServer());
	const writes: [
		keyof typeof service,
		PermissionsEnum,
		() => request.Test,
	][] = [
		[
			'createComment',
			CHAPTER_COMMENTS_CREATE,
			() => http().post(comments).send({ content: 'hi' }),
		],
		[
			'createReply',
			CHAPTER_COMMENTS_CREATE,
			() => http().post(`${comment}/replies`).send({ content: 'hi' }),
		],
		[
			'updateComment',
			CHAPTER_COMMENTS_MANAGE_OWN,
			() => http().patch(comment).send({ content: 'hi' }),
		],
		[
			'deleteComment',
			CHAPTER_COMMENTS_MANAGE_OWN,
			() => http().delete(comment),
		],
	];

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			controllers: [ChapterCommentsController],
			providers: [
				{ provide: ChapterCommentsService, useValue: service },
				{
					provide: UserPermissionsService,
					useValue: userPermissionsService,
				},
			],
		})
			.overrideGuard(JwtAuthGuard)
			.useValue(signIn)
			.overrideGuard(OptionalAuthGuard)
			.useValue(signIn)
			.compile();
		app = moduleRef.createNestApplication();
		await app.init();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		jest.resetAllMocks();
		userPermissionsService.getGuestPermissions.mockResolvedValue([]);
	});

	describe.each(writes)('%s', (method, permission, write) => {
		it('should serve a user with the permission, which guests never have', async () => {
			userPermissionsService.getPermissions.mockResolvedValue([
				permission,
			]);

			const { status } = await write();

			expect(status).toBeLessThan(300);
			expect(service[method].mock.calls[0]).toContain(user);
		});

		it('should refuse a user without the permission', async () => {
			userPermissionsService.getPermissions.mockResolvedValue([
				PermissionsEnum.CHAPTER_COMMENTS_VIEW,
			]);

			await write().expect(403);

			expect(service[method]).not.toHaveBeenCalled();
		});
	});
});
