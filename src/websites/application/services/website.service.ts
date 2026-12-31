import {
	BadGatewayException,
	GatewayTimeoutException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
	OnApplicationBootstrap,
} from '@nestjs/common';
import { ClientKafka } from '@nestjs/microservices';
import { RegisterWebSiteDto } from '@websites/application/dto/register-website.dto';
import { UpdateWebsiteDto } from '@websites/application/dto/update-website.dto';
import {
	IWebsiteCache,
	I_WEBSITE_CACHE,
} from '@websites/application/ports/website-cache.interface';
import {
	IWebsiteRepository,
	I_WEBSITE_REPOSITORY,
} from '@websites/application/ports/website-repository.interface';
import { minifyScrapingScript } from '@websites/application/utils/script-minifier.util';
import { Website } from '@websites/domain/entities/website';
import { TimeoutError, lastValueFrom, timeout } from 'rxjs';

const SCRIPT_TEST_TOPIC = 'scraping.test';

/**
 * Pior caso de um teste no scraper: 90s de FlareSolverr, 60s de navegação e as
 * esperas fixas da página. O restante cobre a espera por outro teste na fila.
 */
const SCRIPT_TEST_TIMEOUT_MS = 180_000;

@Injectable()
export class WebsiteService implements OnApplicationBootstrap {
	private readonly logger = new Logger(WebsiteService.name);
	constructor(
		@Inject(I_WEBSITE_REPOSITORY)
		private readonly websiteRepository: IWebsiteRepository,
		@Inject(I_WEBSITE_CACHE)
		private readonly websiteCache: IWebsiteCache,
		@Inject('SCRIPT_TEST_CLIENT')
		private readonly scriptTestClient: ClientKafka,
	) {
		this.scriptTestClient.subscribeToResponseOf(SCRIPT_TEST_TOPIC);
	}

	async onApplicationBootstrap(): Promise<void> {
		this.logger.log('Sincronizando websites com o cache do Redis...');
		try {
			const websites = await this.websiteRepository.findAll();
			for (const website of websites) {
				await this.websiteCache.set(website);
			}
			this.logger.log(
				`Sincronização concluída. ${websites.length} websites armazenados no cache.`,
			);
		} catch (error: unknown) {
			this.logger.error(
				'Erro ao sincronizar websites com o cache',
				error instanceof Error ? error.stack : String(error),
			);
		}
	}

	async testScript(
		targetUrl: string,
		script: string,
		context?: 'NEW_BOOK' | 'UPDATE_BOOK' | 'PAGES',
		useFlareSolverr = false,
	): Promise<unknown> {
		const payload = {
			targetUrl,
			script,
			useFlareSolverr,
		};

		const result = await this.requestScriptTest(payload);

		if (context) {
			return this.validateScriptResult(result, context);
		}

		return { isValid: true, result };
	}

	private async requestScriptTest(
		payload: Record<string, unknown>,
	): Promise<Record<string, unknown>> {
		try {
			return await lastValueFrom(
				this.scriptTestClient
					.send<Record<string, unknown>>(SCRIPT_TEST_TOPIC, payload)
					.pipe(timeout(SCRIPT_TEST_TIMEOUT_MS)),
			);
		} catch (error) {
			if (error instanceof TimeoutError) {
				throw new GatewayTimeoutException(
					`Scraper did not answer the script test within ${SCRIPT_TEST_TIMEOUT_MS / 1000}s`,
				);
			}
			throw new BadGatewayException(
				`Script test failed: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	private validateScriptResult(
		result: Record<string, unknown> | unknown[],
		context: 'NEW_BOOK' | 'UPDATE_BOOK' | 'PAGES',
	) {
		const errors: string[] = [];

		if (!result || typeof result !== 'object') {
			return {
				isValid: false,
				errors: ['Script deve retornar um objeto ou array'],
				result,
			};
		}

		if (context === 'NEW_BOOK') {
			const data = result as Record<string, unknown>;
			if (!data.title || typeof data.title !== 'string')
				errors.push('Título (string) é obrigatório');
			if (!Array.isArray(data.chapters))
				errors.push('Lista de capítulos (array) é obrigatória');
			if (!Array.isArray(data.covers))
				errors.push('Lista de capas (array) é obrigatória');
		} else if (context === 'UPDATE_BOOK') {
			const data = result as Record<string, unknown>;
			if (!Array.isArray(data.chapters))
				errors.push('Lista de capítulos (array) é obrigatória');
		} else if (context === 'PAGES') {
			if (!Array.isArray(result))
				errors.push('O script de páginas deve retornar um array');
		}

		return {
			isValid: errors.length === 0,
			errors,
			result,
		};
	}

	async registerWebsite(dto: RegisterWebSiteDto): Promise<Website> {
		this.minifyDtoScripts(dto);
		const website = new Website();
		Object.assign(website, dto);
		const saved = await this.websiteRepository.save(website);
		await this.websiteCache.set(saved);
		return saved;
	}

	async findAll(): Promise<Website[]> {
		return this.websiteRepository.findAll();
	}

	async findOne(id: string): Promise<Website> {
		const website = await this.websiteRepository.findById(id);
		if (!website) {
			throw new NotFoundException(`Website with ID "${id}" not found`);
		}
		return website;
	}

	async getByUrl(url: string): Promise<Website | null> {
		return this.websiteRepository.findByUrl(url);
	}

	async update(id: string, dto: UpdateWebsiteDto): Promise<Website> {
		const website = await this.findOne(id);
		this.minifyDtoScripts(dto);
		Object.assign(website, dto);
		const updated = await this.websiteRepository.save(website);
		await this.websiteCache.set(updated);
		return updated;
	}

	async remove(id: string): Promise<void> {
		await this.websiteRepository.delete(id);
		await this.websiteCache.delete(id);
	}

	/**
	 * Minifica os scripts contidos no DTO antes de persistir
	 */
	private minifyDtoScripts(dto: RegisterWebSiteDto | UpdateWebsiteDto) {
		if (dto.preScript) {
			dto.preScript = minifyScrapingScript(dto.preScript);
		}
		if (dto.posScript) {
			dto.posScript = minifyScrapingScript(dto.posScript);
		}
		if (dto.bookInfoExtractScript) {
			dto.bookInfoExtractScript = minifyScrapingScript(
				dto.bookInfoExtractScript,
			);
		}
		if (dto.newBookExtractScript) {
			dto.newBookExtractScript = minifyScrapingScript(
				dto.newBookExtractScript,
			);
		}
		if (dto.chapterExtractScript) {
			dto.chapterExtractScript = minifyScrapingScript(
				dto.chapterExtractScript,
			);
		}
	}
}
