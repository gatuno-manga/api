import {
	DashboardFilterDto,
	SensitiveContentFilter,
} from '@/dashboard/application/dto/dashboard-filter.dto';
import {
	DashboardRepositoryPort,
	DashboardStats,
} from '@/dashboard/application/ports/dashboard-repository.port';
import { Author } from '@books/infrastructure/database/entities/author.entity';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { SensitiveContent } from '@books/infrastructure/database/entities/sensitive-content.entity';
import { Tag } from '@books/infrastructure/database/entities/tags.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from '@users/infrastructure/database/entities/user.entity';
import { ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';

interface RawStatusCount {
	status: string | null;
	count: string;
}

type StatusCount = DashboardStats['status']['books'][number];

interface RawNameCount {
	name: string;
	count: string;
}

@Injectable()
export class TypeOrmDashboardAdapter implements DashboardRepositoryPort {
	constructor(
		@InjectRepository(Book)
		private readonly bookRepository: Repository<Book>,
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
		@InjectRepository(User)
		private readonly userRepository: Repository<User>,
		@InjectRepository(Page)
		private readonly pageRepository: Repository<Page>,
		@InjectRepository(Tag)
		private readonly tagRepository: Repository<Tag>,
		@InjectRepository(Author)
		private readonly authorRepository: Repository<Author>,
		@InjectRepository(SensitiveContent)
		private readonly sensitiveContentRepository: Repository<SensitiveContent>,
	) {}

	async getOverviewStats(
		filter?: DashboardFilterDto,
	): Promise<DashboardStats> {
		const sensitiveFilter =
			filter?.sensitiveContent || SensitiveContentFilter.ALL;

		const applySensitiveFilter = <T extends ObjectLiteral>(
			qb: SelectQueryBuilder<T>,
			alias = 'book',
		) => {
			if (sensitiveFilter === SensitiveContentFilter.EXCLUDE) {
				qb.andWhere((subQb) => {
					const subQuery = subQb
						.subQuery()
						.select('1')
						.from(
							'books_sensitive_content_sensitive_content',
							'bsc',
						)
						.where(`bsc.booksId = ${alias}.id`)
						.getQuery();
					return `NOT EXISTS ${subQuery}`;
				});
			} else if (sensitiveFilter === SensitiveContentFilter.ONLY) {
				qb.andWhere((subQb) => {
					const subQuery = subQb
						.subQuery()
						.select('1')
						.from(
							'books_sensitive_content_sensitive_content',
							'bsc',
						)
						.where(`bsc.booksId = ${alias}.id`)
						.getQuery();
					return `EXISTS ${subQuery}`;
				});
			}
		};

		// Not getCount(): with joins it counts DISTINCT ids, which is slow on
		// millions of pages, and these joins never repeat a page.
		const totalPagesQb = this.pageRepository
			.createQueryBuilder('page')
			.innerJoin('page.chapter', 'chapter')
			.innerJoin('chapter.book', 'book')
			.select('COUNT(*)', 'count');
		applySensitiveFilter(totalPagesQb);

		// Agrupar status de scraping dos livros
		const booksByStatusQb = this.bookRepository
			.createQueryBuilder('book')
			.select('book.scrapingStatus', 'status')
			.addSelect('COUNT(book.id)', 'count')
			.groupBy('book.scrapingStatus');
		applySensitiveFilter(booksByStatusQb);

		// Agrupar status de scraping dos capítulos
		const chaptersByStatusQb = this.chapterRepository
			.createQueryBuilder('chapter')
			.innerJoin('chapter.book', 'book')
			.select('chapter.scrapingStatus', 'status')
			.addSelect('COUNT(chapter.id)', 'count')
			.groupBy('chapter.scrapingStatus');
		applySensitiveFilter(chaptersByStatusQb);

		// Agrupar livros por conteúdo sensível
		const sensitiveContentDistributionQb = this.bookRepository
			.createQueryBuilder('book')
			.innerJoin('book.sensitiveContent', 'sc')
			.select('sc.name', 'name')
			.addSelect('COUNT(book.id)', 'count')
			.groupBy('sc.name');
		applySensitiveFilter(sensitiveContentDistributionQb);

		// Agrupar livros por tags (Top 10)
		const tagsDistributionQb = this.bookRepository
			.createQueryBuilder('book')
			.innerJoin('book.tags', 'tag')
			.select('tag.name', 'name')
			.addSelect('COUNT(book.id)', 'count')
			.groupBy('tag.name')
			.orderBy('count', 'DESC')
			.limit(10);
		applySensitiveFilter(tagsDistributionQb);

		const [
			totalUsers,
			totalTags,
			totalAuthors,
			totalSensitiveContent,
			totalPages,
			rawBooksByStatus,
			rawChaptersByStatus,
			sensitiveContentDistribution,
			tagsDistribution,
		] = await Promise.all([
			this.userRepository.count(),
			this.tagRepository.count(),
			this.authorRepository.count(),
			this.sensitiveContentRepository.count(),
			totalPagesQb.getRawOne<{ count: string }>(),
			booksByStatusQb.getRawMany<RawStatusCount>(),
			chaptersByStatusQb.getRawMany<RawStatusCount>(),
			sensitiveContentDistributionQb.getRawMany<RawNameCount>(),
			tagsDistributionQb.getRawMany<RawNameCount>(),
		]);

		const booksByStatus = this.toStatusCounts(rawBooksByStatus);
		const chaptersByStatus = this.toStatusCounts(rawChaptersByStatus);

		return {
			counts: {
				books: this.sumCounts(booksByStatus),
				chapters: this.sumCounts(chaptersByStatus),
				users: totalUsers,
				pages: Number.parseInt(totalPages?.count ?? '0', 10),
				tags: totalTags,
				authors: totalAuthors,
				sensitiveContent: totalSensitiveContent,
			},
			status: {
				books: booksByStatus,
				chapters: chaptersByStatus,
			},
			sensitiveContent: sensitiveContentDistribution.map((item) => ({
				name: item.name,
				count: Number.parseInt(item.count, 10),
			})),
			tags: tagsDistribution.map((item) => ({
				name: item.name,
				count: Number.parseInt(item.count, 10),
			})),
		};
	}

	private toStatusCounts(rows: RawStatusCount[]): StatusCount[] {
		return rows.map((row) => ({
			status: row.status || 'UNKNOWN',
			count: Number.parseInt(row.count, 10),
		}));
	}

	private sumCounts(counts: StatusCount[]): number {
		return counts.reduce((total, { count }) => total + count, 0);
	}
}
