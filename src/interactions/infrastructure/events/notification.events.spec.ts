import { Logger } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { NotificationEvents } from './notification.events';

describe('NotificationEvents', () => {
	const bookId = '0b0e7f0e-3c55-4d0e-9a53-0f4f6c1f7a11';
	const newChapters = { bookId, newChaptersCount: 1, chapters: [] };
	const subscription = { toSnapshot: () => ({ userId: 'user-1', bookId }) };
	const mqttClient = { emit: jest.fn() };
	const webPushService = { notifyUser: jest.fn() };
	const events = new NotificationEvents(
		{ findByBook: jest.fn().mockResolvedValue([subscription]) } as never,
		{ findById: jest.fn().mockResolvedValue(null) } as never,
		mqttClient as never,
		webPushService as never,
		{ resolveUrl: jest.fn() } as never,
	);

	beforeEach(() => {
		mqttClient.emit.mockReset().mockReturnValue(of(undefined));
		webPushService.notifyUser.mockReset();
	});

	afterEach(() => jest.restoreAllMocks());

	it('should link the new chapters push to the book page of the website', async () => {
		await events.handleNewChapters(newChapters);

		expect(webPushService.notifyUser).toHaveBeenCalledWith(
			'user-1',
			expect.objectContaining({ url: `/books/${bookId}` }),
		);
	});

	it('should log a publish the broker did not receive and still send the push', async () => {
		const logError = jest.spyOn(Logger.prototype, 'error');
		mqttClient.emit.mockReturnValue(
			throwError(() => new Error('Not authorized')),
		);

		await events.handleNewChapters(newChapters);

		expect(logError).toHaveBeenCalledWith(
			'Failed to publish to users/user-1/notifications: Not authorized',
		);
		expect(webPushService.notifyUser).toHaveBeenCalled();
	});
});
