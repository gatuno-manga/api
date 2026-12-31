import {
	IHtmlSanitizer,
	I_HTML_SANITIZER,
} from '@books/application/ports/html-sanitizer.interface';
import { ContentFormat } from '@books/domain/enums/content-format.enum';
import { EmptyChapterTextException } from '@books/domain/exceptions/empty-chapter-text.exception';
import { Inject, Injectable } from '@nestjs/common';

@Injectable()
export class ChapterTextSanitizerService {
	constructor(
		@Inject(I_HTML_SANITIZER)
		private readonly htmlSanitizer: IHtmlSanitizer,
	) {}

	/**
	 * Only HTML is changed: it would corrupt Markdown, which the reader sanitizes
	 * when it renders. `format` must be the one stored with the text, and
	 * `index` tells which chapter of a list was refused.
	 */
	sanitize(text: string, format: ContentFormat, index?: number): string {
		if (format !== ContentFormat.HTML) return text;

		const html = this.htmlSanitizer.sanitize(text);
		const hasImage = html.includes('<img ');
		const hasText = html.replace(/<[^>]*>/g, '').trim() !== '';
		if (!hasImage && !hasText) throw new EmptyChapterTextException(index);
		return html;
	}
}
