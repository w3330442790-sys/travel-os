import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const load = async file => JSON.parse(await readFile(file, 'utf8'));
const [manifest, versions, pkg, lock] = await Promise.all(['manifest.json', 'versions.json', 'package.json', 'package-lock.json'].map(load));
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;
assert.equal(manifest.id, pkg.name);
assert.equal(manifest.isDesktopOnly, false);
assert.match(manifest.version, semver);
assert.match(manifest.minAppVersion, semver);
for (const [version, minimum] of Object.entries(versions)) {
  assert.match(version, semver);
  assert.match(minimum, semver);
}
assert.equal(pkg.version, manifest.version);
assert.equal(lock.version, manifest.version);
assert.equal(lock.packages[''].version, manifest.version);
assert.equal(versions[manifest.version], manifest.minAppVersion);
if (process.argv[2]) assert.equal(process.argv[2], manifest.version, 'Release tag must match the manifest version exactly');
console.log('Travel OS ' + manifest.version + ' · version checks passed');
