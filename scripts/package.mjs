import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const folder = 'dist/' + manifest.id;
await mkdir(folder, { recursive: true });
const files = ['main.js', 'manifest.json', 'styles.css', 'versions.json', 'README.md', 'LICENSE'];
for (const name of files) {
  if (!(await stat(name)).size) throw new Error('Empty release asset: ' + name);
  await copyFile(name, folder + '/' + name);
}
console.log('Installable assets in ' + folder);
