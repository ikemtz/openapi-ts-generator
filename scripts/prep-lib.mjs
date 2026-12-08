import { copyFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

async function removeCompiledSpecs(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await removeCompiledSpecs(path);
    } else if (/\.spec\.(?:d\.ts(?:\.map)?|js(?:\.map)?|js)$/.test(entry.name)) {
      await rm(path);
    }
  }
}

await removeCompiledSpecs('lib');
await copyFile('package.json', join('lib', 'package.json'));
await copyFile('LICENSE', join('lib', 'LICENSE'));
await copyFile('README.md', join('lib', 'README.md'));
