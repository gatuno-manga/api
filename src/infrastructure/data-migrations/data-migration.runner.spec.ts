import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataMigrationRecord } from './data-migration-record.entity';
import { DataMigrationRunner } from './data-migration.runner';

describe('DataMigrationRunner', () => {
	const records = { find: jest.fn(), upsert: jest.fn() };
	let runner: DataMigrationRunner;
	let executionOrder: string[];

	const migration = (name: string, error?: Error) => ({
		name,
		run: jest.fn(async () => {
			executionOrder.push(name);
			if (error) throw error;
		}),
	});

	beforeEach(async () => {
		jest.clearAllMocks();
		executionOrder = [];
		records.find.mockResolvedValue([]);
		records.upsert.mockResolvedValue(undefined);
		const module = await Test.createTestingModule({
			providers: [
				DataMigrationRunner,
				{
					provide: getRepositoryToken(DataMigrationRecord),
					useValue: records,
				},
			],
		}).compile();
		runner = module.get(DataMigrationRunner);
	});

	it('runs the pending migrations by name, whatever the order of the modules', async () => {
		runner.register(migration('2-second'));
		runner.register(migration('1-first'));

		await runner.runPending();

		expect(executionOrder).toEqual(['1-first', '2-second']);
		expect(
			records.upsert.mock.calls.map(([record]) => record.name),
		).toEqual(['1-first', '2-second']);
	});

	it('does not repeat a migration that this database already has', async () => {
		records.find.mockResolvedValue([{ name: '1-first' }]);
		runner.register(migration('1-first'));
		runner.register(migration('2-second'));

		await runner.runPending();

		expect(executionOrder).toEqual(['2-second']);
	});

	it('leaves a failed migration, and the ones after it, for the next start', async () => {
		const logged = jest.spyOn(Logger.prototype, 'error').mockReturnValue();
		runner.register(migration('1-first', new Error('storage is down')));
		runner.register(migration('2-second'));

		await runner.runPending();

		expect(executionOrder).toEqual(['1-first']);
		expect(records.upsert).not.toHaveBeenCalled();
		expect(logged).toHaveBeenCalledWith(
			expect.stringContaining('1-first'),
			expect.stringContaining('storage is down'),
		);
	});

	it('keeps the API up when the executed migrations cannot be read', async () => {
		jest.spyOn(Logger.prototype, 'error').mockReturnValue();
		records.find.mockRejectedValue(new Error('no table'));
		runner.register(migration('1-first'));

		await expect(runner.runPending()).resolves.toBeUndefined();

		expect(executionOrder).toEqual([]);
	});

	it('does not hold the start of the API while a migration runs', () => {
		runner.register({ name: '1-slow', run: () => new Promise(() => {}) });

		expect(runner.onApplicationBootstrap()).toBeUndefined();
	});

	it('refuses two migrations with the same name, since only one would run', () => {
		runner.register(migration('1-first'));

		expect(() => runner.register(migration('1-first'))).toThrow('1-first');
	});
});
