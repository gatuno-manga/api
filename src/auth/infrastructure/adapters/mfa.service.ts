import {
	createCipheriv,
	createDecipheriv,
	createHash,
	randomBytes,
} from 'node:crypto';
import { mfaAlreadyEnabled } from '@auth/application/errors/auth-error';
import { UserMfa } from '@auth/infrastructure/database/entities/user-mfa.entity';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
	BadRequestException,
	Inject,
	Injectable,
	UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Cache } from 'cache-manager';
import { authenticator } from 'otplib';
import { AppConfigService } from 'src/infrastructure/app-config/app-config.service';
import { PasswordEncryption } from 'src/infrastructure/encryption/password-encryption.provider';
import { User } from 'src/users/infrastructure/database/entities/user.entity';
import { Repository } from 'typeorm';

interface MfaStatusResult {
	totpEnabled: boolean;
	backupCodesRemaining: number;
}

@Injectable()
export class MfaService {
	constructor(
		@InjectRepository(UserMfa)
		private readonly userMfaRepository: Repository<UserMfa>,
		@InjectRepository(User)
		private readonly userRepository: Repository<User>,
		private readonly appConfig: AppConfigService,
		private readonly passwordEncryption: PasswordEncryption,
		@Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
	) {
		authenticator.options = {
			step: 30,
			window: 1,
		};
	}

	private getEncryptionKey(): Buffer {
		return createHash('sha256')
			.update(this.appConfig.security.mfaEncryptionSecret)
			.digest();
	}

	private encryptSecret(secret: string): string {
		const iv = randomBytes(12);
		const key = this.getEncryptionKey();
		const cipher = createCipheriv('aes-256-gcm', key, iv);
		const encrypted = Buffer.concat([
			cipher.update(secret, 'utf8'),
			cipher.final(),
		]);
		const authTag = cipher.getAuthTag();
		return `${iv.toString('hex')}.${authTag.toString('hex')}.${encrypted.toString('hex')}`;
	}

	private decryptSecret(payload: string): string {
		const [ivHex, tagHex, encryptedHex] = payload.split('.');
		if (!ivHex || !tagHex || !encryptedHex) {
			throw new BadRequestException('Invalid MFA secret format');
		}

		try {
			const key = this.getEncryptionKey();
			const decipher = createDecipheriv(
				'aes-256-gcm',
				key,
				Buffer.from(ivHex, 'hex'),
			);
			decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

			const decrypted = Buffer.concat([
				decipher.update(Buffer.from(encryptedHex, 'hex')),
				decipher.final(),
			]);

			return decrypted.toString('utf8');
		} catch (error) {
			throw new UnauthorizedException('Failed to decrypt MFA secret');
		}
	}

	private async getOrCreateConfig(userId: string): Promise<UserMfa> {
		const existing = await this.userMfaRepository.findOne({
			where: { userId },
		});
		if (existing) {
			return existing;
		}

		return this.userMfaRepository.save(
			this.userMfaRepository.create({
				userId,
				isTotpEnabled: false,
				totpSecretEncrypted: null,
				backupCodesHash: [],
				backupCodesUsed: 0,
				lastVerifiedAt: null,
			}),
		);
	}

	async isTotpEnabled(userId: string): Promise<boolean> {
		const config = await this.userMfaRepository.findOne({
			where: { userId, isTotpEnabled: true },
		});
		return Boolean(config);
	}

	async getStatus(userId: string): Promise<MfaStatusResult> {
		const config = await this.userMfaRepository.findOne({
			where: { userId },
		});
		if (!config) {
			return {
				totpEnabled: false,
				backupCodesRemaining: 0,
			};
		}

		return {
			totpEnabled: config.isTotpEnabled,
			backupCodesRemaining: config.backupCodesHash?.length ?? 0,
		};
	}

	async beginTotpSetup(
		userId: string,
	): Promise<{ secret: string; otpauthUri: string }> {
		const user = await this.userRepository.findOne({
			where: { id: userId },
			select: ['id', 'email'],
		});
		if (!user) {
			throw new UnauthorizedException('User not found');
		}

		const config = await this.getOrCreateConfig(userId);
		if (config.isTotpEnabled) {
			throw mfaAlreadyEnabled();
		}
		const secret = authenticator.generateSecret();
		const encryptedSecret = this.encryptSecret(secret);
		const otpauthUri = authenticator.keyuri(
			user.email,
			this.appConfig.security.mfaIssuerName,
			secret,
		);

		config.totpSecretEncrypted = encryptedSecret;
		config.isTotpEnabled = false;
		config.backupCodesHash = [];
		config.backupCodesUsed = 0;
		config.lastVerifiedAt = null;

		await this.userMfaRepository.save(config);
		return {
			secret,
			otpauthUri,
		};
	}

