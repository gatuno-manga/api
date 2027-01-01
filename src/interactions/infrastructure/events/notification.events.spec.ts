import { NotificationEvents } from './notification.events';

describe('NotificationEvents', () => {
	it('should link the new chapters push to the book page of the website', async () => {
		const bookId = '0b0e7f0e-3c55-4d0e-9a53-0f4f6c1f7a11';
		const webPushService = { notifyUser: jest.fn() };
		const subscription = {
			toSnapshot: () => ({ userId: 'user-1', bookId }),
		};
		const events = new NotificationEvents(
			{
				findByBook: jest.fn().mockResolvedValue([subscription]),
			} as never,
			{ findById: jest.fn().mockResolvedValue(null) } as never,
			{ emit: jest.fn() } as never,
			webPushService as never,
			{ resolveUrl: jest.fn() } as never,
		);

		await events.handleNewChapters({
			bookId,
			newChaptersCount: 1,
			chapters: [],
		});

		expect(webPushService.notifyUser).toHaveBeenCalledWith(
			'user-1',
			expect.objectContaining({ url: `/books/${bookId}` }),
		);
	});
});
