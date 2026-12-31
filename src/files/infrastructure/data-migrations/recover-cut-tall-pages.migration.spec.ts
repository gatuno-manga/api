import { DataMigrationRunner } from '@/infrastructure/data-migrations/data-migration.runner';
import { I_PAGE_REPOSITORY } from '@books/application/ports/page-repository.interface';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { StorageBucket } from '@common/enum/storage-bucket.enum';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RecoverCutTallPagesMigration } from './recover-cut-tall-pages.migration';

describe('RecoverCutTallPagesMigration', () => {
	const runner = { register: jest.fn() };
	const pages = { find: jest.fn() };
	const pageRepository = { updateBatch: jest.fn() };
	const storage = { exists: jest.fn() };
	let migration: RecoverCutTallPagesMigration;

	const metadata = { width: 800, height: 10000 };
	const givenPages = (...paths: string[]) =>
		pages.find
			.mockResolvedValueOnce(
				paths.map((path, position) => ({
					id: position + 1,
					path,
					metadata,
				})),
			)
			.mockResolvedValue([]);
	const givenFiles = (...paths: string[]) =>
		storage.exists.mockImplementation(
			async (path: string, bucket: string) =>
				bucket === StorageBucket.BOOKS && paths.includes(path),
		);

	beforeEach(async () => {
		jest.resetAllMocks();
		const module = await Test.createTestingModule({
			providers: [
				RecoverCutTallPagesMigration,
				{ provide: DataMigrationRunner, useValue: runner },
				{ provide: getRepositoryToken(Page), useValue: pages },
				{ provide: I_PAGE_REPOSITORY, useValue: pageRepository },
				{ provide: 'STORAGE_PORT', useValue: storage },
			],
		}).compile();
		migration = module.get(RecoverCutTallPagesMigration);
	});

	it('is registered to run', () => {
		migration.onModuleInit();

		expect(runner.register).toHaveBeenCalledWith(migration);
	});

	it('restores every stored part, in order, and keeps the metadata of the first', async () => {
		givenPages('ab/x_part1.webp');
		givenFiles(
			'ab/x_part1.webp',
			'ab/x_part2.webp',
			'ab/x_part3.webp',
			'ab/x_part5.webp',
		);

		await migration.run();

		expect(pageRepository.updateBatch).toHaveBeenCalledTimes(1);
		expect(pageRepository.updateBatch).toHaveBeenCalledWith([
			{
				oldPath: 'ab/x_part1.webp',
				newPath: 'ab/x_part1.webp',
				parts: [
					{ path: 'ab/x_part1.webp', metadata },
					{ path: 'ab/x_part2.webp' },
					{ path: 'ab/x_part3.webp' },
				],
			},
		]);
	});

	it('leaves a page alone when its other parts are gone', async () => {
		givenPages('ab/x_part1.webp');
		givenFiles('ab/x_part1.webp');

		await migration.run();

		expect(pageRepository.updateBatch).not.toHaveBeenCalled();
	});

	it('goes on to the pages after the first batch', async () => {
		pages.find
			.mockResolvedValueOnce([{ id: 40, path: 'ab/x_part1.webp' }])
			.mockResolvedValueOnce([{ id: 90, path: 'cd/y_part1.webp' }])
			.mockResolvedValue([]);
		givenFiles('ab/x_part2.webp', 'cd/y_part2.webp');

		await migration.run();

		expect(pageRepository.updateBatch).toHaveBeenCalledTimes(2);
		expect(pages.find.mock.calls[1][0].where.id.value).toBe(40);
	});

	it('fails, to be retried, when the storage has none of the pages', async () => {
		givenPages('ab/x_part1.webp', 'ab/y_part1.webp');
		givenFiles();

		await expect(migration.run()).rejects.toThrow('None of the 2');
	});

	it('fails, to be retried, when the storage does not answer', async () => {
		givenPages('ab/x_part1.webp');
		storage.exists.mockRejectedValue(new Error('timeout'));

		await expect(migration.run()).rejects.toThrow('timeout');

		expect(pageRepository.updateBatch).not.toHaveBeenCalled();
	});

	it('finishes on a database with no tall page', async () => {
		givenPages();

		await expect(migration.run()).resolves.toBeUndefined();
	});
});
