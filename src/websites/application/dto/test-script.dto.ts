import { IsStringRecord } from '@common/decorators/is-string-record.decorator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';

export const SCRIPT_TEST_CONTEXTS = [
	'NEW_BOOK',
	'UPDATE_BOOK',
	'PAGES',
] as const;
export type ScriptTestContext = (typeof SCRIPT_TEST_CONTEXTS)[number];

export class TestScriptDto {
	@ApiProperty({
		description: 'Book or chapter URL to run the script against',
		example: 'https://example.com/manga/one/chapter/1',
	})
	@IsString()
	targetUrl: string;

	@ApiProperty({ description: 'JavaScript code to run' })
	@IsString()
	script: string;

	@ApiPropertyOptional({
		description:
			'What the script extracts, which decides how its result is checked. PAGES tests a chapterExtractScript: it receives { targetUrl } and runs without opening the page. The others run on the opened page.',
		enum: SCRIPT_TEST_CONTEXTS,
	})
	@IsOptional()
	@IsIn(SCRIPT_TEST_CONTEXTS)
	context?: ScriptTestContext;

	@ApiPropertyOptional({
		description: 'Enable FlareSolverr to bypass Cloudflare protection',
		default: false,
	})
	@IsOptional()
	@IsBoolean()
	useFlareSolverr?: boolean;

	@ApiPropertyOptional({
		description: 'HTTP headers of the website, sent as in a real scraping',
		type: 'object',
		additionalProperties: { type: 'string' },
		example: { Referer: 'https://example.com/' },
	})
	@IsOptional()
	@IsStringRecord()
	headers?: Record<string, string>;
}
