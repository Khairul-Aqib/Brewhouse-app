// Windows only: starts a command through the Job Object helper.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { cleanEnv } from './env.js';

export function buildHelper(sourcePath, outDir) {
  const source = readFileSync(sourcePath, 'utf8');
  const exe = join(outDir, `jobrun-${createHash('sha256').update(source).digest('hex').slice(0, 12)}.exe`);
  if (existsSync(exe)) return exe;
  mkdirSync(outDir, { recursive: true });
  const copy = join(outDir, 'jobrun.cs');
  const temp = exe + '.new.exe';
  writeFileSync(copy, source);
  const q = (p) => `'${p.replace(/'/g, "''")}'`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$ErrorActionPreference='Stop'; Add-Type -Path ${q(copy)} -OutputAssembly ${q(temp)} -OutputType ConsoleApplication`],
    { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0 || !existsSync(temp)) throw new Error('Could not build the Windows helper: ' + (r.stderr || r.error?.message || 'unknown error'));
  renameSync(temp, exe);
  return exe;
}

export function jobLauncher(helperExe, runsDir, parentPid = process.pid) {
  return (command, cwd, accountEnv = {}) => {
    mkdirSync(runsDir, { recursive: true });
    const runDir = mkdtempSync(join(runsDir, 'run-'));
    const stopFile = join(runDir, 'stop');
    const resultFile = join(runDir, 'result');
    const child = spawn(helperExe, [], {
      cwd, windowsHide: true,
      env: { ...cleanEnv(), ...accountEnv, RD_COMMAND: command, RD_STOP_FILE: stopFile, RD_RESULT_FILE: resultFile, RD_PARENT_PID: String(parentPid) },
    });
    let fallback = null;
    let errors = '';
    child.stderr.on('data', (d) => { errors = (errors + d).slice(-2000); });
    child.stdin.on('error', () => {});
    // Resolves once. jobEmpty is true only if the helper itself reported an empty job.
    const closed = new Promise((done) => {
      const end = () => {
        clearTimeout(fallback);
        let result = '';
        try { result = readFileSync(resultFile, 'utf8').trim(); } catch {}
        rmSync(runDir, { recursive: true, force: true });
        done({ jobEmpty: result === 'empty', errors });
      };
      child.on('close', end);
      child.on('error', (e) => { errors += e.message; end(); });
    });
    return {
      child, closed,
      stop() {
        if (fallback || child.exitCode !== null) return;
        try { writeFileSync(stopFile, ''); } catch {}
        // If the helper does not answer, ending it closes the job, but the lock then stays.
        fallback = setTimeout(() => child.kill(), 10000);
      },
    };
  };
}

// The same Job Object helper, run inside a hidden terminal, for programs that must see a real one.
export function terminalLauncher(helperExe, runsDir, pty, parentPid = process.pid) {
  return (command, cwd, accountEnv = {}) => {
    mkdirSync(runsDir, { recursive: true });
    const runDir = mkdtempSync(join(runsDir, 'run-'));
    const stopFile = join(runDir, 'stop');
    const resultFile = join(runDir, 'result');
    const term = pty.spawn(helperExe, [], {
      name: 'xterm-256color', cols: 110, rows: 32, cwd,
      env: { ...cleanEnv(), ...accountEnv, RD_COMMAND: command, RD_STOP_FILE: stopFile, RD_RESULT_FILE: resultFile, RD_PARENT_PID: String(parentPid) },
    });
    let fallback = null;
    let ended = false;
    const closed = new Promise((done) => term.onExit(() => {
      ended = true;
      clearTimeout(fallback);
      let result = '';
      try { result = readFileSync(resultFile, 'utf8').trim(); } catch {}
      rmSync(runDir, { recursive: true, force: true });
      done({ jobEmpty: result === 'empty' });
    }));
    return {
      closed,
      onData: (fn) => term.onData(fn),
      write: (data) => { if (!ended) term.write(data); },
      resize: (cols, rows) => { if (!ended) try { term.resize(cols, rows); } catch {} },
      stop() {
        if (fallback || ended) return;
        try { writeFileSync(stopFile, ''); } catch {}
        // If the helper does not answer, ending it closes the job, but the lock then stays.
        fallback = setTimeout(() => { try { term.kill(); } catch {} }, 10000);
      },
    };
  };
}
