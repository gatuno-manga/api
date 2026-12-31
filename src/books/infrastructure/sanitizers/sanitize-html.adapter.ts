import { IHtmlSanitizer } from '@books/application/ports/html-sanitizer.interface';
import { Injectable } from '@nestjs/common';
import sanitizeHtml, { type Attributes, type IOptions } from 'sanitize-html';

/**
 * Whole class names and ids: matching part of them would drop the article of a
 * WordPress site, which has classes like `no-comments`.
 */
const WIDGETS = new Set([
	'comments',
	'comment-list',
	'commentlist',
	'comment-respond',
	'respond',
	'disqus_thread',
	'wpdiscuz',
	'wpdcom',
	'sharedaddy',
	'jp-relatedposts',
	'post-navigation',
	'navigation',
	'nav-links',
	'nav-previous',
	'nav-next',
	'breadcrumb',
	'breadcrumbs',
	'adsbygoogle',
]);

const isWidget = ({ class: className = '', id = '', role }: Attributes) =>
	role === 'navigation' ||
	`${className} ${id}`
		.toLowerCase()
		.split(/\s+/)
		.some((name) => WIDGETS.has(name));

const withProtocol = (url: string) =>
	url.startsWith('//') ? `https:${url}` : url;

const OPTIONS: IOptions = {
	allowedTags: [
		...['p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
		...['blockquote', 'q', 'cite', 'ul', 'ol', 'li', 'dl', 'dt', 'dd'],
		...['strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'sub', 'sup'],
		...['small', 'mark', 'code', 'pre', 'ruby', 'rt', 'rp', 'span', 'div'],
		...['figure', 'figcaption', 'picture', 'img', 'a'],
		...['table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'],
	],
	allowedAttributes: {
		a: ['href', 'title'],
		img: ['src', 'alt', 'title', 'width', 'height'],
		th: ['colspan', 'rowspan'],
		td: ['colspan', 'rowspan'],
		'*': ['lang', 'dir'],
	},
	allowedSchemes: ['http', 'https'],
	allowProtocolRelative: false,
	nestingLimit: 100,
	// Dropped with everything inside; any other tag leaves its text behind.
	nonTextTags: [
		...['script', 'style', 'textarea', 'option', 'noscript', 'template'],
		...['form', 'button', 'select', 'nav', 'header', 'footer', 'aside'],
		...['iframe', 'object', 'embed', 'svg', 'math', 'video', 'audio'],
		'title',
	],
	transformTags: {
		'*': (tagName, attribs) => {
			// `exclusiveFilter` only sees the allowed attributes, so the widgets
			// become here a tag that is dropped with its content.
			if (isWidget(attribs)) return { tagName: 'aside', attribs: {} };
			if (tagName === 'a') return { tagName, attribs: link(attribs) };
			if (tagName === 'img') return { tagName, attribs: image(attribs) };
			return { tagName, attribs };
		},
	},
	exclusiveFilter: ({ tag, attribs }) => tag === 'img' && !attribs.src,
};

/** Without `id`, which is not allowed, a link inside the page leads nowhere. */
function link({ href, ...others }: Attributes): Attributes {
	if (!href || href.startsWith('#')) return others;
	return { ...others, href: withProtocol(href) };
}

function image(attribs: Attributes): Attributes {
	const src = attribs['data-src'] || attribs['data-lazy-src'] || attribs.src;
	return { ...attribs, src: withProtocol(src ?? '') };
}

@Injectable()
export class SanitizeHtmlAdapter implements IHtmlSanitizer {
	sanitize(html: string): string {
		// Dropping a tag may leave a `p` inside another, which the next parse
		// rewrites: only the second result is stable.
		return sanitizeHtml(sanitizeHtml(html, OPTIONS), OPTIONS);
	}
}
