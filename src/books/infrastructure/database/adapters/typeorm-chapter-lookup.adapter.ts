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
		});

		return new Map(
			chapters.map((chapter) => [
				chapter.id.toLowerCase(),
				chapter.book.id.toLowerCase(),
			]),
		);
	}
}
