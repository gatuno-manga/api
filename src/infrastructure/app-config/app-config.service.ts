import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import ms from 'ms';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

import {
	AdminConfig,
	DatabaseConfig,
	JwtConfig,
	MeiliConfig,
	RedisConfig,
	SecurityConfig,
	SmtpConfig,
} from './app-config.values';

@Injectable()
export class AppConfigService {
	private readonly logger = new Logger(AppConfigService.name);
	constructor(private readonly config: ConfigService) {}

	private parseCsv(value?: string): string[] {
		return (value || '')
			.split(',')
			.map((item) => item.trim())
			.filter(Boolean);
	}

	get nodeEnv(): string {
		return this.config.get<string>('NODE_ENV') || 'development';
	}

	get port(): number {
		return this.config.get<number>('PORT') || 3000;
	}

	get apiUrl(): string {
		return this.config.get<string>('API_URL') || 'http://localhost:3000';
	}

	get appUrl(): string {
		return this.config.get<string>('APP_URL') || 'http://localhost:4200';
	}

	get allowedUrls(): string[] {
		const configured = this.parseCsv(
			this.config.get<string>('ALLOWED_URL'),
		);
		if (configured.length > 0) {
			return configured;
		}

		return [this.appUrl];
	}

	get jwt(): JwtConfig {
		return new JwtConfig(
			this.config.get<string>('JWT_ACCESS_SECRET') || 'default_secret',
			this.config.get<ms.StringValue>('JWT_ACCESS_EXPIRATION') || '15m',
			this.config.get<string>('JWT_REFRESH_SECRET') ||
				'default_refresh_secret',
			this.config.get<ms.StringValue>('JWT_REFRESH_EXPIRATION') || '7d',
			this.config.get<string>('JWT_ISSUER') || 'gatuno-auth',
			this.config.get<string>('JWT_AUDIENCE') || 'gatuno-api',
		);
	}

	get security(): SecurityConfig {
		return new SecurityConfig(
			this.config.get<number>('SALT_LENGTH') || 16,
			this.config.get<number>('PASSWORD_KEY_LENGTH') || 64,
			this.config.get<string>('MFA_ISSUER_NAME') || 'Gatuno',
			this.config.get<string>('MFA_ENCRYPTION_SECRET') ||
				this.jwt.refreshSecret,
			this.config.get<boolean>('MFA_STEP_UP_ENABLED') ?? true,
			this.config.get<ms.StringValue>('MFA_CHALLENGE_EXPIRATION') || '5m',
			this.config.get<string>('AUTH_API_KEY_DEFAULT_EXPIRATION') || '1h',
			this.config.get<string>('AUTH_API_KEY_MAX_EXPIRATION') || '30d',
		);
	}

	get admin(): AdminConfig {
		return new AdminConfig(
			this.config.get<string>('USERADMIN_EMAIL') || '',
			this.config.get<string>('USERADMIN_PASSWORD') || '',
		);
	}

	private resolveHostFromUrl(url: string): string {
		try {
			return new URL(url).hostname;
		} catch {
			return 'localhost';
		}
	}

	get webauthnRpName(): string {
		return this.config.get<string>('WEBAUTHN_RP_NAME') || 'Gatuno';
	}

	get webauthnRpId(): string {
		const configured = this.config.get<string>('WEBAUTHN_RP_ID');
		if (configured && configured.trim().length > 0) {
			return configured.trim();
		}

		return this.resolveHostFromUrl(this.appUrl);
	}

	get webauthnAllowedOrigins(): string[] {
		const configured = this.parseCsv(
			this.config.get<string>('WEBAUTHN_ALLOWED_ORIGINS'),
		);
		if (configured.length > 0) {
			return configured;
		}

		return this.allowedUrls;
	}

	get webauthnChallengeTtlMs(): number {
		return this.config.get<number>('WEBAUTHN_CHALLENGE_TTL_MS') ?? 300000;
	}

