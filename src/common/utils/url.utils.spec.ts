import { replaceUrl } from './url.utils';

describe('replaceUrl', () => {
	const from = 'https://cdn.test/a.jpg?w=800&ssl=1';

	// The parsers that extract the URL decode it, but the text keeps it as written.
	it.each(['&', '&amp;', '&#38;', '&#038;', '&#x26;'])(
		'finds a URL whose & is written as %s',
		(ampersand) => {
			const written = from.replace('&', ampersand);

			expect(replaceUrl(`![a](${written})`, from, '/a.webp')).toBe(
				'![a](/a.webp)',
			);
		},
	);

	it('finds the URL of a reference written without a space', () => {
		expect(replaceUrl(`![a][r]\n\n[r]:${from}`, from, '/a.webp')).toBe(
			'![a][r]\n\n[r]:/a.webp',
		);
	});

	it.each([
		'![](https://cdn.test/a.jpg?w=800&amp;ssl=10)',
		'![](https://proxy.test/?u=https://cdn.test/a.jpg?w=800&ssl=1)',
	])(
		'leaves alone another URL that has the replaced one in it: %s',
		(text) => {
			expect(replaceUrl(text, from, '/a.webp')).toBe(text);
		},
	);
});
