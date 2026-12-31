import { EmptyChapterTextException } from '@books/domain/exceptions/empty-chapter-text.exception';
import {
	ArgumentsHost,
	BadRequestException,
	Catch,
	ExceptionFilter,
} from '@nestjs/common';
import { Response } from 'express';

@Catch(EmptyChapterTextException)
export class EmptyChapterTextFilter implements ExceptionFilter {
	catch(exception: EmptyChapterTextException, host: ArgumentsHost): void {
		const badRequest = new BadRequestException(exception.message);

		host.switchToHttp()
			.getResponse<Response>()
			.status(badRequest.getStatus())
			.json(badRequest.getResponse());
	}
}
