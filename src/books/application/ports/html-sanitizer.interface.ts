export interface IHtmlSanitizer {
	/** Keeps the prose and images of a chapter; sanitizing twice changes nothing more. */
	sanitize(html: string): string;
}

export const I_HTML_SANITIZER = 'IHtmlSanitizer';