	get database(): DatabaseConfig {
		return new DatabaseConfig(
			this.config.get<string>('DB_TYPE') ?? 'mysql',
			this.config.get<string>('DB_NAME') ?? '',
			this.config.get<string>('DB_HOST') ??
				this.config.get<string>('DB_MASTER_HOST') ??
				'',
			this.config.get<number>('DB_PORT') ?? 3306,
			this.config.get<string>('DB_USER') ?? '',
			this.config.get<string>('DB_PASS') ?? '',
		);
	}

	get redis(): RedisConfig {
		return new RedisConfig(
			this.config.get<string>('REDIS_HOST') ?? '',
			this.config.get<number>('REDIS_PORT') || 6379,
			this.config.get<string>('REDIS_PASSWORD') || '',
		);
	}

	get queueConcurrency() {
		return {
			chapterScraping:
				this.config.get<number>('CHAPTER_SCRAPING_CONCURRENCY') || 6,
			coverImage: this.config.get<number>('COVER_IMAGE_CONCURRENCY') || 3,
			fixChapter: this.config.get<number>('FIX_CHAPTER_CONCURRENCY') || 2,
			bookUpdate: this.config.get<number>('BOOK_UPDATE_CONCURRENCY') || 2,
		};
	}

	get logLevel(): string {
		return this.config.get<string>('LOG_LEVEL') || 'context=*;level=info';
	}

	get logRedactPaths(): string[] {
		return this.parseCsv(
			this.config.get<string>('LOG_REDACT_PATHS') ||
				'req.headers.authorization,req.headers.cookie,req.body.password,req.body.apiKey,req.body.token,res.headers["set-cookie"]',
		);
	}

	get logSamplingRate(): number {
		return this.config.get<number>('LOG_SAMPLING_RATE') ?? 1.0;
	}

	get metricsEnabled(): boolean {
		return this.config.get<boolean>('METRICS_ENABLED') ?? true;
	}

	get metricsPath(): string {
		return this.config.get<string>('METRICS_PATH') || '/api/metrics';
	}

	get metricsPrefix(): string {
		return this.config.get<string>('METRICS_PREFIX') || 'gatuno_';
	}

	get grafanaPort(): number {
		return this.config.get<number>('GRAFANA_PORT') || 3002;
	}

	get prometheusScrapeInterval(): string {
		return this.config.get<string>('PROMETHEUS_SCRAPE_INTERVAL') || '10s';
	}

	get healthHeapLimitBytes(): number {
		const mb = this.config.get<number>('HEALTH_HEAP_LIMIT_MB') || 300;
		return mb * 1024 * 1024;
	}

	get healthRssLimitBytes(): number {
		const mb = this.config.get<number>('HEALTH_RSS_LIMIT_MB') || 500;
		return mb * 1024 * 1024;
	}

	get healthReadinessHeapLimitBytes(): number {
		const mb =
			this.config.get<number>('HEALTH_READINESS_HEAP_LIMIT_MB') || 400;
		return mb * 1024 * 1024;
	}

	get healthDiskThresholdPercent(): number {
		return this.config.get<number>('HEALTH_DISK_THRESHOLD_PERCENT') ?? 0.7;
	}

	private parseDurationToMilliseconds(duration: string): number {
		try {
			const result = ms(duration as ms.StringValue);
			if (result === undefined || result <= 0) {
				this.logger.warn(
					`Invalid duration format "${duration}". Falling back to 7 days.`,
				);
				return SEVEN_DAYS_MS;
			}
			return result;
		} catch {
			this.logger.warn(
				`Failed to parse duration "${duration}". Falling back to 7 days.`,
			);
			return SEVEN_DAYS_MS;
		}
	}

	get refreshTokenTtl(): number {
		const duration = this.jwt.refreshExpiration;
		return this.parseDurationToMilliseconds(duration);
	}

	get authApiKeyDefaultTtl(): number {
		return this.parseDurationToMilliseconds(
			this.config.get<string>('AUTH_API_KEY_DEFAULT_EXPIRATION') || '1h',
		);
	}

	get authApiKeyMaxTtl(): number {
		return this.parseDurationToMilliseconds(
			this.config.get<string>('AUTH_API_KEY_MAX_EXPIRATION') || '30d',
		);
	}

