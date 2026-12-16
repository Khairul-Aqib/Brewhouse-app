// Live mode: rebuilds the window code whenever a file changes, and the open window reloads itself.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const ctx = await esbuild.context({
  absWorkingDir: root, entryPoints: ['src/ui/app.jsx'], bundle: true, outfile: 'dist/app.js', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }, minify: true, logLevel: 'info',
});
await ctx.rebuild();
await ctx.watch();
const electron = createRequire(import.meta.url)('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['.', '--shell-dev'], { cwd: root, env, stdio: 'inherit' });
child.on('exit', async (code) => { await ctx.dispose(); process.exit(code ?? 0); });
