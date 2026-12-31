import { applyDecorators } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';
import { MqttTopicsResponseDto } from '../../http/dto/mqtt-topics-response.dto';

export function ApiDocsFavorite() {
	return applyDecorators(ApiOperation({ summary: 'Mark book as favorite' }));
}

export function ApiDocsSubscribe() {
	return applyDecorators(
		ApiOperation({ summary: 'Subscribe to book updates' }),
	);
}

export function ApiDocsReview() {
	return applyDecorators(ApiOperation({ summary: 'Review and rate a book' }));
}

export function ApiDocsGetFavorites() {
	return applyDecorators(
		ApiOperation({
			summary: 'Get paginated favorite books for the current user',
		}),
	);
}

export function ApiDocsGetMqttTopics() {
	return applyDecorators(
		ApiOperation({
			summary: 'Get the MQTT topics and broker of the current user',
			description:
				'The client connects to the broker on the host of the server URL it already uses. `broker` is absent when the server advertises no broker.',
		}),
		ApiOkResponse({ type: MqttTopicsResponseDto }),
	);
}
