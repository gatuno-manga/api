import { InvalidBookListCursorException } from '@books/domain/exceptions/invalid-book-list-cursor.exception';
import { OrderDirection } from 'src/common/enum/order-direction.enum';
import {
	decodeChapterCursor,
	encodeChapterCursor,
	resolveChapterListRequest,
} from './chapter-list-cursor';

describe('chapter list cursor', () => {
	const request = resolveChapterListRequest({});
	const position = {
		index: 100.5,
		languageCode: 'en',
		id: '550e8400-e29b-41d4-a716-446655440000',
	};
	const encode = (payload: unknown) =>
		Buffer.from(JSON.stringify(payload)).toString('base64url');

	it('should start on the first page without a cursor', () => {
		expect(decodeChapterCursor(undefined, request)).toBeNull();
	});

	it('should continue after the position it was issued for', () => {
		const cursor = encodeChapterCursor(request, position);

		expect(decodeChapterCursor(cursor, request)).toEqual(position);
	});

	it('should treat an omitted languageCode and "all" as one filter', () => {
		const cursor = encodeChapterCursor(request, position);
		const all = resolveChapterListRequest({ languageCode: 'all' });

		expect(decodeChapterCursor(cursor, all)).toEqual(position);
	});

	it.each([
		['order', { order: OrderDirection.DESC }],
		['languageCode', { languageCode: 'en' }],
	])('should reject a cursor issued for another %s', (_field, options) => {
		const cursor = encodeChapterCursor(request, position);
		const other = resolveChapterListRequest(options);

		expect(() => decodeChapterCursor(cursor, other)).toThrow(
			InvalidBookListCursorException,
		);
	});

	const valid = { order: 'ASC', languageFilter: null, ...position };

	it.each([
		['unreadable text', '%not-a-cursor%'],
		['the old index-only form', Buffer.from('100').toString('base64')],
		['a text index', encode({ ...valid, index: '1' })],
		['a missing languageCode', encode({ ...valid, languageCode: null })],
		['a malformed id', encode({ ...valid, id: 'abc' })],
	])('should reject %s', (_case, cursor) => {
		expect(() => decodeChapterCursor(cursor, request)).toThrow(
			InvalidBookListCursorException,
		);
	});
});
