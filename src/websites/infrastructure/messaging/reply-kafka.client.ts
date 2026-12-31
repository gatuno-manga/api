import { setTimeout as sleep } from 'node:timers/promises';
import { ClientKafka } from '@nestjs/microservices';
import { Producer } from 'kafkajs';

const MAX_CONNECT_ATTEMPTS = 5;
const RETRY_DELAY_MS = 500;

/**
 * ClientKafka para pedidos com resposta, que conecta no primeiro uso.
 *
 * Assinar um tópico de resposta que ainda não existe falha, embora o broker o
 * crie nesse momento, e o ClientKafka guarda a falha: nenhum envio posterior
 * funciona. Aqui a conexão é refeita após uma falha. Use uma instância só para
 * isso, separada da que publica os eventos de scraping.
 */
export class ReplyKafkaClient extends ClientKafka {
	private connection: Promise<Producer> | null = null;

	override connect(): Promise<Producer> {
		this.connection ??= this.connectWithRetry().catch((error) => {
			this.connection = null;
			throw error;
		});
		return this.connection;
	}

	private async connectWithRetry(attempt = 1): Promise<Producer> {
		try {
			return await super.connect();
		} catch (error) {
			await this.close();
			if (!isMissingTopic(error) || attempt >= MAX_CONNECT_ATTEMPTS) {
				throw error;
			}
		}
		await sleep(RETRY_DELAY_MS);
		return this.connectWithRetry(attempt + 1);
	}
}

function isMissingTopic(error: unknown): boolean {
	return (
		(error as { type?: string } | null)?.type ===
		'UNKNOWN_TOPIC_OR_PARTITION'
	);
}
