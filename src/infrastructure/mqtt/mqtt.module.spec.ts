import { EventEmitter, once } from 'node:events';
import { AddressInfo, Server, Socket, createServer } from 'node:net';
import { ConfigModule } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { Test, TestingModule } from '@nestjs/testing';
import { firstValueFrom } from 'rxjs';
import { MqttModule } from './mqtt.module';

const CONNECT_PACKET_TYPE = 1;
const CONNECTION_ACCEPTED = 0;
const NOT_AUTHORIZED = 5;

class FakeBroker extends EventEmitter {
	isAuthAvailable = false;
	private readonly sockets = new Set<Socket>();
	private readonly server: Server = createServer((socket) => {
		this.sockets.add(socket);
		socket.on('error', () => undefined);
		socket.on('data', (data) => this.answerConnect(socket, data));
	});

	async listen(): Promise<number> {
		await new Promise<void>((resolve) =>
			this.server.listen(0, '127.0.0.1', resolve),
		);
		return (this.server.address() as AddressInfo).port;
	}

	dropConnections() {
		for (const socket of this.sockets) socket.destroy();
		this.sockets.clear();
	}

	async close() {
		this.dropConnections();
		await new Promise((resolve) => this.server.close(resolve));
	}

	private answerConnect(socket: Socket, data: Buffer) {
		if (data[0] >> 4 !== CONNECT_PACKET_TYPE) return;
		const returnCode = this.isAuthAvailable
			? CONNECTION_ACCEPTED
			: NOT_AUTHORIZED;
		socket.write(Buffer.from([0x20, 0x02, 0x00, returnCode]));
		if (returnCode === NOT_AUTHORIZED) this.emit('refused');
	}
}

describe('MqttModule', () => {
	let module: TestingModule;
	let broker: FakeBroker;
	let mqttClient: ClientProxy;

	const publish = () =>
		firstValueFrom(mqttClient.emit('books/events/admin', { id: 1 })).then(
			() => 'published',
		);

	const publishUntilAccepted = async () => {
		const deadline = Date.now() + 4000;
		while (Date.now() < deadline) {
			const result = await publish().catch(() => 'refused');
			if (result === 'published') return result;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		return 'refused';
	};

	beforeEach(async () => {
		broker = new FakeBroker();
		const port = await broker.listen();
		module = await Test.createTestingModule({
			imports: [
				ConfigModule.forRoot({
					isGlobal: true,
					load: [
						() => ({
							NANOMQ_HOST: '127.0.0.1',
							NANOMQ_PORT: port,
						}),
					],
				}),
				MqttModule,
			],
		}).compile();
		mqttClient = module.get('MQTT_CLIENT');
	});

	afterEach(async () => {
		broker.dropConnections();
		await mqttClient.close();
		await broker.close();
	});

	it('should be defined', () => {
		const mqttModule = module.get<MqttModule>(MqttModule);
		expect(mqttModule).toBeDefined();
	});

	it('should provide MQTT_CLIENT', () => {
		expect(mqttClient).toBeDefined();
	});

	it('should publish again once the broker can authenticate, after being refused at startup', async () => {
		await expect(publish()).rejects.toThrow('Not authorized');

		broker.isAuthAvailable = true;

		await expect(publishUntilAccepted()).resolves.toBe('published');
	});

	it('should publish again once the broker can authenticate, after being refused on a reconnection', async () => {
		broker.isAuthAvailable = true;
		await expect(publish()).resolves.toBe('published');

		broker.isAuthAvailable = false;
		const reconnectionRefused = once(broker, 'refused');
		broker.dropConnections();
		await reconnectionRefused;
		await expect(publish()).rejects.toBeDefined();

		broker.isAuthAvailable = true;

		await expect(publishUntilAccepted()).resolves.toBe('published');
	});
});