	private generateBackupCodes(): {
		plainCodes: string[];
		hashedCodes: string[];
	} {
		const plainCodes = Array.from({ length: 8 }, () => {
			const bytes = randomBytes(10).toString('hex').toUpperCase();
			return `${bytes.slice(0, 5)}-${bytes.slice(5, 10)}`;
		});

		const hashedCodes = plainCodes.map((code) =>
			createHash('sha256').update(code).digest('hex'),
		);

		return { plainCodes, hashedCodes };
	}

	private async checkAndLockTotp(
		userId: string,
		code: string,
	): Promise<void> {
		const cacheKey = `totp_used:${userId}:${code}`;
		const isUsed = await this.cacheManager.get(cacheKey);
		if (isUsed) {
			throw new UnauthorizedException('TOTP code already used');
		}
		await this.cacheManager.set(cacheKey, true, 30000);
	}

	async verifyTotpSetup(
		userId: string,
		code: string,
	): Promise<{ enabled: boolean; backupCodes: string[] }> {
		const config = await this.getOrCreateConfig(userId);
		if (!config.totpSecretEncrypted) {
			throw new BadRequestException('MFA setup not started');
		}

		const secret = this.decryptSecret(config.totpSecretEncrypted);
		let isValid = false;
		try {
			isValid = authenticator.verify({
				token: code,
				secret,
			});
		} catch {
			isValid = false;
		}

		if (!isValid) {
			throw new UnauthorizedException('Invalid MFA verification code');
		}

		await this.checkAndLockTotp(userId, code);

		const { plainCodes, hashedCodes } = this.generateBackupCodes();
		config.isTotpEnabled = true;
		config.backupCodesHash = hashedCodes;
		config.backupCodesUsed = 0;
		config.lastVerifiedAt = new Date();
		await this.userMfaRepository.save(config);

		return {
			enabled: true,
			backupCodes: plainCodes,
		};
	}

	private async consumeBackupCode(
		config: UserMfa,
		code: string,
	): Promise<boolean> {
		const backupCodes = config.backupCodesHash ?? [];
		const inputHash = createHash('sha256').update(code).digest('hex');

		for (let i = 0; i < backupCodes.length; i++) {
			const storedHash = backupCodes[i];
			let isMatch = false;

			if (storedHash.startsWith('$')) {
				isMatch = await this.passwordEncryption.compare(
					storedHash,
					code,
				);
			} else {
				isMatch = storedHash === inputHash;
			}

			if (isMatch) {
				backupCodes.splice(i, 1);
				config.backupCodesHash = backupCodes;
				config.backupCodesUsed = (config.backupCodesUsed ?? 0) + 1;
				config.lastVerifiedAt = new Date();
				await this.userMfaRepository.save(config);
				return true;
			}
		}

		return false;
	}

	async verifyLoginCode(userId: string, code: string): Promise<boolean> {
		const config = await this.userMfaRepository.findOne({
			where: { userId, isTotpEnabled: true },
		});

		if (!config?.totpSecretEncrypted) {
			return false;
		}

		try {
			const secret = this.decryptSecret(config.totpSecretEncrypted);
			const validTotp = authenticator.verify({
				token: code,
				secret,
			});

			if (validTotp) {
				await this.checkAndLockTotp(userId, code);
				config.lastVerifiedAt = new Date();
				await this.userMfaRepository.save(config);
				return true;
			}
		} catch (error) {
			// If decryption fails or TOTP check throws, ignore and fallback to backup codes
		}

		return this.consumeBackupCode(config, code.toUpperCase());
	}

	async disableTotp(userId: string, code: string): Promise<void> {
		const config = await this.userMfaRepository.findOne({
			where: { userId, isTotpEnabled: true },
		});
		if (!config) {
			throw new BadRequestException('MFA is not enabled');
		}

		const canDisable = await this.verifyLoginCode(userId, code);
		if (!canDisable) {
			throw new UnauthorizedException('Invalid MFA verification code');
		}

		config.isTotpEnabled = false;
		config.totpSecretEncrypted = null;
		config.backupCodesHash = [];
		config.lastVerifiedAt = null;
		await this.userMfaRepository.save(config);
	}
}
