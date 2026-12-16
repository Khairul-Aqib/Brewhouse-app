// Run on Windows (npm run check-windows). Tests the real helper with harmless test programs. No AI is used.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHelper, jobLauncher } from '../src/core/launcher.js';

if (process.platform !== 'win32') { console.log('This check is Windows only.'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const work = mkdtempSync(join(tmpdir(), 'relaydesk check ')); // the space is deliberate
const helper = buildHelper(fileURLToPath(new URL('../src/core/jobrun.cs', import.meta.url)), join(work, 'helper'));
console.log('Helper built.');

// The writer ends itself after 40 seconds whatever happens.
writeFileSync(join(work, 'writer.mjs'), `import { appendFileSync, writeFileSync } from 'node:fs';
writeFileSync('writer.pid', String(process.pid));
const end = Date.now() + 40000;
setInterval(() => { if (Date.now() > end) process.exit(0); appendFileSync(process.argv[2], 'x'); }, 200);`);
// Starts a detached writer. "stay" keeps running; otherwise it exits and leaves the writer behind.
writeFileSync(join(work, 'start.mjs'), `import { spawn } from 'node:child_process';
spawn(process.execPath, ['writer.mjs', process.argv[2]], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
setTimeout(() => process.exit(0), process.argv[3] === 'stay' ? 40000 : 1500);`);

const size = (f) => { try { return statSync(join(work, f)).size; } catch { return 0; } };
async function growing(file) { const a = size(file); await sleep(1500); return size(file) > a; }
const waitForFile = async (f) => { for (let i = 0; i < 50 && size(f) === 0; i++) await sleep(200); return size(f) > 0; };
const results = [];
const check = (name, ok) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); };
const launch = jobLauncher(helper, join(work, 'runs'));

// 1. Input and output pass through the helper.
writeFileSync(join(work, 'echo.mjs'), "process.stdin.on('data', (d) => process.stdout.write('got ' + d));");
let run = launch('node echo.mjs', work);
let out = '';
run.child.stdout.on('data', (d) => { out += d; });
run.child.stdin.end('hello');
let end = await run.closed;
check('Input and output pass through', out.includes('got hello') && end.jobEmpty);

// 2. Stop button.
run = launch('node start.mjs a.txt stay', work);
const started = await waitForFile('a.txt');
run.stop();
end = await run.closed;
check('Stop: job reported empty', started && end.jobEmpty);
check('Stop: detached writer stopped', !(await growing('a.txt')));

// 3. The command ends by itself and leaves a detached writer behind.
run = launch('node start.mjs b.txt', work);
end = await run.closed;
check('Normal end: job reported empty', size('b.txt') > 0 && end.jobEmpty);
check('Normal end: leftover writer stopped', !(await growing('b.txt')));

// 4. The helper notices that the watched app process ended. A stand-in process plays the app.
const standIn = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 40000)']);
run = jobLauncher(helper, join(work, 'runs'), standIn.pid)('node start.mjs c.txt stay', work);
const startedC = await waitForFile('c.txt');
standIn.kill();
end = await Promise.race([run.closed, sleep(10000).then(() => null)]);
check('App ended: helper closed by itself', startedC && end !== null);
check('App ended: detached writer stopped', !(await growing('c.txt')));
if (!end) run.child.kill();

// 5. A claude.cmd inside the project folder must not be run by name.
writeFileSync(join(work, 'rdprobe.cmd'), '@echo PROJECT-FILE-RAN\r\n');
run = launch('rdprobe', work);
out = '';
run.child.stdout.on('data', (d) => { out += d; });
run.child.stdin.end();
await run.closed;
check('A command file inside the project folder is not run by name', !out.includes('PROJECT-FILE-RAN'));

console.log(`\n${results.filter(Boolean).length} of ${results.length} passed.`);
process.exit(results.every(Boolean) ? 0 : 1);
