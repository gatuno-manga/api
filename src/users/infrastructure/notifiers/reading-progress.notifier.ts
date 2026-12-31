import { MqttTopics } from '@common/domain/constants/mqtt-topics.constant';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ClientProxy } from '@nestjs/microservices';
import { ReadingEvents } from '@users/domain/constants/events.constant';
import { ReadingProgressResponseDto } from '@users/infrastructure/http/dto/reading-progress.dto';

interface ProgressUpdatePayload {
	userId: string;
	progress: ReadingProgressResponseDto;
}

interface ProgressDeletePayload {
	userId: string;
	chapterId: string;
	updatedAt: Date;
}

interface BookProgressDeletePayload {
	userId: string;
	bookId: string;
	updatedAt: Date;
}

@Injectable()
export class ReadingProgressNotifier {
	private readonly logger = new Logger(ReadingProgressNotifier.name);

	constructor(
		@Inject('MQTT_CLIENT')
		private readonly mqttClient: ClientProxy,
	) {}

	private publish(topic: string, event: string, payload: unknown) {
		this.mqttClient.emit(topic, { event, payload }).subscribe({
			error: (err: unknown) => {
				this.logger.error(
					`Failed to publish to ${topic}: ${err instanceof Error ? err.message : String(err)}`,
				);
			},
		});
	}

	/**
	 * Propaga atualização de progresso para todos os dispositivos do usuário via MQTT
	 */
	@OnEvent(ReadingEvents.UPDATED)
	handleProgressUpdatedEvent(payload: ProgressUpdatePayload) {
		this.publish(
			MqttTopics.USERS.READING_PROGRESS(payload.userId),
			'progress:synced',
			payload.progress,
		);
	}

	/**
	 * Propaga deleção de progresso para todos os dispositivos do usuário via MQTT
	 */
	@OnEvent(ReadingEvents.DELETED)
	handleProgressDeletedEvent(payload: ProgressDeletePayload) {
		this.publish(
			MqttTopics.USERS.READING_PROGRESS(payload.userId),
			'progress:deleted',
			{
				chapterId: payload.chapterId,
				updatedAt: payload.updatedAt,
			},
		);
	}

	/**
	 * Propaga deleção de progresso de um livro para todos os dispositivos via MQTT
	 */
	@OnEvent(ReadingEvents.BOOK_DELETED)
	handleBookProgressDeletedEvent(payload: BookProgressDeletePayload) {
		this.publish(
			MqttTopics.USERS.READING_PROGRESS(payload.userId),
			'progress:book:deleted',
			{
				bookId: payload.bookId,
				updatedAt: payload.updatedAt,
			},
		);
	}
}
