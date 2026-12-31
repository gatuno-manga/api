import { SaveReadingProgressDto } from '@users/infrastructure/http/dto/reading-progress.dto';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

/**
 * Validates one pushed row by the rules of the global pipe, so that a
 * malformed row is rejected alone instead of failing the whole request.
 */
export function parseReadingProgressRow(
	row: unknown,
): SaveReadingProgressDto | null {
	if (typeof row !== 'object' || row === null || Array.isArray(row)) {
		return null;
	}

	const dto = plainToInstance(SaveReadingProgressDto, { ...row });
	const errors = validateSync(dto, {
		whitelist: true,
		forbidNonWhitelisted: true,
	});
	return errors.length === 0 ? dto : null;
}

export function readChapterId(row: unknown): string | undefined {
	const chapterId = (row as { chapterId?: unknown } | null)?.chapterId;
	return typeof chapterId === 'string' ? chapterId : undefined;
}
