import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { OrderDirection } from 'src/common/enum/order-direction.enum';

export const CHAPTER_PAGE_MAX_LIMIT = 500;

export class BookChaptersCursorOptionsDto {
	@ApiPropertyOptional({
		description:
			'`nextCursor` da página anterior. Vale apenas para o mesmo `order` e `languageCode`.',
	})
	@IsOptional()
	@IsString()
	cursor?: string;

	@ApiPropertyOptional({
		description: 'Quantidade máxima de capítulos por página',
		example: 200,
		default: 200,
		minimum: 1,
		maximum: CHAPTER_PAGE_MAX_LIMIT,
	})
	@IsOptional()
	@Type(() => Number)
	@IsInt()
	@Min(1)
	@Max(CHAPTER_PAGE_MAX_LIMIT)
	limit = 200;

	@ApiPropertyOptional({
		description: 'Direção da ordenação',
		enum: OrderDirection,
		default: OrderDirection.ASC,
	})
	@IsOptional()
	@IsEnum(OrderDirection)
	order?: OrderDirection = OrderDirection.ASC;

	@ApiPropertyOptional({
		description: 'Código do idioma dos capítulos',
		example: 'pt-BR',
	})
	@IsOptional()
	@IsString()
	languageCode?: string;
}
