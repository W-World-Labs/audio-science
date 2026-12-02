import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, cp, rm, mkdir } from 'node:fs/promises';
import path from 'node:path';

if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) {
  throw new Error('Commit source changes before packaging a production release.');
}
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
await rm('.release', { recursive: true, force: true });
await mkdir('.release', { recursive: true });
await cp('dist', '.release/public', { recursive: true });
const indexPath = '.release/public/index.html';
const html = await readFile(indexPath, 'utf8');
if (!html.includes('data-release="development"') || !html.includes('data-environment="development"')) {
  throw new Error('Radar bootstrap release metadata is missing from the production website.');
}
await writeFile(indexPath, html
  .replace('data-release="development"', `data-release="${revision}"`)
  .replace('data-environment="development"', 'data-environment="production"'));
await cp('server', '.release/server', { recursive: true });
await cp('deploy', '.release/deploy', { recursive: true });
const apkPath = process.env.AUDIO_SCIENCE_ANDROID_APK;
if (!apkPath) throw new Error('Set AUDIO_SCIENCE_ANDROID_APK to an independently reviewed local CI APK.');
const androidRelease = JSON.parse(await readFile(
  process.env.AUDIO_SCIENCE_ANDROID_RELEASE || 'deploy/android-release.json', 'utf8'));
if (!/^[a-f0-9]{64}$/.test(androidRelease.sha256)
  || path.basename(androidRelease.filename) !== androidRelease.filename
  || !androidRelease.filename.endsWith('.apk')) {
  throw new Error('Android release metadata must contain a reviewed SHA-256 and APK basename.');
}
androidRelease.url = `/downloads/${androidRelease.filename}`;
const apk = await readFile(apkPath);
if (createHash('sha256').update(apk).digest('hex') !== androidRelease.sha256) {
  throw new Error('Android APK does not match the verified CI release SHA-256.');
}
await mkdir('.release/public/downloads', { recursive: true });
await writeFile(`.release/public/downloads/${androidRelease.filename}`, apk);
await writeFile('.release/public/downloads/android-release.json', `${JSON.stringify(androidRelease)}\n`);
await writeFile('.release/deploy/android-release.json', `${JSON.stringify(androidRelease)}\n`);
await writeFile('.release/release.env', `AUDIO_SCIENCE_REVISION=${revision}\n`);
await writeFile('.release/public/release.json', `${JSON.stringify({ name: 'Audio Science', revision })}\n`);
await cp('LICENSE', '.release/LICENSE');
await cp('THIRD_PARTY_NOTICES.md', '.release/THIRD_PARTY_NOTICES.md');
await cp('docs/dependency-licenses.json', '.release/dependency-licenses.json');
await mkdir('.release/licenses', { recursive: true });
for (const name of ['react', 'react-dom', 'scheduler', 'three']) {
  await cp(`node_modules/${name}/LICENSE`, `.release/licenses/${name}.LICENSE`);
}
const files = [];
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(file);
    else if (entry.isFile() && entry.name !== 'SHA256SUMS') files.push(file);
  }
}
await collect('.release');
const checksums = [];
for (const file of files.sort()) {
  checksums.push(`${createHash('sha256').update(await readFile(file)).digest('hex')}  ${path.relative('.release', file)}`);
}
await writeFile('.release/SHA256SUMS', `${checksums.join('\n')}\n`);
console.log(`Release ${revision}: ${files.length} verified release files`);
