// Computes the version of the image CI is about to build.
// usage (from the repository, with semantic-release installed next to a copy of
// this file): node next-version.mjs release|staging
// release: what semantic-release is about to release, or the last tag.
// staging: what releasing this commit would give, as X.Y.Z-staging.<sha>.
// The tags of main are not reachable from develop, so semantic-release cannot
// dry-run there; the same commit analyzer runs over the commits since the
// newest tag instead.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const RELEASE_TAG = /^v(\d+\.\d+\.\d+)$/;

function git(...args) {
	return execFileSync('git', args, {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
	}).trim();
}

function newestTag(...filter) {
	const tag = git('tag', '--list', 'v*', '--sort=-v:refname', ...filter)
		.split('\n')
		.find((name) => RELEASE_TAG.test(name));
	if (!tag) throw new Error('No vX.Y.Z tag found; fetch the full history.');
	return tag;
}

async function releaseVersion() {
	const { default: semanticRelease } = await import('semantic-release');
	const result = await semanticRelease({ dryRun: true });
	if (result) return result.nextRelease.version;
	return RELEASE_TAG.exec(newestTag('--merged', 'HEAD'))[1];
}

function increment(version, releaseType) {
	const [major, minor, patch] = version.split('.').map(Number);
	if (releaseType === 'major') return `${major + 1}.0.0`;
	if (releaseType === 'minor') return `${major}.${minor + 1}.0`;
	if (releaseType === 'patch') return `${major}.${minor}.${patch + 1}`;
	return version;
}

async function stagingVersion() {
	const { analyzeCommits } = await import(
		'@semantic-release/commit-analyzer'
	);
	const tag = newestTag();
	const commits = git('log', '-z', '--format=%H%n%B', `${tag}..HEAD`)
		.split('\0')
		.filter(Boolean)
		.map((entry) => {
			const [hash, ...message] = entry.split('\n');
			return { hash, message: message.join('\n').trim() };
		});
	const releaseType = await analyzeCommits(
		{},
		{ commits, cwd: process.cwd(), logger: { log: () => {} } },
	);
	const next = increment(RELEASE_TAG.exec(tag)[1], releaseType);
	return `${next}-staging.${git('rev-parse', '--short=7', 'HEAD')}`;
}

const channels = { release: releaseVersion, staging: stagingVersion };
const version = await channels[process.argv[2]]();
console.log(`api version: ${version}`);
if (process.env.GITHUB_OUTPUT) {
	appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
}
