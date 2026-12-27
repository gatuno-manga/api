import { AppConfigService } from '@app-config/app-config.service';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import { MqttAuthController } from './mqtt-auth.controller';

describe('MqttAuthController', () => {
	const userId = '0190f5d2-0000-7000-8000-000000000001';
	const otherUserId = '0190f5d2-0000-7000-8000-000000000002';
	const jwt = {
		accessSecret: 'test-access-secret',
		issuer: 'gatuno-auth',
		audience: 'gatuno-api',
	};

	let controller: MqttAuthController;
	let accessToken: string;

	beforeEach(async () => {
		const module: TestingModule = await Test.createTestingModule({
			imports: [JwtModule.register({})],
			controllers: [MqttAuthController],
			providers: [
				{ provide: ConfigService, useValue: {} },
				{ provide: AppConfigService, useValue: { jwt } },
			],
		}).compile();

		controller = module.get(MqttAuthController);
		accessToken = module.get(JwtService).sign(
			{ sub: userId },
			{
				secret: jwt.accessSecret,
				issuer: jwt.issuer,
				audience: jwt.audience,
			},
		);
	});

	describe('connect', () => {
		it.each([
			['jwt', 'jwt'],
			['the user id', userId],
		])(
			'accepts %s as username and hands the token user id to the broker',
			async (_label, username) => {
				const result = await controller.authenticateConnection({
					clientid: 'client',
					username,
					password: accessToken,
				});

				expect(result).toEqual({
					result: 'allow',
					is_superuser: false,
					client_attrs: { userId },
				});
			},
		);

		it.each([
			['another user id', otherUserId],
			['no username', undefined],
		])('denies a valid token sent with %s', async (_label, username) => {
			const result = await controller.authenticateConnection({
				clientid: 'client',
				username,
				password: accessToken,
			});

			expect(result).toEqual({ result: 'deny' });
		});

		it('accepts an internal service that sends the service credential', async () => {
			const result = await controller.authenticateConnection({
				clientid: 'service',
				username: 'internal-system',
				password: jwt.accessSecret,
			});

			expect(result).toEqual({ result: 'allow', is_superuser: true });
		});

		it('denies an internal service that sends another credential', async () => {
			const result = await controller.authenticateConnection({
				clientid: 'service',
				username: 'internal-system',
				password: accessToken,
			});

			expect(result).toEqual({ result: 'deny' });
		});

		it('denies the username jwt when the token is not valid', async () => {
			const result = await controller.authenticateConnection({
				clientid: 'client',
				username: 'jwt',
				password: 'not-a-token',
			});

			expect(result).toEqual({ result: 'deny' });
		});

		it('rejects the username jwt without a password', async () => {
			const connection = controller.authenticateConnection({
				clientid: 'client',
				username: 'jwt',
			});

			await expect(connection).rejects.toBeInstanceOf(
				UnauthorizedException,
			);
		});
	});

	describe('acl', () => {
		const topicOf = (id: string) => `users/${id}/reading-progress`;

		it.each([
			['jwt with the stored user id', 'jwt', userId],
			['the user id with the stored user id', userId, userId],
			['the user id when the broker stored none', userId, ''],
		])(
			'lets %s subscribe to its own topics only',
			async (_label, username, storedUserId) => {
				const request = {
					clientid: 'client',
					username,
					userId: storedUserId,
					access: 'subscribe',
				};

				const own = await controller.authorizeAcl({
					...request,
					topic: topicOf(userId),
				});
				const other = await controller.authorizeAcl({
					...request,
					topic: topicOf(otherUserId),
				});

				expect(own).toEqual({ result: 'allow' });
				expect(other).toEqual({ result: 'deny' });
			},
		);

		it.each([topicOf('jwt'), 'books/events/book/1'])(
			'denies jwt on %s when the broker stored no user id',
			async (topic) => {
				const result = await controller.authorizeAcl({
					clientid: 'client',
					username: 'jwt',
					userId: '',
					access: 'subscribe',
					topic,
				});

				expect(result).toEqual({ result: 'deny' });
			},
		);

		it('never lets a client publish', async () => {
			const result = await controller.authorizeAcl({
				clientid: 'client',
				username: 'jwt',
				userId,
				access: 'publish',
				topic: topicOf(userId),
			});

			expect(result).toEqual({ result: 'deny' });
		});
	});
});
