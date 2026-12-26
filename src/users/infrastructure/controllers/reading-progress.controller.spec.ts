import { ConflictException, NotFoundException } from '@nestjs/common';
import {
	ReadingProgressChapterNotFoundError,
	ReadingProgressConflictError,
} from '@users/domain/errors/reading-progress.errors';
import { ReadingProgressController } from './reading-progress.controller';

describe('ReadingProgressController', () => {
	const user = { userId: 'user-1' } as never;
	const service = { saveProgress: jest.fn() };
	const controller = new ReadingProgressController(service as never);
	const save = () => controller.saveProgress(user, {} as never);

	it('answers 409 with the server row when the save is stale', async () => {
		const serverRow = { pageIndex: 8 };
		service.saveProgress.mockRejectedValue(
			new ReadingProgressConflictError(serverRow),
		);

		const error = await save().catch((caught) => caught);

		expect(error).toBeInstanceOf(ConflictException);
		expect(error.getResponse()).toMatchObject({ data: serverRow });
	});

	it('answers 404 for an unknown chapter', async () => {
		service.saveProgress.mockRejectedValue(
			new ReadingProgressChapterNotFoundError(),
		);

		await expect(save()).rejects.toThrow(NotFoundException);
	});
});
