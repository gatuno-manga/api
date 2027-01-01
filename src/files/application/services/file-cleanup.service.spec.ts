import { AppConfigService } from '@/infrastructure/app-config/app-config.service';
import { Book } from '@books/infrastructure/database/entities/book.entity';
import { ChapterUpgradePage } from '@books/infrastructure/database/entities/chapter-upgrade-page.entity';
import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { Cover } from '@books/infrastructure/database/entities/cover.entity';
import { Page } from '@books/infrastructure/database/entities/page.entity';
import { StoragePort } from '@files/application/ports/storage.port';
import { STORED_FILE_REFERENCES_PORT } from '@files/application/ports/stored-file-references.port';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FileCleanupService } from './file-cleanup.service';

const OLD = new Date('2020-01-01');

describe('FileCleanupService (S3)', () => {
	let service: FileCleanupService;
	let mockStoragePort: jest.Mocked<StoragePort>;
	let mockPageRepository: any;
	let mockCoverRepository: any;
	let mockBookRepository: any;
	let mockChapterRepository: any;
	let mockUpgradePageRepository: any;
	let mockConfigService: any;
	let mockReferences: any;

	const queryRunner = {
		isTransactionActive: true,
		startTransaction: jest.fn(),
		rollbackTransaction: jest.fn(),
		release: jest.fn(),
		manager: { delete: jest.fn() },
	};

	beforeEach(async () => {
		const manager = {
			connection: { createQueryRunner: () => queryRunner },
		};
		mockPageRepository = {
			manager,
			target: 'page',
			find: jest.fn().mockResolvedValue([]),
			count: jest.fn().mockResolvedValue(0),
			remove: jest.fn().mockResolvedValue(undefined),
		};
		mockCoverRepository = {
			manager,
			target: 'cover',
			find: jest.fn().mockResolvedValue([]),
			count: jest.fn().mockResolvedValue(0),
			remove: jest.fn().mockResolvedValue(undefined),
		};
		mockBookRepository = {
			manager,
			target: 'book',
			find: jest.fn().mockResolvedValue([]),
			count: jest.fn().mockResolvedValue(0),
			remove: jest.fn().mockResolvedValue(undefined),
		};
		mockChapterRepository = {
			manager,
			target: 'chapter',
			find: jest.fn().mockResolvedValue([]),
			count: jest.fn().mockResolvedValue(0),
			remove: jest.fn().mockResolvedValue(undefined),
		};
		mockUpgradePageRepository = {
			find: jest.fn().mockResolvedValue([]),
		};
		mockConfigService = {
			fileCleanup: { retentionDays: 10 },
		};
		mockReferences = {
			findKeysInTexts: jest.fn().mockResolvedValue(new Set()),
			findReferenced: jest.fn().mockResolvedValue(new Set()),
		};
		mockStoragePort = {
			save: jest.fn(),
			delete: jest.fn(),
			exists: jest.fn(),
			getStats: jest.fn(),
			getBuffer: jest.fn(),
			listAllFiles: jest.fn(),
		};

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				FileCleanupService,
				{
					provide: getRepositoryToken(Page),
					useValue: mockPageRepository,
				},
				{
					provide: getRepositoryToken(Cover),
					useValue: mockCoverRepository,
				},
				{
					provide: getRepositoryToken(Book),
					useValue: mockBookRepository,
				},
				{
					provide: getRepositoryToken(Chapter),
					useValue: mockChapterRepository,
				},
				{
					provide: getRepositoryToken(ChapterUpgradePage),
					useValue: mockUpgradePageRepository,
				},
				{ provide: AppConfigService, useValue: mockConfigService },
				{ provide: 'STORAGE_PORT', useValue: mockStoragePort },
				{
					provide: STORED_FILE_REFERENCES_PORT,
					useValue: mockReferences,
				},
			],
		}).compile();

		service = module.get<FileCleanupService>(FileCleanupService);
	});

	afterEach(async () => {
		jest.resetAllMocks();
	});

	function storeFiles(
		byBucket: Record<string, { filename: string; mtime?: Date }[]>,
	) {
		mockStoragePort.listAllFiles.mockImplementation(async function* (
			bucket?: string,
		) {
			for (const file of byBucket[bucket ?? 'default'] ?? []) {
				yield { size: 100, mtime: OLD, ...file };
			}
		});
	}

	it('só considera órfão o arquivo sem referência no bucket em que está', async () => {
		storeFiles({
			books: [{ filename: 'ab/page.webp' }, { filename: 'cd/gone.webp' }],
			users: [{ filename: 'ab/page.webp' }],
			default: [{ filename: 'ef/legacy.webp' }],
		});
		mockReferences.findReferenced.mockResolvedValue(
			new Set(['books/ab/page.webp']),
		);

		const orphans = await service.findOrphanFiles();

		expect(orphans.map((o) => `${o.bucket}/${o.filename}`)).toEqual([
			'books/cd/gone.webp',
			'users/ab/page.webp',
		]);
	});

	it('não considera órfã a imagem usada dentro de um texto, nem a fonte dela em processamento', async () => {
		storeFiles({
			books: [{ filename: 'ab/text.webp' }],
			processing: [
				{ filename: 'ab/text.png' },
				{ filename: 'ab/unused.png' },
			],
		});
		mockReferences.findKeysInTexts.mockResolvedValue(
			new Set(['ab/text.webp']),
		);

		const orphans = await service.findOrphanFiles();

		expect(orphans.map((o) => `${o.bucket}/${o.filename}`)).toEqual([
			'processing/ab/unused.png',
		]);
	});

	// The text keeps the name that the image had before the file-processor split it.
	it('não considera órfãs as partes de uma imagem alta usada dentro de um texto', async () => {
		storeFiles({
			books: [
				{ filename: 'ab/text_part1.webp' },
				{ filename: 'ab/other_part1.webp' },
			],
		});
		mockReferences.findKeysInTexts.mockResolvedValue(
			new Set(['ab/text.webp']),
		);

		const orphans = await service.findOrphanFiles();

		expect(orphans.map(({ filename }) => filename)).toEqual([
			'ab/other_part1.webp',
		]);
	});

	it('não considera órfão o arquivo recente, cuja linha ainda pode ser gravada', async () => {
		storeFiles({ books: [{ filename: 'ab/new.webp', mtime: new Date() }] });

		expect(await service.findOrphanFiles()).toEqual([]);
	});

	it('encontra os órfãos além do primeiro lote', async () => {
		storeFiles({
			books: Array.from({ length: 2001 }, (_, index) => ({
				filename: `ab/${index}.webp`,
			})),
		});

		expect(await service.findOrphanFiles()).toHaveLength(2001);
	});

	it('apaga um arquivo avulso do bucket em que ele está', async () => {
		await service.deleteFile('processing/ab/1.jpg');

		expect(mockStoragePort.delete.mock.calls).toEqual([
			['ab/1.jpg', 'processing'],
		]);
	});

	it('apaga o órfão do bucket em que ele está', async () => {
		storeFiles({ users: [{ filename: 'ab/old.webp' }] });

		await service.cleanupOrphanFiles(false);

		expect(mockStoragePort.delete.mock.calls).toEqual([
			['ab/old.webp', 'users'],
		]);
	});

	describe('limpeza da lixeira', () => {
		beforeEach(() => {
			mockStoragePort.exists.mockResolvedValue(true);
			mockStoragePort.getStats.mockResolvedValue({
				filename: '',
				size: 10,
				mtime: OLD,
			});
		});

		/** Responde como o banco: a mesma linha volta até sair ou o cursor passar. */
		function keepRows(repository: any, rows: any[]) {
			repository.find.mockImplementation(
				async ({ where, withDeleted, order }: any) => {
					if (!where.deletedAt || !withDeleted) return [];
					expect(order).toEqual({ id: 'ASC' });
					return rows.filter(
						({ id, deletedAt = OLD }) =>
							deletedAt < where.deletedAt.value &&
							(!where.id || id > where.id.value),
					);
				},
			);
		}

		it('apaga a página do bucket em que o arquivo está', async () => {
			const stored = ['books/ab/final.webp', 'processing/cd/raw.jpg'];
			mockStoragePort.exists.mockImplementation(async (key, bucket) =>
				stored.includes(`${bucket}/${key}`),
			);
			mockStoragePort.getStats.mockImplementation(async (key, bucket) => {
				if (!stored.includes(`${bucket}/${key}`)) {
					throw new Error('NotFound');
				}
				return { filename: key, size: 10, mtime: OLD };
			});
			keepRows(mockPageRepository, [
				{ id: 1, path: 'ab/final.webp' },
				{ id: 2, path: 'processing/cd/raw.jpg' },
			]);

			const report = await service.cleanupOldDeletedFiles();

			expect(mockStoragePort.delete.mock.calls).toEqual([
				['ab/final.webp', 'books'],
				['cd/raw.jpg', 'processing'],
			]);
			expect(report.filesDeleted).toBe(2);
			expect(mockPageRepository.remove).toHaveBeenCalledTimes(2);
		});

		it('não apaga o que foi para a lixeira dentro do prazo de retenção', async () => {
			const daysAgo = (days: number) =>
				new Date(Date.now() - days * 24 * 60 * 60 * 1000);
			keepRows(mockPageRepository, [
				{ id: 1, path: 'ab/recent.webp', deletedAt: daysAgo(9) },
				{ id: 2, path: 'ab/expired.webp', deletedAt: daysAgo(11) },
			]);

			await service.cleanupOldDeletedFiles();

			expect(mockStoragePort.delete.mock.calls).toEqual([
				['ab/expired.webp', 'books'],
			]);
			expect(mockPageRepository.remove).toHaveBeenCalledTimes(1);
		});

		it('apaga também as variantes da capa', async () => {
			keepRows(mockCoverRepository, [
				{
					id: 'c1',
					url: 'ab/cover.webp',
					variants: [{ width: 320, path: 'ab/cover_320.webp' }],
				},
			]);

			await service.cleanupOldDeletedFiles();

			expect(mockStoragePort.delete.mock.calls).toEqual([
				['ab/cover.webp', 'books'],
				['ab/cover_320.webp', 'books'],
			]);
		});

		it.each(['page', 'cover', 'chapter', 'book'])(
			'termina em uma passada e conta o erro quando %s não pode ser removido',
			async (entityType) => {
				const repository = {
					page: mockPageRepository,
					cover: mockCoverRepository,
					chapter: mockChapterRepository,
					book: mockBookRepository,
				}[entityType];
				keepRows(repository, [{ id: 'x', path: 'a', url: 'a' }]);
				repository.remove.mockRejectedValue(new Error('foreign key'));

				const report = await service.cleanupOldDeletedFiles();

				expect(repository.remove).toHaveBeenCalledTimes(1);
				expect(report.errors).toEqual([
					`Failed to delete ${entityType} x: foreign key`,
				]);
			},
		);

		/** Responde à busca das linhas que o banco apaga junto com o dono delas. */
		function keepOwnedRows(repository: any, rows: any[]) {
			repository.find.mockImplementation(
				async ({ where, withDeleted }: any) =>
					where.deletedAt || where.url || !withDeleted ? [] : rows,
			);
		}

		it('apaga os arquivos das linhas que o banco apaga junto com o livro', async () => {
			keepRows(mockBookRepository, [{ id: 'b1' }]);
			keepOwnedRows(mockCoverRepository, [{ url: 'ab/cover.webp' }]);
			keepOwnedRows(mockChapterRepository, [
				{ id: 'c1', documentPath: 'ab/chapter.pdf' },
			]);
			keepOwnedRows(mockPageRepository, [{ path: 'ab/page.webp' }]);

			await service.cleanupOldDeletedFiles();

			expect(
				mockStoragePort.delete.mock.calls.map(([key]) => key),
			).toEqual(['ab/cover.webp', 'ab/chapter.pdf', 'ab/page.webp']);
			expect(mockBookRepository.remove).toHaveBeenCalledTimes(1);
		});

		it('apaga o livro sem capas, cuja busca por nomes o MySQL recusaria', async () => {
			keepRows(mockBookRepository, [{ id: 'b1' }]);
			mockCoverRepository.find.mockImplementation(
				async ({ where }: any) => {
					if (where.url) throw new Error('syntax error near IN ()');
					return [];
				},
			);
			keepOwnedRows(mockChapterRepository, [{ id: 'c1' }]);
			keepOwnedRows(mockPageRepository, [{ path: 'ab/page.webp' }]);

			const report = await service.cleanupOldDeletedFiles();

			expect(report.errors).toEqual([]);
			expect(mockStoragePort.delete.mock.calls).toEqual([
				['ab/page.webp', 'books'],
			]);
			expect(mockBookRepository.remove).toHaveBeenCalledTimes(1);
		});

		/** Responde à busca das vencidas e à das outras com os mesmos nomes. */
		function keepCovers(covers: any[]) {
			mockCoverRepository.find.mockImplementation(
				async ({ where, withDeleted }: any) => {
					const visible = covers.filter(
						({ deletedAt }) => withDeleted || !deletedAt,
					);
					if (where.deletedAt) {
						return where.id
							? []
							: visible.filter(
									({ deletedAt }) => deletedAt === OLD,
								);
					}
					const { names } = where.url.objectLiteralParameters;
					return visible.filter(
						({ id, url }) =>
							names.includes(url.split('/').pop()) &&
							!where.id.value.includes(id),
					);
				},
			);
		}

		// Two books with the same cover at the website get the same file.
		it.each([
			['gravada do mesmo jeito', 'books/ab/cover.webp', null],
			['gravada sem o prefixo antigo', 'ab/cover.webp', null],
			['que ainda está na lixeira', 'ab/cover.webp', new Date()],
		])(
			'mantém os arquivos da capa que outra capa usa, %s',
			async (_case, url, deletedAt) => {
				const expired = {
					id: 'c1',
					url: 'books/ab/cover.webp',
					variants: [{ width: 320, path: 'ab/cover_w320.webp' }],
					deletedAt: OLD,
				};
				keepCovers([expired, { id: 'c2', url, deletedAt }]);

				const report = await service.cleanupOldDeletedFiles();

				expect(mockStoragePort.delete).not.toHaveBeenCalled();
				expect(mockCoverRepository.remove).toHaveBeenCalledWith(
					expired,
				);
				expect(report.errors).toEqual([]);
			},
		);

		it('apaga o arquivo da capa quando a outra só tem o mesmo nome', async () => {
			keepCovers([
				{ id: 'c1', url: 'ab/cover.webp', deletedAt: OLD },
				{ id: 'c2', url: 'cd/cover.webp', deletedAt: null },
			]);

			await service.cleanupOldDeletedFiles();

			expect(mockStoragePort.delete.mock.calls).toEqual([
				['ab/cover.webp', 'books'],
			]);
		});

		it('mantém os arquivos do livro que o banco se recusa a remover', async () => {
			keepRows(mockBookRepository, [{ id: 'b1' }]);
			keepOwnedRows(mockCoverRepository, [{ url: 'ab/cover.webp' }]);
			queryRunner.manager.delete.mockRejectedValue(
				new Error('favorites'),
			);

			const report = await service.cleanupOldDeletedFiles();

			expect(mockStoragePort.delete).not.toHaveBeenCalled();
			expect(mockBookRepository.remove).not.toHaveBeenCalled();
			expect(report.errors).toEqual([
				'Failed to delete book b1: favorites',
			]);
			// Without the transaction, the trial would remove the row.
			expect(
				queryRunner.startTransaction.mock.invocationCallOrder[0],
			).toBeLessThan(
				queryRunner.manager.delete.mock.invocationCallOrder[0],
			);
			expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
			expect(queryRunner.release).toHaveBeenCalled();
		});

		// Removing the chapter would delete the row of the page, and with it the
		// only record of a file that is still stored.
		it('mantém o capítulo enquanto o arquivo de uma página dele não sai', async () => {
			keepRows(mockChapterRepository, [{ id: 'c1' }]);
			keepOwnedRows(mockPageRepository, [{ path: 'ab/page.webp' }]);
			mockStoragePort.delete.mockRejectedValue(new Error('denied'));

			const report = await service.cleanupOldDeletedFiles();

			expect(mockChapterRepository.remove).not.toHaveBeenCalled();
			expect(report.filesDeleted).toBe(0);
		});

		it.each(['exists', 'delete'] as const)(
			'mantém a linha quando o storage falha em %s, para tentar de novo',
			async (operation) => {
				keepRows(mockPageRepository, [
					{ id: 1, path: 'ab/final.webp' },
				]);
				mockStoragePort[operation].mockRejectedValue(
					new Error('timeout'),
				);

				const report = await service.cleanupOldDeletedFiles();

				expect(mockPageRepository.remove).not.toHaveBeenCalled();
				expect(report.errors).toHaveLength(1);
			},
		);
	});

	it('deve calcular estatísticas de armazenamento a partir do storage', async () => {
		const mockFiles = [
			{ filename: 'f1.webp', size: 3, mtime: new Date() },
			{ filename: 'ab/f2.webp', size: 4, mtime: new Date() },
		];

		storeFiles({ books: [mockFiles[0]], users: [mockFiles[1]] });

		const stats = await service.getStorageStatistics();

		expect(stats.totalFiles).toBe(2);
		expect(stats.totalSize).toBe(7);
	});

	it('deve identificar arquivos ausentes no storage', async () => {
		mockPageRepository.find
			.mockResolvedValueOnce([
				{ id: 1, path: '/data/exists.webp' },
				{ id: 2, path: '/data/missing.webp' },
				{ id: 3, path: 'https://example.com/external.webp' },
				{ id: 4, path: 'null' },
			])
			.mockResolvedValueOnce([]); // Para quebrar o loop

		mockStoragePort.exists.mockImplementation(
			async (key, bucket) => `${bucket}/${key}` === 'books/exists.webp',
		);

		const missing = await service.findMissingFiles();

		expect(
			missing.map(({ entityId, expectedPath }) => [
				entityId,
				expectedPath,
			]),
		).toEqual(
			expect.arrayContaining([
				[2, '/data/missing.webp'],
				[4, 'null'],
			]),
		);
		expect(missing).toHaveLength(2);
	});

	it('apaga com o capítulo os arquivos das outras versões dele, uma vez cada', async () => {
		mockChapterRepository.find
			.mockResolvedValueOnce([{ id: 'c1', documentPath: null }])
			.mockResolvedValue([]);
		mockPageRepository.find.mockImplementation(
			async ({ where }: { where: { chapter?: unknown } }) =>
				where.chapter ? [{ path: 'ab/current.webp' }] : [],
		);
		mockUpgradePageRepository.find.mockResolvedValue([
			{ path: 'ab/current.webp' },
			{ path: 'ab/previous.webp' },
		]);
		mockStoragePort.exists.mockResolvedValue(true);
		mockStoragePort.getStats.mockResolvedValue({
			size: 1,
			mtime: OLD,
		} as never);

		await service.cleanupOldDeletedFiles();

		expect(mockStoragePort.delete.mock.calls.map(([key]) => key)).toEqual([
			'ab/current.webp',
			'ab/previous.webp',
		]);
	});
});
