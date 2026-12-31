import { toWebsiteHost } from './url.utils';

describe('toWebsiteHost', () => {
	// Books and chapters look their website up by the host of their URL.
	it.each([
		['example.com', 'example.com'],
		['https://example.com', 'example.com'],
		['https://www.Example.com/manga?page=1', 'example.com'],
		['http://example.com:8080/', 'example.com'],
		[' example.com ', 'example.com'],
	])('registers %s as %s', (value, host) => {
		expect(toWebsiteHost(value)).toBe(host);
	});

	it('leaves an invalid address for the validation to reject', () => {
		expect(toWebsiteHost('not a host')).toBe('not a host');
	});
});
