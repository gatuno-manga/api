export function normalizeUrl(url: string): string {
	if (!url || typeof url !== 'string') return url;

	try {
		const urlObj = new URL(url);
		urlObj.hostname = urlObj.hostname.toLowerCase();

		let normalized = urlObj.toString();

		normalized = normalized.replace(/(:\/\/)(www\.)/gi, '$1');
		normalized = normalized.replace(/\/+$/, '');

		return normalized;
	} catch (_e) {
		let normalized = url.replace(/(:\/\/)(www\.)/gi, '$1');
		normalized = normalized.replace(/\/+$/, '');
		return normalized;
	}
}

/**
 * Host by which a website is registered and found, from a URL or a bare host.
 * An invalid value is returned as it came, for the validation to reject.
 */
export function toWebsiteHost(value: string): string {
	const url = value.trim();
	const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(url)
		? url
		: `https://${url}`;
	if (!URL.canParse(withScheme)) return value;
	return new URL(withScheme).hostname.replace(/^www\./, '');
}

export function normalizeUrls(urls: string[]): string[] {
	if (!Array.isArray(urls)) return urls;
	return urls.map(normalizeUrl);
}

/**
 * Troca uma URL dentro de um Markdown ou CSS, sem tocar em outra URL que comece com ela
 * (ex.: 'https://a.com/1' em 'https://a.com/10') ou que a contenha.
 * `from` é a URL decodificada; no texto, o '&' pode estar escrito como entidade.
 */
export function replaceUrl(text: string, from: string, to: string): string {
	const escaped = from
		.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
		.replace(/&/g, '&(?:amp;|#0*38;|#x0*26;)?');
	return text.replace(
		new RegExp(`(?<=[\\s"'<(]|\\]:|^)${escaped}(?=[\\s"'<>)]|$)`, 'g'),
		() => to,
	);
}
