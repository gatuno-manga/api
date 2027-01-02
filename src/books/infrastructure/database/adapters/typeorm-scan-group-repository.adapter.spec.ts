import { Chapter } from '@books/infrastructure/database/entities/chapter.entity';
import { ScanGroup } from '@books/infrastructure/database/entities/scan-group.entity';
import { Repository } from 'typeorm';
import { TypeOrmScanGroupRepositoryAdapter } from './typeorm-scan-group-repository.adapter';

describe('TypeOrmScanGroupRepositoryAdapter', () => {
	const known = { id: 'g1', name: 'Alpha', url: null };
	const added = { id: 'g2', name: 'Beta', url: null };
	const query = {
		insert: jest.fn().mockReturnThis(),
		values: jest.fn().mockReturnThis(),
		orIgnore: jest.fn().mockReturnThis(),
		updateEntity: jest.fn().mockReturnThis(),
		execute: jest.fn(),
	};
	const groups = { find: jest.fn(), createQueryBuilder: () => query };
	const adapter = new TypeOrmScanGroupRepositoryAdapter(
		groups as unknown as Repository<ScanGroup>,
		{} as Repository<Chapter>,
	);

	beforeEach(() => jest.clearAllMocks());

	// Downloads in parallel would deadlock on the locks of an ignored INSERT.
	it('inserts nothing when every group exists', async () => {
		groups.find.mockResolvedValue([known]);

		expect(
			await adapter.findOrCreate([{ name: 'Alpha', url: null }]),
		).toEqual([known]);
		expect(query.insert).not.toHaveBeenCalled();
	});

	it('inserts only the group that is missing, and answers all of them', async () => {
		groups.find
			.mockResolvedValueOnce([known])
			.mockResolvedValueOnce([known, added]);

		const saved = await adapter.findOrCreate([
			{ name: 'Alpha', url: null },
			{ name: 'Beta', url: null },
		]);

		expect(query.values).toHaveBeenCalledWith([
			{ name: 'Beta', url: null },
		]);
		expect(saved).toEqual([known, added]);
	});
});
