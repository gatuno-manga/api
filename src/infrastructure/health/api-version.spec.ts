import { execFileSync } from 'node:child_process';
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { UNKNOWN_API_VERSION, resolveApiVersion } from './api-version';

const WRITER = resolve(__dirname, '../../../scripts/version/write-version.js');
const HEAD_SHA = 'a'.repeat(40);
const OLD_SHA = 'b'.repeat(40);

describe('api version', () => {
	let context: string;

	beforeEach(() => {
		context = mkdtempSync(join(tmpdir(), 'api-version-'));
	});

	afterEach(() => {
		rmSync(context, { recursive: true, force: true });
	});

	function writeGit(files: Record<string, string>): void {
		for (const [name, content] of Object.entries(files)) {
			const file = join(context, '.git', name);
			mkdirSync(join(file, '..'), { recursive: true });
			writeFileSync(file, `${content}\n`);
		}
	}

	function buildVersion(appVersion = ''): string {
		const output = join(context, 'VERSION');
		execFileSync(process.execPath, [WRITER, context, output], {
			env: { ...process.env, APP_VERSION: appVersion },
		});
		return readFileSync(output, 'utf8').trim();
	}

	describe('at runtime', () => {
		it('should prefer APP_VERSION over the file of the image', () => {
			// Arrange
			writeFileSync(join(context, 'VERSION'), '1.19.0\n');

			// Act
			const version = resolveApiVersion(
				{ APP_VERSION: '2.0.0' },
				context,
			);

			// Assert
			expect(version).toBe('2.0.0');
		});

		it('should answer the version of the image when APP_VERSION is empty', () => {
			// Arrange
			writeFileSync(join(context, 'VERSION'), '1.19.0\n');

			// Act
			const version = resolveApiVersion({ APP_VERSION: ' ' }, context);

			// Assert
			expect(version).toBe('1.19.0');
		});

		it('should answer a development version when nothing sets one', () => {
			// Act
			const version = resolveApiVersion({}, context);

			// Assert
			expect(version).toBe(UNKNOWN_API_VERSION);
		});
	});

	describe('at image build', () => {
		it('should take the build argument over the tags', () => {
			// Arrange
			writeGit({ HEAD: HEAD_SHA, 'refs/tags/v1.18.1': HEAD_SHA });

			// Act
			const version = buildVersion('1.19.0-staging.abc1234');

			// Assert
			expect(version).toBe('1.19.0-staging.abc1234');
		});

		it('should answer the tag when HEAD is the newest release', () => {
			// Arrange
			writeGit({
				HEAD: 'ref: refs/heads/main',
				'refs/heads/main': HEAD_SHA,
				'packed-refs': [
					`${OLD_SHA} refs/tags/v1.9.0`,
					`${OLD_SHA} refs/tags/v1.18.1`,
					`^${HEAD_SHA}`,
				].join('\n'),
			});

			// Act
			const version = buildVersion();

			// Assert
			expect(version).toBe('1.18.1');
		});

		it('should mark a commit that is not the newest release', () => {
			// Arrange
			writeGit({
				HEAD: HEAD_SHA,
				'refs/tags/v1.9.0': HEAD_SHA,
				'refs/tags/v1.18.1': OLD_SHA,
			});

			// Act
			const version = buildVersion();

			// Assert
			expect(version).toBe('1.18.1+aaaaaaa');
		});

		it('should answer a development version without tags or .git', () => {
			// Act
			const version = buildVersion();

			// Assert
			expect(version).toBe(UNKNOWN_API_VERSION);
		});
	});
});
