import { ConfigService } from '@nestjs/config';
import { validationSchema } from './app-config.schema';
import { AppConfigService } from './app-config.service';

function advertisedBroker(env: Record<string, unknown>) {
	const config = { get: (key: string) => env[key] };
	return new AppConfigService(config as unknown as ConfigService)
		.advertisedBroker;
}

describe('AppConfigService.advertisedBroker', () => {
	const compose = {
		NANOMQ_PORT: 1883,
		NANOMQ_PUBLIC_PORT: 2883,
		NANOMQ_TLS_PORT: 9884,
	};

	it('advertises the TLS port when the broker serves TLS', () => {
		const env = { ...compose, NANOMQ_TLS_ENABLED: true };

		expect(advertisedBroker(env)).toEqual({ port: 9884, tls: true });
	});

	it('advertises the public plain port, not the internal one, without TLS', () => {
		const env = { ...compose, NANOMQ_TLS_ENABLED: false };

		expect(advertisedBroker(env)).toEqual({ port: 2883, tls: false });
	});

	it('advertises NANOMQ_PORT without TLS outside Compose', () => {
		expect(advertisedBroker({ NANOMQ_PORT: 1999 })).toEqual({
			port: 1999,
			tls: false,
		});
	});

	it('advertises no broker when the advertised port is 0', () => {
		const env = { ...compose, NANOMQ_ADVERTISED_PORT: 0 };

		expect(advertisedBroker(env)).toBeUndefined();
	});

	it.each([
		[
			'a TLS override',
			{ NANOMQ_ADVERTISED_PORT: 0, NANOMQ_ADVERTISED_TLS: true },
		],
		['a public port of 0', { NANOMQ_PUBLIC_PORT: 0 }],
		['a TLS port of 0', { NANOMQ_TLS_PORT: 0, NANOMQ_TLS_ENABLED: true }],
	])('never advertises port 0, with %s', (_, changes) => {
		expect(advertisedBroker({ ...compose, ...changes })).toBeUndefined();
	});

	it('keeps the TLS flag of the broker when only the port is overridden', () => {
		const env = {
			...compose,
			NANOMQ_TLS_ENABLED: true,
			NANOMQ_ADVERTISED_PORT: 1883,
		};

		expect(advertisedBroker(env)).toEqual({ port: 1883, tls: true });
	});

	it('lets the operator override port and TLS, as behind a proxy', () => {
		const env = {
			...compose,
			NANOMQ_TLS_ENABLED: false,
			NANOMQ_ADVERTISED_PORT: 443,
			NANOMQ_ADVERTISED_TLS: true,
		};

		expect(advertisedBroker(env)).toEqual({ port: 443, tls: true });
	});

	it('picks the port that matches an overridden TLS flag', () => {
		const env = {
			...compose,
			NANOMQ_TLS_ENABLED: true,
			NANOMQ_ADVERTISED_TLS: false,
		};

		expect(advertisedBroker(env)).toEqual({ port: 2883, tls: false });
	});

	it('ignores overrides that Compose passes as empty text', () => {
		const env = {
			...compose,
			NANOMQ_TLS_ENABLED: true,
			NANOMQ_ADVERTISED_PORT: '',
			NANOMQ_ADVERTISED_TLS: '',
		};

		expect(advertisedBroker(env)).toEqual({ port: 9884, tls: true });
	});

	it('accepts empty overrides at startup and converts port 0', () => {
		const keys = ['NANOMQ_ADVERTISED_PORT', 'NANOMQ_ADVERTISED_TLS'];
		const [port, tls] = keys.map((key) => validationSchema.extract(key));

		expect(port.validate('')).toEqual({ value: undefined });
		expect(tls.validate('')).toEqual({ value: undefined });
		expect(port.validate('0')).toEqual({ value: 0 });
	});
});