	/** 0 = unlimited sessions */
	get maxSessionsPerUser(): number {
		return this.config.get<number>('MAX_SESSIONS_PER_USER') ?? 5;
	}

	get bookUpdate() {
		return {
			enabled: this.config.get<boolean>('BOOK_UPDATE_ENABLED') ?? true,
			cronExpression:
				this.config.get<string>('BOOK_UPDATE_CRON') || '0 */6 * * *', // Every 6 hours
		};
	}

	get downloadCacheThresholdMB(): number {
		return this.config.get<number>('DOWNLOAD_CACHE_THRESHOLD_MB') || 100;
	}

	get scrapingRecovery() {
		return {
			enabled:
				this.config.get<boolean>('SCRAPING_RECOVERY_ENABLED') ?? true,
			cronExpression:
				this.config.get<string>('SCRAPING_RECOVERY_CRON') ||
				'*/30 * * * *', // Every 30 minutes
			maxRetries:
				this.config.get<number>('SCRAPING_RECOVERY_MAX_RETRIES') || 5,
			stuckThresholdHours:
				this.config.get<number>(
					'SCRAPING_RECOVERY_STUCK_THRESHOLD_HOURS',
				) || 1,
		};
	}

	get kafkaBroker(): string {
		const host = this.config.get<string>('KAFKA_HOST') || 'kafka';
		const port = this.config.get<number>('KAFKA_PORT') || 9092;
		return `${host}:${port}`;
	}

	get rustfs() {
		return {
			endpoint: this.config.get<string>(
				'RUSTFS_ENDPOINT',
				'http://rustfs:9000',
			),
			bucket: this.config.get<string>('RUSTFS_BUCKET', 'gatuno-files'),
			publicUrl: this.config.get<string>('RUSTFS_PUBLIC_URL', ''),
			region: this.config.get<string>('RUSTFS_REGION', 'us-east-1'),
			accessKeyId: this.config.get<string>('RUSTFS_ACCESS_KEY_ID', ''),
			secretAccessKey: this.config.get<string>(
				'RUSTFS_SECRET_ACCESS_KEY',
				'',
			),
		};
	}

	get rustfsPublicUrl(): string {
		return (
			this.config.get<string>('RUSTFS_PUBLIC_URL') ||
			`${this.apiUrl}/api/data`
		);
	}

	get meili(): MeiliConfig {
		return new MeiliConfig(
			this.config.get<string>('MEILI_HOST') || 'http://meilisearch:7700',
			this.config.get<string>('MEILI_MASTER_KEY') || '',
		);
	}

	get nanomq() {
		return {
			host: this.config.get<string>('NANOMQ_HOST') || 'nanomq',
			port: this.config.get<number>('NANOMQ_PORT') || 1883,
		};
	}

	/** Broker port and TLS flag told to clients. An advertised, public or TLS port 0 tells them nothing. */
	get advertisedBroker(): { port: number; tls: boolean } | undefined {
		const tls =
			this.optional<boolean>('NANOMQ_ADVERTISED_TLS') ??
			this.optional<boolean>('NANOMQ_TLS_ENABLED') ??
			false;
		const port =
			this.optional<number>('NANOMQ_ADVERTISED_PORT') ??
			(tls
				? (this.optional<number>('NANOMQ_TLS_PORT') ?? 8884)
				: (this.optional<number>('NANOMQ_PUBLIC_PORT') ??
					this.nanomq.port));

		return port === 0 ? undefined : { port, tls };
	}

	// Compose passes an unset variable as empty text.
	private optional<T>(key: string): T | undefined {
		const value = this.config.get<T | ''>(key);
		return value === '' ? undefined : value;
	}

	get android() {
		const appsJson = this.config.get<string>('ANDROID_APPS');
		if (appsJson) {
			try {
				const parsed = JSON.parse(appsJson) as Record<
					string,
					unknown
				>[];
				if (Array.isArray(parsed)) {
					return parsed as {
						packageName: string;
						sha256Fingerprints: string[];
					}[];
				}
				this.logger.warn('ANDROID_APPS is not an array.');
			} catch (_e) {
				this.logger.error('Failed to parse ANDROID_APPS as JSON.');
			}
		}

		return [
			{
				packageName:
					this.config.get<string>('ANDROID_PACKAGE_NAME') ||
					'com.gatuno.app',
				sha256Fingerprints: this.parseCsv(
					this.config.get<string>('ANDROID_SHA256_FINGERPRINTS'),
				),
			},
		];
	}

