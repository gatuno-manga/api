import { UpgradeDecision } from '@books/domain/policies/chapter-quality.policy';
import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsUUID } from 'class-validator';

export class RequestChapterUpgradeDto {
	@ApiProperty({
		description: 'Alternative source of the chapter to download',
		format: 'uuid',
	})
	@IsUUID('all')
	sourceId: string;
}

export class ApplyChapterUpgradeDto {
	@ApiProperty({
		description:
			'Decision of the comparison that the administrator saw and accepts. It must be sent for a worse or incomparable version too, and the swap is refused when the decision changed',
		enum: UpgradeDecision,
	})
	@IsEnum(UpgradeDecision)
	decision: UpgradeDecision;
}
