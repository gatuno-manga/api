import { Logger } from '@nestjs/common';
import { ReadingProgressService } from '@users/application/use-cases/reading-progress.service';
import {
	ReadingProgressChapterNotFoundError,
	ReadingProgressConflictError,
} from '@users/domain/errors/reading-progress.errors';
import { SaveReadingProgressDto } from '@users/infrastructure/http/dto/reading-progress.dto';
import { Socket } from 'socket.io';
import { ReadingProgressGateway } from './reading-progress.gateway';

describe('ReadingProgressGateway', () => {
	const saveProgress = jest.fn();
	const emit = jest.fn();
	const client = { data: { user: { id: 'user-1' } }, emit };
	const gateway = new ReadingProgressGateway({
		saveProgress,
	} as unknown as ReadingProgressService);
	const save = () =>
		gateway.handleProgressUpdate(
			client as unknown as Socket,
			{ chapterId: 'chapter-1' } as SaveReadingProgressDto,
		);

	let logError: jest.SpyInstance;

	beforeEach(() => {
		jest.clearAllMocks();
		logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
	});

	afterEach(() => logError.mockRestore());

	// Both are answers to the client, not faults of the server.
	it.each([
		[
			'a save on an old version',
			new ReadingProgressConflictError({ pageIndex: 8 }),
			{
				message: 'Reading progress conflict',
				progress: { pageIndex: 8 },
			},
		],
		[
			'an unknown chapter',
			new ReadingProgressChapterNotFoundError(),
			{ message: 'Chapter not found' },
		],
	])(
		'tells the client the reason of %s, without logging a fault',
		async (_, error, answer) => {
			saveProgress.mockRejectedValue(error);

			await save();

			expect(emit).toHaveBeenCalledWith('error', answer);
			expect(logError).not.toHaveBeenCalled();
		},
	);

	it('hides an unexpected error from the client and logs it', async () => {
		saveProgress.mockRejectedValue(new Error('ECONNREFUSED 10.0.0.1'));

		await save();

		expect(emit).toHaveBeenCalledWith('error', {
			message: 'Failed to save progress',
		});
		expect(logError).toHaveBeenCalledTimes(1);
	});
});
