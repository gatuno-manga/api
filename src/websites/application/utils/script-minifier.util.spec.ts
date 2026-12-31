import { minifyScrapingScript } from './script-minifier.util';

describe('minifyScrapingScript', () => {
	it('removes comments, indentation and blank lines', () => {
		const script = `
			/** Chapter pages */
			() => {
				// first page only

				return ['https://cdn.example.com/1.jpg']; /* absolute */
			}`;

		expect(minifyScrapingScript(script)).toBe(
			"() => {\nreturn ['https://cdn.example.com/1.jpg'];\n}",
		);
	});

	it('minifies a script made of statements', () => {
		expect(
			minifyScrapingScript('// top\n\twindow.scrollTo(0, 0);\n\trun();'),
		).toBe('window.scrollTo(0, 0);\nrun();');
	});

	// A changed literal would be stored with a success answer and only show up
	// later, in the scraper, as a wrong request or no pages.
	it.each([
		['a URL after an empty string', `'' + 'https://cdn.example.com/'`],
		['a header after an empty string', `['', 'text/*, */*;q=0.8']`],
		['a URL after a quote in a regex', `u.replace(/'/g, 'https://a.b/')`],
		['a regex with slashes', `u.replace(/^https?:\\/\\/[/']/, "//")`],
		['a multi-line template', '`query {\n  # ordered\n  pages { url }\n}`'],
		['spaces inside a string', `u.split('  ')`],
		['a URL in a template', '`https://a.b/${id}//1`'],
		['a division', `[total / 2, 'https://a.b/', total / 3]`],
	])('keeps %s as written', (_, expression) => {
		const script = `(u) => {\n\t// note\n\treturn ${expression};\n}`;

		expect(minifyScrapingScript(script)).toBe(
			`(u) => {\nreturn ${expression};\n}`,
		);
	});

	it('keeps the line breaks that end statements without semicolons', () => {
		expect(
			minifyScrapingScript(
				'() => {\n\tconst first = 1 /* one\n\t*/ const second = 2\n\treturn [first, second]\n}',
			),
		).toBe(
			'() => {\nconst first = 1\nconst second = 2\nreturn [first, second]\n}',
		);
	});

	it.each([
		[
			'a template inside another',
			'(u) => {\n\t// note\n\treturn `${u ? `https://a  b` : 1}`;\n}',
		],
		// Reading these slashes as divisions swaps code and strings, and still
		// gives a script that compiles, with the header changed.
		[
			'a regex after a parenthesis',
			"(u) => {\n\tif (u) /'/.test(u) && f('text/*, */*') && /'/.test(u);\n}",
		],
		[
			'a regex after a block',
			"(u) => {\n\tif (u) {}\n\t/'/.test(u) && f('text/*, */*') && (u, /'/.test(u));\n}",
		],
		[
			'a regex after a keyword',
			"(u) => {\n\treturn [typeof /'/, 'text/*, */*', typeof /'/];\n}",
		],
		[
			'a regex on the line after a statement without semicolon',
			"(u, f) => {\n\tlet found\n\t/'/.test(u) && f('text/*, */*') && /'/.test(u)\n}",
		],
		[
			'a division of a property named as a keyword',
			"(u) => {\n\treturn [u. return / 2, 'a/b  c', u.x.replace(/'/g, '')];\n}",
		],
		[
			'a regex after extends',
			"() => class extends /'/.constructor { f() { return ['text/*, */*', /'/]; } }",
		],
		[
			'an HTML comment opening',
			'() => {\n\tlet a = 1; <!-- /*\n\ta = 2;\n\t// */\n\treturn a;\n}',
		],
		[
			'an HTML comment closing',
			'() => {\n\tlet a = 1;\n\t--> /*\n\ta = 2;\n\t// */\n\treturn a;\n}',
		],
		[
			'an HTML comment opening inside a template',
			'(a) => {\n\tconst x = `${a <!-- }`\n}  text  ` // `\n\t;return x;\n}',
		],
	])('leaves the whole script untouched when it has %s', (_, script) => {
		expect(minifyScrapingScript(script)).toBe(script);
	});

	// Compiling this one with node:vm aborts the whole process on the Node
	// version of the Dockerfiles, and no try/catch can stop it.
	it('survives a script with a syntax error', () => {
		expect(
			minifyScrapingScript('() => {\n\t// draft\n\tclass Api { ... }\n}'),
		).toBe('() => {\nclass Api { ... }\n}');
	});

	it.each([
		['unclosed comments', ',/*'.repeat(100_000)],
		['divisions', 'a = b/1;\n'.repeat(40_000)],
	])('takes little time in a long script full of %s', (_, script) => {
		const startedAt = performance.now();

		minifyScrapingScript(script);

		expect(performance.now() - startedAt).toBeLessThan(500);
	});
});
