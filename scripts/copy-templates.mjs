import { cp } from 'node:fs/promises';
import { resolve } from 'node:path';

await cp(resolve('src', 'templates'), resolve('lib', 'templates'), { recursive: true });
