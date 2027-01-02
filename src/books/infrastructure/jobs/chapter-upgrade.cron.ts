import { ChapterUpgradeService } from '@books/application/services/chapter-upgrade.service';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class ChapterUpgradeCron {
	private readonly logger = new Logger(ChapterUpgradeCron.name);

	constructor(
		private readonly chapterUpgradeService: ChapterUpgradeService,
	) {}

	@Cron(CronExpression.EVERY_HOUR, { name: 'chapter-upgrade-deadlines' })
	async enforceDeadlines(): Promise<void> {
		try {
			await this.chapterUpgradeService.enforceDeadlines();
		} catch (error) {
			this.logger.error('Failed to close the finished upgrades', error);
		}
	}
}
