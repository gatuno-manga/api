import { BookRequest } from '@/book-requests/domain/entities/book-request';
import { Logger } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { BookRequestsNotifier } from './book-requests.notifier';

describe('BookRequestsNotifier', () => {
	const request = {
		header: {
			identity: { id: 'request-1', userId: 'reader-1' },
			timing: { createdAt: new Date() },
		},
		body: {
			proposition: { info: { title: 'Title', url: 'https://source' } },
			outcome: { resolution: { rejectionMessage: null } },
		},
	} as unknown as BookRequest;

	const mqttClient = { emit: jest.fn() };
	const webPushService = { notifyUser: jest.fn() };
	const adminsQuery = {
		innerJoin: jest.fn().mockReturnThis(),
		select: jest.fn().mockReturnThis(),
		getMany: jest.fn().mockResolvedValue([{ id: 'admin-1' }]),
	};
	const notifier = new BookRequestsNotifier(
		mqttClient as never,
		webPushService as never,
		{ manager: { createQueryBuilder: () => adminsQuery } } as never,
		{
			webPush: {
				bookRequestsUrl: '/configured-requests',
				adminBookRequestsUrl: '/configured-admin-requests',
			},
		} as never,
	);

	beforeEach(() => {
		mqttClient.emit.mockReset().mockReturnValue(of(undefined));
		webPushService.notifyUser.mockReset();
	});

	afterEach(() => jest.restoreAllMocks());

	it('should link the new request push to the page where admins answer it', async () => {
		await notifier.handleRequestCreated(request);

		expect(webPushService.notifyUser).toHaveBeenCalledWith(
			'admin-1',
			expect.objectContaining({ url: '/configured-admin-requests' }),
		);
	});

	it.each(['handleRequestApproved', 'handleRequestRejected'] as const)(
		'should link the answer push to the page with the requests of the reader (%s)',
		(handler) => {
			notifier[handler](request);

			expect(webPushService.notifyUser).toHaveBeenCalledWith(
				'reader-1',
				expect.objectContaining({ url: '/configured-requests' }),
			);
		},
	);

	it('should log a publish the broker did not receive', () => {
		const logError = jest.spyOn(Logger.prototype, 'error');
		mqttClient.emit.mockReturnValue(
			throwError(() => new Error('Not authorized')),
		);

		notifier.handleRequestApproved(request);

		expect(logError).toHaveBeenCalledWith(
			'Failed to publish to users/reader-1/notifications: Not authorized',
		);
	});
});
