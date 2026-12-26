import { InvalidBookListCursorException } from '@books/domain/exceptions/invalid-book-list-cursor.exception';
import { ChapterPosition } from '@books/domain/types/criteria.types';
import { OrderDirection } from 'src/common/enum/order-direction.enum';
import { decodeCursorPayload } from 'src/common/pagination/cursor.utils';

/** What a chapter list cursor must agree with to continue a request. */
export type ChapterListRequest = {
	order: OrderDirection;
	/** `null` lists every language. */
	languageCode: string | null;
};

type CursorPayload = {
	order?: unknown;
	languageFilter?: unknown;
	index?: unknown;
	languageCode?: unknown;
	id?: unknown;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function resolveChapterListRequest(options: {
	order?: OrderDirection;
	languageCode?: string;
}): ChapterListRequest {
	const { languageCode } = options;
	return {
		order: options.order || OrderDirection.ASC,
		languageCode:
			languageCode && languageCode !== 'all' ? languageCode : null,
	};
}

/** base64url, so a cursor survives a query string that was not URL-encoded. */
export function encodeChapterCursor(
	request: ChapterListRequest,
	position: ChapterPosition,
): string {
	const payload = {
		order: request.order,
		languageFilter: request.languageCode,
		index: position.index,
		languageCode: position.languageCode,
		id: position.id,
	};
	return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/**
 * The position the request continues after, or `null` on the first page.
 *
 * @throws InvalidBookListCursorException when the cursor cannot continue the request
 */
export function decodeChapterCursor(
	cursor: string | undefined,
	request: ChapterListRequest,
): ChapterPosition | null {
	if (!cursor) return null;

	const payload = decodeCursorPayload<CursorPayload>(cursor);
	if (!payload) throw new InvalidBookListCursorException('malformed cursor');
	ensureIssuedFor(payload, request);
	return positionOf(payload);
}

function ensureIssuedFor(
	payload: CursorPayload,
	request: ChapterListRequest,
): void {
	const sameRequest =
		payload.order === request.order &&
		payload.languageFilter === request.languageCode;
	if (!sameRequest) {
		throw new InvalidBookListCursorException(
			'the cursor was issued for another order or languageCode',
		);
	}
}

function positionOf(payload: CursorPayload): ChapterPosition {
	const { index, languageCode, id } = payload;
	if (typeof index !== 'number' || !Number.isFinite(index)) {
		throw new InvalidBookListCursorException('malformed index');
	}
	if (typeof languageCode !== 'string') {
		throw new InvalidBookListCursorException('malformed languageCode');
	}
	if (typeof id !== 'string' || !UUID.test(id)) {
		throw new InvalidBookListCursorException('malformed id');
	}
	return { index, languageCode, id };
}
