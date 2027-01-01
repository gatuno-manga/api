import { AppConfigService } from '@/infrastructure/app-config/app-config.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as webpush from 'web-push';
import { WebPushSubscription } from '../database/entities/web-push-subscription.entity';
import { WebPushService } from './web-push.service';

jest.mock('web-push', () => ({
	...jest.requireActual('web-push'),
	sendNotification: jest.fn(),
}));

const sendNotification = jest.mocked(webpush.sendNotification);

const pushServiceError = (statusCode: number) =>
	new webpush.WebPushError('refused', statusCode, {}, '', 'https://push');

describe('WebPushService', () => {
	let service: WebPushService;
	const repository = { find: jest.fn(), delete: jest.fn() };

	const sentPayload = () =>
		JSON.parse(sendNotification.mock.calls[0][1] as string);

	beforeEach(async () => {
		jest.resetAllMocks();
		repository.find.mockResolvedValue([
			{ id: 'sub-1', endpoint: 'https://push', p256dh: 'p', auth: 'a' },
		]);

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				WebPushService,
				{
					provide: AppConfigService,
					useValue: {
						webPush: {
							defaultIcon: '/icon.png',
							defaultBadge: '/badge.png',
						},
					},
				},
				{
					provide: getRepositoryToken(WebPushSubscription),
					useValue: repository,
				},
			],
		}).compile();
		service = module.get(WebPushService);
	});

	it('should wrap the payload in "notification", the only key ngsw-worker.js displays', async () => {
		await service.notifyUser('user-1', {
			title: 'Title',
			body: 'Body',
			image: 'https://cdn/cover.webp',
		});

		expect(sentPayload()).toEqual({
			notification: {
				title: 'Title',
				body: 'Body',
				image: 'https://cdn/cover.webp',
				icon: '/icon.png',
				badge: '/badge.png',
				vibrate: [100, 50, 100],
				data: {},
			},
		});
	});

	it('should tell ngsw-worker.js to open the url when the notification is clicked', async () => {
		await service.notifyUser('user-1', {
			title: 'Title',
			body: 'Body',
			url: '/books/book-1',
			data: { bookId: 'book-1' },
		});

		expect(sentPayload().notification.data).toEqual({
			url: '/books/book-1',
			bookId: 'book-1',
			onActionClick: {
				default: {
					operation: 'navigateLastFocusedOrOpen',
					url: '/books/book-1',
				},
			},
		});
	});

	it.each([404, 410])(
		'should delete the subscription when the push service answers %i',
		async (statusCode) => {
			sendNotification.mockRejectedValue(pushServiceError(statusCode));

			await service.notifyUser('user-1', { title: 'T', body: 'B' });

			expect(repository.delete).toHaveBeenCalledWith('sub-1');
		},
	);

	it.each([
		['the push service is failing', pushServiceError(500)],
		['the network is failing', new Error('ECONNRESET')],
	])('should keep the subscription when %s', async (_reason, error) => {
		sendNotification.mockRejectedValue(error);

		await service.notifyUser('user-1', { title: 'T', body: 'B' });

		expect(repository.delete).not.toHaveBeenCalled();
	});
});
