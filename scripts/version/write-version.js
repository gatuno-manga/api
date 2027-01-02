// Writes the api version of an image build to a file.
// usage: node write-version.js <build-context> <output-file>
// APP_VERSION wins. Otherwise the newest vX.Y.Z tag of <build-context>/.git,
// with +<sha> when HEAD is not that tag. It reads only HEAD, refs and
// packed-refs, so the image build needs neither git nor the git configuration.
const fs = require('node:fs');
const path = require('node:path');

const UNKNOWN_VERSION = '0.0.0-dev';
const RELEASE_TAG = /^refs\/tags\/v(\d+)\.(\d+)\.(\d+)$/;

function readText(file) {
	try {
		return fs.readFileSync(file, 'utf8').trim();
	} catch {
		return '';
	}
}

function packedRefs(gitDirectory) {
	const refs = new Map();
	let lastName = '';
	for (const line of readText(path.join(gitDirectory, 'packed-refs')).split(
		'\n',
	)) {
		// "^<sha>" is the commit behind the annotated tag on the line above.
		if (line.startsWith('^')) {
			refs.set(lastName, line.slice(1));
			continue;
		}
		const [sha, name] = line.split(' ');
		if (!name) continue;
		refs.set(name, sha);
		lastName = name;
	}
	return refs;
}

function allRefs(gitDirectory) {
	const refs = packedRefs(gitDirectory);
	const root = path.join(gitDirectory, 'refs');
	if (!fs.existsSync(root)) return refs;
	for (const entry of fs.readdirSync(root, { recursive: true })) {
		const file = path.join(root, entry);
		if (!fs.statSync(file).isFile()) continue;
		refs.set(`refs/${entry}`, readText(file));
	}
	return refs;
}

function compareReleases(left, right) {
	const difference = left.parts.findIndex(
		(part, position) => part !== right.parts[position],
	);
	if (difference === -1) return 0;
	return left.parts[difference] - right.parts[difference];
}

function versionFromGit(gitDirectory) {
	const head = readText(path.join(gitDirectory, 'HEAD'));
	const refs = allRefs(gitDirectory);
	const headSha = head.startsWith('ref: ') ? refs.get(head.slice(5)) : head;
	const newest = [...refs]
		.map(([name, sha]) => ({ match: RELEASE_TAG.exec(name), sha }))
		.filter(({ match }) => match)
		.map(({ match, sha }) => ({ parts: match.slice(1).map(Number), sha }))
		.sort(compareReleases)
		.pop();
	if (!newest || !headSha) return UNKNOWN_VERSION;
	const version = newest.parts.join('.');
	if (newest.sha === headSha) return version;
	return `${version}+${headSha.slice(0, 7)}`;
}

const [context, output] = process.argv.slice(2);
const version =
	process.env.APP_VERSION?.trim() ||
	versionFromGit(path.join(context, '.git'));
fs.writeFileSync(output, `${version}\n`);
console.log(`api version: ${version}`);
