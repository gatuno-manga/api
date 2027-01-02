import { ChapterReadRefusal } from '@books/domain/enums/chapter-read-refusal.enum';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ChapterReadResultDto {
	@ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
	chapterId: string;

	@ApiProperty()
	success: boolean;

	@ApiPropertyOptional({
		enum: ChapterReadRefusal,
		description:
			'Codigo estavel, presente apenas em item recusado. Apenas temporary_failure vale nova tentativa.',
	})
	reason?: ChapterReadRefusal;

	@ApiPropertyOptional({
		description: 'Texto livre, presente apenas em item recusado',
	})
	error?: string;
}
