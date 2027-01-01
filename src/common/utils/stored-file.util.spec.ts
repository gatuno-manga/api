import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { locateStoredFile } from './stored-file.util';

const { BOOKS, USERS, PROCESSING } = StorageBucket;

describe('locateStoredFile', () => {
	it.each([
		['ab/1.webp', BOOKS, BOOKS, 'ab/1.webp'],
		['books/ab/1.webp', BOOKS, BOOKS, 'ab/1.webp'],
		['/data/capas/ab/1.webp', BOOKS, BOOKS, 'ab/1.webp'],
		['/api/data/users/ab/1.webp', USERS, USERS, 'ab/1.webp'],
		['processing/ab/1.jpg', BOOKS, PROCESSING, 'ab/1.jpg'],
	])('finds %s of %s in the bucket %s', (path, bucket, found, key) => {
		expect(locateStoredFile(path, bucket)).toEqual({ bucket: found, key });
	});

	it.each([null, '', 'https://example.com/1.webp'])(
		'answers null for %s, which the storage does not hold',
		(path) => {
			expect(locateStoredFile(path, BOOKS)).toBeNull();
		},
	);
});