	get enableSwagger(): boolean {
		return this.config.get<boolean>('ENABLE_SWAGGER') ?? false;
	}

	get smtp(): SmtpConfig {
		return new SmtpConfig(
			this.config.get<string>('SMTP_HOST') || '',
			this.config.get<number>('SMTP_PORT') || 1025,
			this.config.get<boolean>('SMTP_SECURE') ?? false,
			this.config.get<string>('SMTP_USER') || '',
			this.config.get<string>('SMTP_PASS') || '',
			this.config.get<string>('SMTP_FROM') || 'noreply@gatuno.app',
		);
	}

	get oauth() {
		return {
			google: {
				clientId: this.config.get<string>('GOOGLE_CLIENT_ID') || '',
				clientSecret:
					this.config.get<string>('GOOGLE_CLIENT_SECRET') || '',
				callbackUrl:
					this.config.get<string>('GOOGLE_CALLBACK_URL') ||
					`${this.apiUrl}/api/auth/google/callback`,
			},
			discord: {
				clientId: this.config.get<string>('DISCORD_CLIENT_ID') || '',
				clientSecret:
					this.config.get<string>('DISCORD_CLIENT_SECRET') || '',
				callbackUrl:
					this.config.get<string>('DISCORD_CALLBACK_URL') ||
					`${this.apiUrl}/api/auth/discord/callback`,
			},
			github: {
				clientId: this.config.get<string>('GITHUB_CLIENT_ID') || '',
				clientSecret:
					this.config.get<string>('GITHUB_CLIENT_SECRET') || '',
				callbackUrl:
					this.config.get<string>('GITHUB_CALLBACK_URL') ||
					`${this.apiUrl}/api/auth/github/callback`,
			},
		};
	}

	get dashboard() {
		return {
			overviewTtlMinutes:
				this.config.get<number>('DASHBOARD_OVERVIEW_TTL_MINUTES') || 10,
		};
	}

	get fileCleanup() {
		return {
			enabled: this.config.get<boolean>('FILE_CLEANUP_ENABLED') ?? true,
			retentionDays:
				this.config.get<number>('FILE_CLEANUP_RETENTION_DAYS') || 7,
		};
	}

	get imageReprocessing() {
		return {
			enabled:
				this.config.get<boolean>('IMAGE_REPROCESSING_ENABLED') ?? true,
			cronExpression:
				this.config.get<string>('IMAGE_REPROCESSING_CRON') ||
				'0 3 * * *',
			batchSize:
				this.config.get<number>('IMAGE_REPROCESSING_BATCH_SIZE') || 200,
			stuckThresholdHours:
				this.config.get<number>(
					'IMAGE_REPROCESSING_STUCK_THRESHOLD_HOURS',
				) || 6,
		};
	}

	get webPush() {
		return {
			vapidPublicKey: this.config.get<string>('VAPID_PUBLIC_KEY') || '',
			vapidPrivateKey: this.config.get<string>('VAPID_PRIVATE_KEY') || '',
			vapidSubject: this.config.get<string>('VAPID_SUBJECT') || '',
			defaultIcon:
				this.config.get<string>('WEB_PUSH_DEFAULT_ICON') ||
				'/icons/icon-512x512.png',
			defaultBadge:
				this.config.get<string>('WEB_PUSH_DEFAULT_BADGE') ||
				'/icons/icon-96x96.png',
			notificationsUrl:
				this.config.get<string>('WEB_PUSH_NOTIFICATIONS_URL') ||
				'/home',
			bookRequestsUrl:
				this.config.get<string>('WEB_PUSH_BOOK_REQUESTS_URL') ||
				'/home',
			adminBookRequestsUrl:
				this.config.get<string>('WEB_PUSH_ADMIN_BOOK_REQUESTS_URL') ||
				'/home',
		};
	}
}
