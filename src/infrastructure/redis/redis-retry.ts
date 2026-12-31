const RETRY_STEP_MS = 50;
const MAX_RETRY_DELAY_MS = 2000;

/**
 * ioredis closes the client for good once `retryStrategy` returns null, and the API
 * would stay up without Redis until someone restarts it. So this never gives up.
 */
export function redisRetryDelay(attempt: number): number {
	return Math.min(attempt * RETRY_STEP_MS, MAX_RETRY_DELAY_MS);
}
