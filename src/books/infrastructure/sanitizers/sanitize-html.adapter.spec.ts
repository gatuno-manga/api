import { SanitizeHtmlAdapter } from './sanitize-html.adapter';

describe('SanitizeHtmlAdapter', () => {
	const sanitizer = new SanitizeHtmlAdapter();

	it.each([
		['a script', '<p>A</p><script>alert(1)</script>', '<p>A</p>'],
		[
			'the CSS of the site',
			'<style>p{color:red}</style><p>A</p>',
			'<p>A</p>',
		],
		[
			'the style of a tag, which could cover the page',
			'<p style="position:fixed">A</p>',
			'<p>A</p>',
		],
		[
			'a form with its text',
			'<p>A</p><form><p>Assine</p><input></form>',
			'<p>A</p>',
		],
		[
			'the footer, keeping what follows it',
			'<p>A</p><footer><p>Site <b>X</b></p></footer><p>B</p>',
			'<p>A</p><p>B</p>',
		],
		[
			'the navigation',
			'<nav><ul><li><a href="/2">Próximo</a></li></ul></nav><p>A</p>',
			'<p>A</p>',
		],
		[
			'the comments of the site, known by their id',
			'<p>A</p><div id="comments"><div><p>primeiro!</p></div></div><p>B</p>',
			'<p>A</p><p>B</p>',
		],
		[
			'a block with the role of navigation',
			'<p>A</p><div role="navigation"><a href="/2">2</a></div>',
			'<p>A</p>',
		],
		[
			'an event handler',
			'<p>A<img src="https://c.x/a.jpg" onerror="alert(1)"></p>',
			'<p>A<img src="https://c.x/a.jpg" /></p>',
		],
		[
			'a script in a link',
			'<a href="javascript:alert(1)">x</a>',
			'<a>x</a>',
		],
		[
			'a link that is not of a page',
			'<a href="mailto:a@c.x">x</a>',
			'<a>x</a>',
		],
		[
			'an address without a protocol that is not at the start',
			'<p>A<img src=" //c.x/a.jpg"></p>',
			'<p>A</p>',
		],
		[
			'an SVG, which has its own links',
			'<svg><a xlink:href="javascript:1"><text>x</text></a></svg><p>A</p>',
			'<p>A</p>',
		],
		[
			'an embedded image',
			'<p>A<img src="data:image/png;base64,AA"></p>',
			'<p>A</p>',
		],
		[
			'an image without an address',
			'<p>A<img src="" alt="x"></p>',
			'<p>A</p>',
		],
		[
			'a link to a note, whose id is lost',
			'<p>A<a href="#fn1">1</a></p>',
			'<p>A<a>1</a></p>',
		],
	])('removes %s', (_, html, expected) => {
		expect(sanitizer.sanitize(html)).toBe(expected);
	});

	it.each([
		[
			'the article of a site whose classes resemble a widget',
			'<div class="hentry no-comments"><p>Prosa</p></div>',
			'<div><p>Prosa</p></div>',
		],
		[
			'the text of a tag that is not allowed',
			'<article class="post related-post"><p>Prosa</p></article>',
			'<p>Prosa</p>',
		],
		[
			'a scene in a block with an ambiguous class',
			'<p>Antes.</p><div class="social"><p>Cena do baile.</p></div><p>Depois.</p>',
			'<p>Antes.</p><div><p>Cena do baile.</p></div><p>Depois.</p>',
		],
		[
			'accents, quotes and emphasis',
			'<p><em>“Olá”</em> — <strong>disse</strong>.</p><hr>',
			'<p><em>“Olá”</em> — <strong>disse</strong>.</p><hr />',
		],
		[
			'quotes and definition lists',
			'<p><q>oi</q></p><dl><dt>a</dt><dd>b</dd></dl>',
			'<p><q>oi</q></p><dl><dt>a</dt><dd>b</dd></dl>',
		],
		[
			'the image and its description, without srcset',
			'<p><img src="https://c.x/a.jpg?w=8&amp;s=1" srcset="https://c.x/b.jpg 2x" alt="Mapa"></p>',
			'<p><img src="https://c.x/a.jpg?w=8&amp;s=1" alt="Mapa" /></p>',
		],
		[
			'the address a lazy image loads, not its placeholder',
			'<img src="data:image/gif;base64,R0" data-src="https://c.x/a.jpg"><img src="/blank.gif" data-lazy-src="https://c.x/b.jpg">',
			'<img src="https://c.x/a.jpg" /><img src="https://c.x/b.jpg" />',
		],
		[
			'the address of an image whose lazy one is empty',
			'<img src="https://c.x/a.jpg" data-src="">',
			'<img src="https://c.x/a.jpg" />',
		],
		[
			'addresses without a protocol, which the mirroring would skip',
			'<img src="//c.x/a.jpg"><a href="//c.x/a">x</a>',
			'<img src="https://c.x/a.jpg" /><a href="https://c.x/a">x</a>',
		],
		[
			'a relative address',
			'<img src="/a.jpg"><a href="/cap/2">x</a>',
			'<img src="/a.jpg" /><a href="/cap/2">x</a>',
		],
	])('keeps %s', (_, html, expected) => {
		expect(sanitizer.sanitize(html)).toBe(expected);
	});

	it('keeps the text of a page nested deeper than it keeps', () => {
		const html = `${'<div>'.repeat(500)}Prosa${'</div>'.repeat(500)}`;

		const sanitized = sanitizer.sanitize(html);

		expect(sanitized).toContain('Prosa');
		expect(sanitized.match(/<div>/g)?.length).toBeLessThanOrEqual(100);
	});

	// A stored text is sanitized again on a change of format.
	it('changes nothing more in a text it already sanitized', () => {
		const once = sanitizer.sanitize(
			'<p><font color="red"><p>Texto</p></font></p>',
		);

		expect(once).toBe('<p></p><p>Texto</p><p></p>');
		expect(sanitizer.sanitize(once)).toBe(once);
	});
});
