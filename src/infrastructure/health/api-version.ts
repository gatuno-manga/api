import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const UNKNOWN_API_VERSION = '0.0.0-dev';

/** Written by Dockerfile.prod next to package.json. */
const VERSION_FILE = 'VERSION';

export function resolveApiVersion(
	environment: NodeJS.ProcessEnv = process.env,
	directory: string = process.cwd(),
): string {
	return (
		environment.APP_VERSION?.trim() ||
		readVersionFile(directory) ||
		UNKNOWN_API_VERSION
	);
}

function readVersionFile(directory: string): string | undefined {
	try {
		return readFileSync(join(directory, VERSION_FILE), 'utf8').trim();
	} catch (error: unknown) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return undefined;
		}
		throw error;
	}
}
