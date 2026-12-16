// Makes the Windows installer in release/. It carries its own copy of Node, which Claude's hooks are run with,
// so the person installing it does not need Node. Nothing is uploaded.
import { copyFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

if (process.platform !== 'win32') throw new Error('The installer is made on Windows.');
const root = join(import.meta.dirname, '..');
mkdirSync(join(root, 'release', '.node'), { recursive: true });
copyFileSync(process.execPath, join(root, 'release', '.node', 'node.exe'));
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' });
run('npm run build');
run('npx electron-builder --win --publish never');
