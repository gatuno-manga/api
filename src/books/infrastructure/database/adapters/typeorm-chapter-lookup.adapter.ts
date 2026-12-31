import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IChapterLookup } from '@users/application/ports/chapter-lookup.interface';
import { In, Repository } from 'typeorm';

@Injectable()
export class TypeOrmChapterLookupAdapter implements IChapterLookup {
	constructor(
		@InjectRepository(Chapter)
		private readonly chapterRepository: Repository<Chapter>,
	) {}

	async findBookIds(chapterIds: string[]): Promise<Map<string, string>> {
		if (chapterIds.length === 0) {
			return new Map();
		}

		const chapters = await this.chapterRepository.find({
			where: { id: In(chapterIds) },
			relations: { book: true },
			select: { id: true, book: { id: true } },
			// A lagging replica would refuse a chapter created just now.
			comment: 'force_master',
		});

		// The join skips a soft-deleted book, whose chapters stay behind (#123).
		return new Map(
			chapters.flatMap(({ id, book }) =>
				book ? [[id.toLowerCase(), book.id.toLowerCase()]] : [],
			),
		);
	}
}
