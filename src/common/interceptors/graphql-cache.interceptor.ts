import { Injectable } from '@nestjs/common';
import { UserAwareCacheInterceptor } from './user-aware-cache.interceptor';

/**
 * Caches a GraphQL query. The base interceptor writes the `X-Cache` header on
 * what in GraphQL are the query arguments; that throws, and it answers without
 * the cache. Dates come back from the cache as strings.
 */
@Injectable()
export class GraphQLCacheInterceptor extends UserAwareCacheInterceptor {
	protected setHeadersWhenHttp(): void {}
}
