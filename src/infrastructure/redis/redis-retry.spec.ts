import { redisRetryDelay } from './redis-retry';

describe('redisRetryDelay', () => {
	it('keeps reconnecting no matter how long Redis stays down', () => {
		const attemptsInOneDay = 43_200;

		const delay = redisRetryDelay(attemptsInOneDay);

		expect(delay).toEqual(expect.any(Number));
	});

	it('notices Redis is back within two seconds, even after a long outage', () => {
		const delays = [1, 11, 100, 43_200].map(redisRetryDelay);

		expect(Math.max(...delays)).toBeLessThanOrEqual(2000);
	});

	it('backs off between attempts instead of hammering Redis', () => {
		expect(redisRetryDelay(1)).toBeGreaterThan(0);
		expect(redisRetryDelay(5)).toBeGreaterThan(redisRetryDelay(1));
	});
});
