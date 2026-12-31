import { MigrationInterface, QueryRunner } from 'typeorm';

/** The whole schema, for an empty database. Later changes go in new migrations. */
export class Baseline1798704018257 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		// Databases from before the migrations already have the tables. This is the
		// last one created below, so a half-created schema fails instead of passing.
		if (await queryRunner.hasTable('collection_books_relation')) return;

		await queryRunner.query(
			`CREATE TABLE \`data_migrations\` (\`name\` varchar(191) NOT NULL, \`durationMs\` int NOT NULL, \`executedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (\`name\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`websites\` (\`id\` varchar(36) NOT NULL, \`url\` varchar(255) NOT NULL, \`isActive\` tinyint NOT NULL DEFAULT 1, \`preScript\` text NULL, \`posScript\` text NULL, \`selector\` text NOT NULL, \`chapterListSelector\` text NULL, \`bookInfoExtractScript\` text NULL, \`newBookExtractScript\` text NULL, \`chapterExtractScript\` text NULL, \`concurrencyLimit\` int NULL, \`blacklistTerms\` json NULL, \`whitelistTerms\` json NULL, \`useNetworkInterception\` tinyint NOT NULL DEFAULT 1, \`useScreenshotMode\` tinyint NOT NULL DEFAULT 0, \`cookies\` json NULL, \`localStorage\` json NULL, \`sessionStorage\` json NULL, \`reloadAfterStorageInjection\` tinyint NOT NULL DEFAULT 0, \`enableAdaptiveTimeouts\` tinyint NOT NULL DEFAULT 1, \`timeoutMultipliers\` json NULL, \`useFlareSolverr\` tinyint NOT NULL DEFAULT 0, \`proxyUrl\` text NULL, \`headers\` json NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`alternative_titles\` (\`id\` varchar(36) NOT NULL, \`title\` varchar(500) NOT NULL, \`languageCode\` varchar(10) NULL, \`rank\` int NOT NULL DEFAULT '0', \`bookId\` varchar(36) NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`author_biographies\` (\`id\` varchar(36) NOT NULL, \`biography\` text NOT NULL, \`languageCode\` varchar(10) NOT NULL, \`rank\` int NOT NULL DEFAULT '0', \`authorId\` varchar(36) NOT NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`authors\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(255) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`book_descriptions\` (\`id\` varchar(36) NOT NULL, \`description\` text NOT NULL, \`languageCode\` varchar(10) NOT NULL, \`rank\` int NOT NULL DEFAULT '0', \`bookId\` varchar(36) NOT NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`permissions\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(255) NOT NULL, \`description\` varchar(255) NULL, UNIQUE INDEX \`IDX_48ce552495d14eae9b187bb671\` (\`name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`roles\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(255) NOT NULL, \`maxWeightSensitiveContent\` int NOT NULL DEFAULT '0', UNIQUE INDEX \`IDX_648e3f5447f725579d7d4ffdfb\` (\`name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`user_groups\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(255) NOT NULL, \`description\` varchar(255) NULL, \`defaultMaxWeightSensitiveContent\` int NOT NULL DEFAULT '4', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX \`IDX_cfdb13ccb9e22f9108f4298301\` (\`name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`user_images\` (\`id\` varchar(36) NOT NULL, \`path\` varchar(255) NOT NULL, \`metadata\` json NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`users\` (\`id\` varchar(36) NOT NULL, \`userName\` varchar(255) NOT NULL, \`name\` varchar(255) NULL, \`email\` varchar(255) NOT NULL, \`password\` varchar(255) NULL, \`googleId\` varchar(255) NULL, \`discordId\` varchar(255) NULL, \`githubId\` varchar(255) NULL, \`maxWeightSensitiveContent\` int NOT NULL DEFAULT '0', \`isBanned\` tinyint NOT NULL DEFAULT 0, \`suspendedUntil\` datetime NULL, \`suspensionReason\` varchar(255) NULL, \`preferredLanguage\` varchar(10) NOT NULL DEFAULT 'pt-BR', \`contentLanguages\` text NULL, \`preferences\` json NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`profilePictureId\` varchar(36) NULL, \`profileBannerId\` varchar(36) NULL, UNIQUE INDEX \`IDX_97672ac88f789774dd47f7c8be\` (\`email\`), UNIQUE INDEX \`IDX_f382af58ab36057334fb262efd\` (\`googleId\`), UNIQUE INDEX \`IDX_ae4a93a6b25195ccc2a97e13f0\` (\`discordId\`), UNIQUE INDEX \`IDX_42148de213279d66bf94b363bf\` (\`githubId\`), UNIQUE INDEX \`REL_f127c2c8d3618ee635c96c68c4\` (\`profilePictureId\`), UNIQUE INDEX \`REL_a9d81e5d2721a3b44967dc89a4\` (\`profileBannerId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`chapter_comments\` (\`id\` varchar(36) NOT NULL, \`user_name\` varchar(255) NOT NULL, \`content\` text NOT NULL, \`isPublic\` tinyint NOT NULL DEFAULT 1, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, \`chapter_id\` varchar(36) NULL, \`user_id\` varchar(36) NULL, \`parent_id\` varchar(36) NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`pages\` (\`id\` int NOT NULL AUTO_INCREMENT, \`index\` int NOT NULL, \`path\` varchar(255) NOT NULL, \`metadata\` json NULL, \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, \`chapterId\` varchar(36) NULL, UNIQUE INDEX \`IDX_72b7b708e3b9bb14175da8387b\` (\`index\`, \`chapterId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`chapters\` (\`id\` varchar(36) NOT NULL, \`title\` varchar(255) NULL, \`languageCode\` varchar(10) NOT NULL DEFAULT 'pt-BR', \`originalUrl\` varchar(500) NULL, \`index\` decimal(15,5) NOT NULL, \`specificSelector\` varchar(255) NULL, \`contentType\` enum ('image', 'text', 'document') NOT NULL DEFAULT 'image', \`content\` longtext NULL, \`contentFormat\` enum ('markdown', 'html', 'plain') NULL, \`documentPath\` varchar(500) NULL, \`documentFormat\` enum ('pdf', 'epub') NULL, \`scrapingStatus\` enum ('process', 'ready', 'error') NULL, \`retries\` int NOT NULL DEFAULT '0', \`isFinal\` tinyint NOT NULL DEFAULT 0, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, \`bookId\` varchar(36) NULL, UNIQUE INDEX \`IDX_8f3bcb4ed88fbe3d9f14f0465a\` (\`index\`, \`languageCode\`, \`bookId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`covers\` (\`id\` varchar(36) NOT NULL, \`url\` varchar(255) NOT NULL, \`title\` varchar(255) NOT NULL, \`index\` int NOT NULL DEFAULT '0', \`metadata\` json NULL, \`variants\` json NULL, \`imageHash\` varchar(255) NULL, \`originalUrl\` text NULL, \`selected\` tinyint NOT NULL DEFAULT 0, \`scrapingStatus\` enum ('process', 'ready', 'error') NULL, \`retries\` int NOT NULL DEFAULT '0', \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, \`bookId\` varchar(36) NULL, INDEX \`IDX_d6a76fce0e875ad9748789d3b0\` (\`imageHash\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`sensitive_content\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(255) NOT NULL, \`altNames\` json NULL, \`aliases\` json NULL, \`weight\` int UNSIGNED NOT NULL DEFAULT '0', UNIQUE INDEX \`IDX_a142d7fe5faf3dc99279c36476\` (\`name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`tags\` (\`id\` varchar(36) NOT NULL, \`name\` varchar(255) NOT NULL, \`altNames\` json NULL, \`aliases\` json NULL, \`description\` text NULL, UNIQUE INDEX \`IDX_d90243459a697eadb8ad56e909\` (\`name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`books\` (\`id\` varchar(36) NOT NULL, \`title\` varchar(500) NOT NULL, \`searchTerms\` json NULL, \`type\` enum ('manga', 'manhwa', 'manhua', 'book', 'other') NOT NULL DEFAULT 'book', \`originalUrl\` json NULL, \`publication\` int NULL, \`scrapingStatus\` enum ('process', 'ready', 'error') NOT NULL DEFAULT 'ready', \`publicationStatus\` enum ('ONGOING', 'COMPLETED', 'CANCELLED', 'HIATUS') NOT NULL DEFAULT 'ONGOING', \`autoUpdate\` tinyint NOT NULL DEFAULT 0, \`lastChapterAddedAt\` datetime NULL, \`nextScrapeAt\` datetime NULL, \`completedCheckCount\` int NOT NULL DEFAULT '0', \`originalLanguageCode\` varchar(10) NULL, \`availableChapterLanguages\` text NULL, \`allowedScrapingLanguages\` text NULL, \`chaptersPerLanguage\` json NULL, \`totalChapters\` int NOT NULL DEFAULT '0', \`availableFormats\` text NULL, \`alternative_titles_text\` text NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, FULLTEXT INDEX \`IDX_7293cfd9785b223c00eaaeab32\` (\`title\`, \`alternative_titles_text\`), INDEX \`IDX_f8b6ad5ace149133556e233355\` (\`deletedAt\`), INDEX \`IDX_bf20a3d4cdb6c6218a4e7c59ae\` (\`createdAt\`), INDEX \`IDX_a1f32beb8fc91e43ff04a8a719\` (\`scrapingStatus\`), INDEX \`IDX_b013719ef11552c7dcca4ffed8\` (\`type\`), INDEX \`IDX_3cd818eaf734a9d8814843f119\` (\`title\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`access_policies\` (\`id\` varchar(36) NOT NULL, \`effect\` enum ('allow', 'deny') NOT NULL, \`scope\` enum ('global', 'book', 'tag', 'sensitive_content') NOT NULL, \`targetUserId\` varchar(36) NULL, \`targetGroupId\` varchar(36) NULL, \`bookId\` varchar(36) NULL, \`tagId\` varchar(36) NULL, \`sensitiveContentId\` varchar(36) NULL, \`isActive\` tinyint NOT NULL DEFAULT 1, \`overrideMaxWeightSensitiveContent\` int NULL, \`reason\` text NULL, \`expiresAt\` datetime NULL, \`createdByUserId\` varchar(36) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`reading_progress\` (\`id\` varchar(36) NOT NULL, \`userId\` varchar(255) NOT NULL, \`chapterId\` varchar(255) NOT NULL, \`bookId\` varchar(255) NOT NULL, \`pageIndex\` int NOT NULL DEFAULT '0', \`totalPages\` int NOT NULL DEFAULT '0', \`completed\` tinyint NOT NULL DEFAULT 0, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, UNIQUE INDEX \`IDX_cc8ad9432ce2a0ef57d61c961a\` (\`userId\`, \`chapterId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`saved_pages\` (\`id\` varchar(36) NOT NULL, \`comment\` text NULL, \`isPublic\` tinyint NOT NULL DEFAULT 0, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, \`user_id\` varchar(36) NULL, \`page_id\` int NULL, \`chapter_id\` varchar(36) NULL, \`book_id\` varchar(36) NULL, UNIQUE INDEX \`IDX_7e27de89f242307c73bba65411\` (\`user_id\`, \`page_id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`web_push_subscriptions\` (\`id\` varchar(36) NOT NULL, \`userId\` varchar(255) NOT NULL, \`endpoint\` text NOT NULL, \`p256dh\` varchar(255) NOT NULL, \`auth\` varchar(255) NOT NULL, \`deviceAgent\` varchar(255) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`reviews\` (\`userId\` varchar(255) NOT NULL, \`bookId\` varchar(255) NOT NULL, \`rating\` int NOT NULL, \`content\` text NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`userId\`, \`bookId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`subscriptions\` (\`userId\` varchar(255) NOT NULL, \`bookId\` varchar(255) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), PRIMARY KEY (\`userId\`, \`bookId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`user_book_customizations\` (\`userId\` varchar(255) NOT NULL, \`bookId\` varchar(255) NOT NULL, \`customTitle\` varchar(500) NULL, \`customCoverUrl\` varchar(1000) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_USER_BOOK_CUST\` (\`userId\`, \`bookId\`), PRIMARY KEY (\`userId\`, \`bookId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`favorites\` (\`userId\` varchar(255) NOT NULL, \`bookId\` varchar(255) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, INDEX \`IDX_FAVORITES_PAGINATION\` (\`userId\`, \`createdAt\`, \`bookId\`), PRIMARY KEY (\`userId\`, \`bookId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`collections\` (\`id\` varchar(36) NOT NULL, \`title\` varchar(255) NOT NULL, \`description\` text NULL, \`coverUrl\` varchar(255) NULL, \`visibility\` enum ('PRIVATE', 'PUBLIC', 'SHARED') NOT NULL, \`userId\` varchar(255) NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, \`ownerId\` varchar(36) NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`book_relationships\` (\`id\` varchar(36) NOT NULL, \`sourceBookId\` varchar(36) NOT NULL, \`targetBookId\` varchar(36) NOT NULL, \`relationType\` enum ('sequence', 'spin-off', 'doujinshi', 'same-franchise', 'related', 'adaptation', 'crossover') NOT NULL, \`isBidirectional\` tinyint NOT NULL DEFAULT 0, \`order\` int NULL, \`metadata\` json NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), \`deletedAt\` datetime(6) NULL, UNIQUE INDEX \`IDX_ebfd338cdf240945caa772008d\` (\`sourceBookId\`, \`targetBookId\`, \`relationType\`), INDEX \`IDX_825022ec03d562a595dd33e1b1\` (\`deletedAt\`), INDEX \`IDX_02018ff26440ff0fc3b692251d\` (\`relationType\`), INDEX \`IDX_7c863a1a73958c74e5b0c34ad0\` (\`targetBookId\`), INDEX \`IDX_29dd47576b7b99b7c2d107a220\` (\`sourceBookId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`chapters_read\` (\`id\` int NOT NULL AUTO_INCREMENT, \`readAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`userId\` varchar(36) NULL, \`chapterId\` varchar(36) NULL, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`book_requests\` (\`id\` varchar(36) NOT NULL, \`user_id\` varchar(255) NOT NULL, \`title\` varchar(255) NOT NULL, \`url\` varchar(255) NOT NULL, \`reason\` text NULL, \`status\` enum ('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING', \`admin_id\` varchar(36) NULL, \`rejection_message\` text NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`auth_audit_logs\` (\`id\` varchar(36) NOT NULL, \`userId\` varchar(36) NULL, \`event\` varchar(80) NOT NULL, \`success\` tinyint NOT NULL DEFAULT 1, \`sessionId\` varchar(64) NULL, \`authMethod\` varchar(32) NULL, \`riskLevel\` varchar(16) NULL, \`deviceId\` varchar(120) NULL, \`deviceLabel\` varchar(255) NULL, \`clientPlatform\` varchar(64) NULL, \`ipAddress\` varchar(64) NULL, \`userAgent\` varchar(1024) NULL, \`metadata\` json NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), INDEX \`IDX_2443514e8166e9509a0b6768ce\` (\`event\`, \`createdAt\`), INDEX \`IDX_0e0a354366a360dd935f762cbb\` (\`userId\`, \`createdAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`auth_sessions\` (\`id\` varchar(64) NOT NULL, \`userId\` varchar(36) NOT NULL, \`refreshTokenJti\` varchar(120) NOT NULL, \`refreshTokenFamilyId\` varchar(120) NULL, \`sessionFingerprint\` varchar(255) NULL, \`deviceId\` varchar(120) NULL, \`deviceLabel\` varchar(255) NULL, \`clientPlatform\` varchar(64) NULL, \`ipAddress\` varchar(64) NULL, \`userAgent\` varchar(1024) NULL, \`authMethod\` varchar(32) NOT NULL DEFAULT 'password', \`mfaVerified\` tinyint NOT NULL DEFAULT 0, \`riskLevel\` varchar(16) NOT NULL DEFAULT 'low', \`revokedAt\` datetime NULL, \`revokeReason\` varchar(255) NULL, \`lastSeenAt\` datetime NOT NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX \`IDX_47fcd32e29577f8fc03f70e46a\` (\`refreshTokenJti\`), INDEX \`IDX_3ad4d117fdd5e623c49e54fb18\` (\`userId\`, \`sessionFingerprint\`), INDEX \`IDX_7939a9f08c3bb6f5e84a93a1c4\` (\`userId\`, \`revokedAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`auth_login_api_keys\` (\`id\` varchar(36) NOT NULL, \`userId\` varchar(36) NOT NULL, \`keyHash\` varchar(255) NOT NULL, \`singleUse\` tinyint NOT NULL DEFAULT 0, \`expiresAt\` datetime NOT NULL, \`usedAt\` datetime NULL, \`lastUsedAt\` datetime NULL, \`revokedAt\` datetime NULL, \`createdByUserId\` varchar(36) NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), INDEX \`IDX_ba63bf6b7b7b6933643dab4cac\` (\`createdByUserId\`, \`createdAt\`), INDEX \`IDX_37ccab1aa29a215fe819117d13\` (\`userId\`, \`expiresAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`auth_user_mfa\` (\`id\` varchar(36) NOT NULL, \`userId\` varchar(36) NOT NULL, \`totpSecretEncrypted\` text NULL, \`isTotpEnabled\` tinyint NOT NULL DEFAULT 0, \`backupCodesHash\` json NULL, \`backupCodesUsed\` int NOT NULL DEFAULT '0', \`lastVerifiedAt\` datetime NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX \`IDX_08750accaa570ea1c80d9a4b3f\` (\`userId\`), UNIQUE INDEX \`REL_08750accaa570ea1c80d9a4b3f\` (\`userId\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`auth_webauthn_credentials\` (\`id\` varchar(36) NOT NULL, \`userId\` varchar(36) NOT NULL, \`credentialId\` varchar(512) NOT NULL, \`publicKey\` text NOT NULL, \`counter\` int NOT NULL DEFAULT '0', \`transports\` text NULL, \`deviceType\` varchar(64) NULL, \`backedUp\` tinyint NOT NULL DEFAULT 0, \`name\` varchar(255) NULL, \`lastUsedAt\` datetime NULL, \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), \`updatedAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6), UNIQUE INDEX \`IDX_34acfc46b6123daa4eb1c886a7\` (\`credentialId\`), INDEX \`IDX_6a3b275494122ac777a77535fc\` (\`userId\`, \`createdAt\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`roles_permissions\` (\`rolesId\` varchar(36) NOT NULL, \`permissionsId\` varchar(36) NOT NULL, INDEX \`IDX_bf98d8fd47610db71dfc5a4a5f\` (\`rolesId\`), INDEX \`IDX_f25fd350775094ceb3a02c1468\` (\`permissionsId\`), PRIMARY KEY (\`rolesId\`, \`permissionsId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`users_roles\` (\`usersId\` varchar(36) NOT NULL, \`rolesId\` varchar(36) NOT NULL, INDEX \`IDX_deeb1fe94ce2d111a6695a2880\` (\`usersId\`), INDEX \`IDX_21db462422f1f97519a29041da\` (\`rolesId\`), PRIMARY KEY (\`usersId\`, \`rolesId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`users_groups\` (\`usersId\` varchar(36) NOT NULL, \`userGroupsId\` varchar(36) NOT NULL, INDEX \`IDX_de4f488ecb190803247ca6e2e8\` (\`usersId\`), INDEX \`IDX_4ecfc662e42e056baa85dba5fb\` (\`userGroupsId\`), PRIMARY KEY (\`usersId\`, \`userGroupsId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`books_sensitive_content_sensitive_content\` (\`booksId\` varchar(36) NOT NULL, \`sensitiveContentId\` varchar(36) NOT NULL, INDEX \`IDX_93c9cd97e5b98819d08aba1dbb\` (\`booksId\`), INDEX \`IDX_89f749c4b88f896c08c76cc606\` (\`sensitiveContentId\`), PRIMARY KEY (\`booksId\`, \`sensitiveContentId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`books_tags_tags\` (\`booksId\` varchar(36) NOT NULL, \`tagsId\` varchar(36) NOT NULL, INDEX \`IDX_23434a688f0f830f3e9e17d652\` (\`booksId\`), INDEX \`IDX_c5f004639bb945032dbdebf984\` (\`tagsId\`), PRIMARY KEY (\`booksId\`, \`tagsId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`books_authors_authors\` (\`booksId\` varchar(36) NOT NULL, \`authorsId\` varchar(36) NOT NULL, INDEX \`IDX_25a2cff0aa5b6d28dfbfd1f40c\` (\`booksId\`), INDEX \`IDX_5869907ade47c42570389388d2\` (\`authorsId\`), PRIMARY KEY (\`booksId\`, \`authorsId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`collection_collaborators\` (\`collectionId\` varchar(36) NOT NULL, \`userId\` varchar(36) NOT NULL, INDEX \`IDX_ddac138e0a6c047886f06a0e79\` (\`collectionId\`), INDEX \`IDX_ceb2a31667aaa14f2391250855\` (\`userId\`), PRIMARY KEY (\`collectionId\`, \`userId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`CREATE TABLE \`collection_books_relation\` (\`collectionId\` varchar(36) NOT NULL, \`bookId\` varchar(36) NOT NULL, INDEX \`IDX_b3c8429a2f25e71780a3887a3a\` (\`collectionId\`), INDEX \`IDX_a39414ba4e530d0e0a76e69ada\` (\`bookId\`), PRIMARY KEY (\`collectionId\`, \`bookId\`)) ENGINE=InnoDB`,
		);
		await queryRunner.query(
			`ALTER TABLE \`alternative_titles\` ADD CONSTRAINT \`FK_a198debc508911d1398e0001881\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`author_biographies\` ADD CONSTRAINT \`FK_06aa4d1947cc5af8f878ff1852f\` FOREIGN KEY (\`authorId\`) REFERENCES \`authors\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`book_descriptions\` ADD CONSTRAINT \`FK_70d92ca35fbb0713cc9eedc0966\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`users\` ADD CONSTRAINT \`FK_f127c2c8d3618ee635c96c68c4b\` FOREIGN KEY (\`profilePictureId\`) REFERENCES \`user_images\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`users\` ADD CONSTRAINT \`FK_a9d81e5d2721a3b44967dc89a4b\` FOREIGN KEY (\`profileBannerId\`) REFERENCES \`user_images\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`chapter_comments\` ADD CONSTRAINT \`FK_1350746cd8b4bce00ba6e4cb0e2\` FOREIGN KEY (\`chapter_id\`) REFERENCES \`chapters\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`chapter_comments\` ADD CONSTRAINT \`FK_672d30840d17b2d7039dd8d1ae1\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`chapter_comments\` ADD CONSTRAINT \`FK_b45ad7b530a6cf102f4b92f8d27\` FOREIGN KEY (\`parent_id\`) REFERENCES \`chapter_comments\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`pages\` ADD CONSTRAINT \`FK_ff5d10b3ea5b3295cf2ac4f24e4\` FOREIGN KEY (\`chapterId\`) REFERENCES \`chapters\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`chapters\` ADD CONSTRAINT \`FK_5cf992b9dd708a70e97bbdf578c\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`covers\` ADD CONSTRAINT \`FK_17af92fd5dab558457007dcb17f\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`access_policies\` ADD CONSTRAINT \`FK_f6e55482464f59d78f274871afc\` FOREIGN KEY (\`targetUserId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`access_policies\` ADD CONSTRAINT \`FK_23893c595f8205bd8ee2fadc76a\` FOREIGN KEY (\`targetGroupId\`) REFERENCES \`user_groups\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`access_policies\` ADD CONSTRAINT \`FK_756eea0396d77532f7205e8f57f\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`access_policies\` ADD CONSTRAINT \`FK_58c5f006204a3239e3735420538\` FOREIGN KEY (\`tagId\`) REFERENCES \`tags\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`access_policies\` ADD CONSTRAINT \`FK_af50d2ea9c00bf00b33842c9127\` FOREIGN KEY (\`sensitiveContentId\`) REFERENCES \`sensitive_content\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`access_policies\` ADD CONSTRAINT \`FK_ce058bcf755b9b48445ac8b6b37\` FOREIGN KEY (\`createdByUserId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`reading_progress\` ADD CONSTRAINT \`FK_852b07cc623a0b04f6d44edf092\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`saved_pages\` ADD CONSTRAINT \`FK_f59c1611dd7113bb421d202ba3a\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`saved_pages\` ADD CONSTRAINT \`FK_c10d91ba479a8563b4469e98238\` FOREIGN KEY (\`page_id\`) REFERENCES \`pages\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`saved_pages\` ADD CONSTRAINT \`FK_295c46fa0afd0a6918c2bc66666\` FOREIGN KEY (\`chapter_id\`) REFERENCES \`chapters\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`saved_pages\` ADD CONSTRAINT \`FK_e19dfebe08b70b54e5188e367b5\` FOREIGN KEY (\`book_id\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`web_push_subscriptions\` ADD CONSTRAINT \`FK_2f7e016b74a8907afb89b267b0a\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`reviews\` ADD CONSTRAINT \`FK_7ed5659e7139fc8bc039198cc1f\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`reviews\` ADD CONSTRAINT \`FK_cab4e55252a9c18a27e81415299\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`subscriptions\` ADD CONSTRAINT \`FK_fbdba4e2ac694cf8c9cecf4dc84\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`subscriptions\` ADD CONSTRAINT \`FK_6af55b73ed4b0240ad848c0bd54\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`user_book_customizations\` ADD CONSTRAINT \`FK_751899409d7bbac93710ad18b4f\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`user_book_customizations\` ADD CONSTRAINT \`FK_c5cf14535d480d1caa9bfcdf771\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`favorites\` ADD CONSTRAINT \`FK_e747534006c6e3c2f09939da60f\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`favorites\` ADD CONSTRAINT \`FK_5de72faa7fa33dcf03c769238dd\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`collections\` ADD CONSTRAINT \`FK_e72506486c9db21a8e9ec5842e1\` FOREIGN KEY (\`ownerId\`) REFERENCES \`users\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`book_relationships\` ADD CONSTRAINT \`FK_29dd47576b7b99b7c2d107a2206\` FOREIGN KEY (\`sourceBookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`book_relationships\` ADD CONSTRAINT \`FK_7c863a1a73958c74e5b0c34ad0a\` FOREIGN KEY (\`targetBookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`chapters_read\` ADD CONSTRAINT \`FK_01e141e69465186d4a63d5a89a1\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`chapters_read\` ADD CONSTRAINT \`FK_dd41b6c4a6bba0e4d5027b4719f\` FOREIGN KEY (\`chapterId\`) REFERENCES \`chapters\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`book_requests\` ADD CONSTRAINT \`FK_b01917928d21503f2d5a8bda22a\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`book_requests\` ADD CONSTRAINT \`FK_25ab3f0ce9d950e1bea3110ae8f\` FOREIGN KEY (\`admin_id\`) REFERENCES \`users\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`auth_audit_logs\` ADD CONSTRAINT \`FK_7f11cf3b259c89a8395b6c94df2\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`auth_sessions\` ADD CONSTRAINT \`FK_925b24d7fc2f9324ce972aee025\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`auth_login_api_keys\` ADD CONSTRAINT \`FK_1a07d83d68719b2040b650a9451\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`auth_login_api_keys\` ADD CONSTRAINT \`FK_60dde33bd90f3af68d50f7fae9a\` FOREIGN KEY (\`createdByUserId\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`auth_user_mfa\` ADD CONSTRAINT \`FK_08750accaa570ea1c80d9a4b3f6\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`auth_webauthn_credentials\` ADD CONSTRAINT \`FK_98550f7f5b723e428a1dcd84393\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`roles_permissions\` ADD CONSTRAINT \`FK_bf98d8fd47610db71dfc5a4a5ff\` FOREIGN KEY (\`rolesId\`) REFERENCES \`roles\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`roles_permissions\` ADD CONSTRAINT \`FK_f25fd350775094ceb3a02c14681\` FOREIGN KEY (\`permissionsId\`) REFERENCES \`permissions\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`users_roles\` ADD CONSTRAINT \`FK_deeb1fe94ce2d111a6695a2880e\` FOREIGN KEY (\`usersId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`users_roles\` ADD CONSTRAINT \`FK_21db462422f1f97519a29041da0\` FOREIGN KEY (\`rolesId\`) REFERENCES \`roles\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`users_groups\` ADD CONSTRAINT \`FK_de4f488ecb190803247ca6e2e8a\` FOREIGN KEY (\`usersId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`users_groups\` ADD CONSTRAINT \`FK_4ecfc662e42e056baa85dba5fb0\` FOREIGN KEY (\`userGroupsId\`) REFERENCES \`user_groups\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`books_sensitive_content_sensitive_content\` ADD CONSTRAINT \`FK_93c9cd97e5b98819d08aba1dbbf\` FOREIGN KEY (\`booksId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`books_sensitive_content_sensitive_content\` ADD CONSTRAINT \`FK_89f749c4b88f896c08c76cc6060\` FOREIGN KEY (\`sensitiveContentId\`) REFERENCES \`sensitive_content\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`books_tags_tags\` ADD CONSTRAINT \`FK_23434a688f0f830f3e9e17d6524\` FOREIGN KEY (\`booksId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`books_tags_tags\` ADD CONSTRAINT \`FK_c5f004639bb945032dbdebf9842\` FOREIGN KEY (\`tagsId\`) REFERENCES \`tags\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`books_authors_authors\` ADD CONSTRAINT \`FK_25a2cff0aa5b6d28dfbfd1f40ca\` FOREIGN KEY (\`booksId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`books_authors_authors\` ADD CONSTRAINT \`FK_5869907ade47c42570389388d25\` FOREIGN KEY (\`authorsId\`) REFERENCES \`authors\`(\`id\`) ON DELETE NO ACTION ON UPDATE NO ACTION`,
		);
		await queryRunner.query(
			`ALTER TABLE \`collection_collaborators\` ADD CONSTRAINT \`FK_ddac138e0a6c047886f06a0e790\` FOREIGN KEY (\`collectionId\`) REFERENCES \`collections\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`collection_collaborators\` ADD CONSTRAINT \`FK_ceb2a31667aaa14f23912508551\` FOREIGN KEY (\`userId\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`collection_books_relation\` ADD CONSTRAINT \`FK_b3c8429a2f25e71780a3887a3a6\` FOREIGN KEY (\`collectionId\`) REFERENCES \`collections\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
		await queryRunner.query(
			`ALTER TABLE \`collection_books_relation\` ADD CONSTRAINT \`FK_a39414ba4e530d0e0a76e69ada6\` FOREIGN KEY (\`bookId\`) REFERENCES \`books\`(\`id\`) ON DELETE CASCADE ON UPDATE CASCADE`,
		);
	}

	public async down(): Promise<void> {
		throw new Error('Reverting the baseline would drop every table');
	}
}
