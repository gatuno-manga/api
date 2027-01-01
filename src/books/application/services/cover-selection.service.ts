import {
	ICoverRepository,
	I_COVER_REPOSITORY,
} from '@books/application/ports/cover-repository.interface';
import { BookEvents } from '@books/domain/constants/events.constant';
import { Cover } from '@books/domain/entities/cover';
import { findPreferredCover } from '@books/domain/policies/cover-selection.policy';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { WebsiteService } from '@websites/application/services/website.service';

@Injectable()
export class CoverSelectionService {
	private readonly logger = new Logger(CoverSelectionService.name);

	constructor(
		@Inject(I_COVER_REPOSITORY)
		private readonly coverRepository: ICoverRepository,
		private readonly websiteService: WebsiteService,
		private readonly eventEmitter: EventEmitter2,
	) {}

	/**
	 * Shows the cover of the website with the highest `coverPriority`. A failure
	 * keeps the current cover and does not stop the update of the book.
	 */
	async selectPreferred(bookId: string): Promise<void> {
		try {
			await this.reselect(bookId);
		} catch (error) {
			this.logger.error(
				`Failed to choose the cover of book ${bookId}`,
				error,
			);
		}
	}

	private async reselect(bookId: string): Promise<void> {
		const covers = await this.coverRepository.findByBookId(
			bookId,
			'force_master',
		);
		const priorities = await this.prioritiesByHost(covers);
		const coverId = await this.coverRepository.reselect(bookId, (current) =>
			findPreferredCover(
				current,
				({ sourceUrl }) => priorities.get(this.hostOf(sourceUrl)) ?? 0,
			),
		);
		if (!coverId) return;

		this.eventEmitter.emit(BookEvents.COVER_SELECTED, { bookId, coverId });
	}

	private async prioritiesByHost(
		covers: Cover[],
	): Promise<Map<string, number>> {
		const hosts = new Set(
			covers.map(({ sourceUrl }) => this.hostOf(sourceUrl)),
		);
		hosts.delete('');
		const entries = await Promise.all(
			[...hosts].map(async (host): Promise<[string, number]> => {
				const website = await this.websiteService.getByUrl(host);
				return [host, website?.coverPriority ?? 0];
			}),
		);
		return new Map(entries);
	}

	private hostOf(url: string | null): string {
		return url && URL.canParse(url) ? new URL(url).hostname : '';
	}
}
