import { ClientKafka } from '@nestjs/microservices';
import { ReplyKafkaClient } from './reply-kafka.client';

describe('ReplyKafkaClient', () => {
	const producer = {};
	const missingTopic = Object.assign(new Error('missing topic'), {
		type: 'UNKNOWN_TOPIC_OR_PARTITION',
	});
	let connect: jest.SpyInstance;
	let close: jest.SpyInstance;

	beforeEach(() => {
		connect = jest.spyOn(ClientKafka.prototype, 'connect');
		close = jest.spyOn(ClientKafka.prototype, 'close').mockResolvedValue();
	});

	afterEach(() => jest.restoreAllMocks());

	// The broker creates the topic while it rejects the first subscription.
	it('connects on the first call although the reply topic does not exist yet', async () => {
		connect.mockRejectedValueOnce(missingTopic).mockResolvedValue(producer);

		await expect(new ReplyKafkaClient({}).connect()).resolves.toBe(
			producer,
		);

		expect(close).toHaveBeenCalledTimes(1);
	});

	it('starts over on the next call after a failure such as Kafka being down', async () => {
		connect
			.mockRejectedValueOnce(new Error('ECONNREFUSED'))
			.mockResolvedValue(producer);
		const client = new ReplyKafkaClient({});

		await expect(client.connect()).rejects.toThrow('ECONNREFUSED');
		await expect(client.connect()).resolves.toBe(producer);

		expect(close).toHaveBeenCalledTimes(1);
	});

	it('shares one connection between simultaneous requests', async () => {
		connect.mockResolvedValue(producer);
		const client = new ReplyKafkaClient({});

		await Promise.all([client.connect(), client.connect()]);

		expect(connect).toHaveBeenCalledTimes(1);
	});
});
