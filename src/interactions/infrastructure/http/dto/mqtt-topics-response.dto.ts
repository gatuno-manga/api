import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class MqttBrokerDto {
	@ApiProperty({
		type: 'integer',
		minimum: 1,
		maximum: 65535,
		example: 8884,
		description: 'MQTT port of the broker',
	})
	port: number;

	@ApiProperty({ example: true, description: 'Whether that port uses TLS' })
	tls: boolean;
}

export class MqttTopicsDto {
	@ApiProperty({ type: [String] })
	topics: string[];

	@ApiPropertyOptional({
		type: MqttBrokerDto,
		description: 'Absent when the server advertises no broker',
	})
	broker?: MqttBrokerDto;
}

export class MqttTopicsResponseDto {
	@ApiProperty({ type: MqttTopicsDto })
	data: MqttTopicsDto;

	@ApiProperty({ type: Object, nullable: true, example: null })
	meta: null;

	@ApiProperty({ type: Object, nullable: true, example: null })
	links: null;
}
