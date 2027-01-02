import { ChapterUpgradeRefusedException } from '@books/domain/exceptions/chapter-upgrade-refused.exception';
import {
	ArgumentsHost,
	Catch,
	ConflictException,
	ExceptionFilter,
} from '@nestjs/common';
import { Response } from 'express';

@Catch(ChapterUpgradeRefusedException)
export class ChapterUpgradeRefusedFilter implements ExceptionFilter {
	catch(
		exception: ChapterUpgradeRefusedException,
		host: ArgumentsHost,
	): void {
		const conflict = new ConflictException(exception.message);

		host.switchToHttp()
			.getResponse<Response>()
			.status(conflict.getStatus())
			.json(conflict.getResponse());
	}
}
