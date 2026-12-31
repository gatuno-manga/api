import { Parser } from 'htmlparser2';
import { replaceUrl } from './url.utils';

interface Edit {
	start: number;
	end: number;
	text: string;
}

const SRCSET_ATTRIBUTES = new Set(['srcset', 'data-srcset']);

function replaceUrls(text: string, urls: ReadonlyMap<string, string>): string {
	return [...urls]
		.filter(([from]) => text.includes(from))
		.reduce((replaced, [from, to]) => replaceUrl(replaced, from, to), text);
}

/**
 * Troca, em um HTML, as URLs de `urls` nos atributos e na tag `style`. Das
 * imagens trocadas, remove os `srcset` da tag e dos `<source>` do seu
 * `<picture>`: o navegador os prefere ao `src`.
 */
export function replaceHtmlUrls(
	html: string,
	urls: ReadonlyMap<string, string>,
): string {
	const edits: Edit[] = [];
	let tagSrcsets: Edit[] = [];
	let pictureSrcsets: Edit[] = [];
	let isInsideStyle = false;

	const parser = new Parser({
		onopentagname: () => {
			tagSrcsets = [];
		},
		onattribute: (name, value) => {
			const { startIndex: start, endIndex: end } = parser;
			if (SRCSET_ATTRIBUTES.has(name)) {
				tagSrcsets.push({ start, end, text: '' });
				return;
			}
			const replaced = replaceUrls(value, urls);
			if (replaced === value) return;
			const writtenName = html.slice(start, start + name.length);
			const writtenValue = replaced
				.replaceAll('&', '&amp;')
				.replaceAll('"', '&quot;');
			edits.push({
				start,
				end,
				text: `${writtenName}="${writtenValue}"`,
			});
		},
		onopentag: (name, { src = '' }) => {
			isInsideStyle = name === 'style';
			if (name === 'source') pictureSrcsets.push(...tagSrcsets);
			if (name !== 'img') return;
			if (replaceUrls(src, urls) !== src) {
				edits.push(...pictureSrcsets, ...tagSrcsets);
			}
			pictureSrcsets = [];
		},
		ontext: (css) => {
			if (!isInsideStyle) return;
			const text = replaceUrls(css, urls);
			if (text === css) return;
			const start = parser.startIndex;
			edits.push({ start, end: start + css.length, text });
		},
		onclosetag: () => {
			isInsideStyle = false;
		},
	});
	parser.end(html);

	let result = '';
	let position = 0;
	for (const { start, end, text } of edits.sort(
		(a, b) => a.start - b.start,
	)) {
		result += html.slice(position, start) + text;
		position = end;
	}
	return result + html.slice(position);
}
