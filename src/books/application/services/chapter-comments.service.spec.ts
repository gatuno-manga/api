import { ChapterCommentsPageOptionsDto } from '@books/application/dto/chapter-comments-page-options.dto';
import { I_CHAPTER_COMMENT_REPOSITORY } from '@books/application/ports/chapter-comment-repository.interface';
import { I_CHAPTER_REPOSITORY } from '@books/application/ports/chapter-repository.interface';
import { getQueueToken } from '@nestjs/bullmq';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { I_USER_REPOSITORY } from '@users/application/ports/user-repository.interface';
import { CurrentUserDto } from 'src/auth/application/dto/current-user.dto';
import { MediaUrlService } from 'src/common/services/media-url.service';
import { ChapterCommentsService } from './chapter-comments.service';
import { ChapterService } from './chapter.service';

describe('ChapterCommentsService', () => {
	let service: ChapterCommentsService;
	const user = {
		userId: 'user-1',
		maxWeightSensitiveContent: 5,
		roles: ['user'],
	} as CurrentUserDto;
	const comments = {
		countRoots: jest.fn(),
		findById: jest.fn(),
		save: jest.fn(),
		softRemove: jest.fn(),
	};
	const ensureUserCanReadChapter = jest.fn();

	beforeEach(async () => {
		jest.resetAllMocks();
		ensureUserCanReadChapter.mockRejectedValue(new ForbiddenException());
		const moduleRef = await Test.createTestingModule({
			providers: [
				ChapterCommentsService,
				{ provide: I_CHAPTER_COMMENT_REPOSITORY, useValue: comments },
				{
					provide: I_CHAPTER_REPOSITORY,
					useValue: { exists: async () => true },
				},
				{ provide: I_USER_REPOSITORY, useValue: {} },
				{
					provide: getQueueToken('text-processing-queue'),
					useValue: {},
				},
				{ provide: MediaUrlService, useValue: {} },
				{
					provide: ChapterService,
					useValue: { ensureUserCanReadChapter },
				},
			],
		}).compile();
		service = moduleRef.get(ChapterCommentsService);
	});

	it.each([
		[
			'list',
			() =>
				service.listChapterComments(
					'chapter-1',
					new ChapterCommentsPageOptionsDto(),
					user,
				),
		],
		[
			'create',
			() => service.createComment('chapter-1', { content: 'hi' }, user),
		],
		[
			'reply',
			() =>
				service.createReply(
					'chapter-1',
					'comment-1',
					{ content: 'hi' },
					user,
				),
		],
	])(
		'should refuse to %s comments on a chapter the user may not read',
		async (_action, act) => {
			await expect(act()).rejects.toBeInstanceOf(ForbiddenException);

			expect(ensureUserCanReadChapter).toHaveBeenCalledWith(
				'chapter-1',
				5,
				'user-1',
			);
			expect(comments.countRoots).not.toHaveBeenCalled();
			expect(comments.save).not.toHaveBeenCalled();
		},
	);

	it('should let users delete their own comment on a chapter they may no longer read', async () => {
		comments.findById.mockResolvedValue({
			id: 'comment-1',
			user: { id: 'user-1' },
		});

		await service.deleteComment('chapter-1', 'comment-1', user);

		expect(comments.softRemove).toHaveBeenCalled();
	});
});
