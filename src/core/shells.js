// Your own terminals, one for each project folder. They keep running while you are elsewhere in the app.
import { cleanEnv } from './env.js';

const KEEP = 200000; // characters of screen text kept, to redraw a terminal that was hidden

export class Shells {
  constructor(spawn, send) {
    this.spawn = spawn; // node-pty's spawn
    this.send = send; // (key, { data, end }) for new screen text
    this.open_ = new Map();
  }

  // The screen so far. end counts every character written, so the window can skip text it already has.
  open(key, folder, cols, rows) {
    let shell = this.open_.get(key);
    if (!shell || shell.over) {
      const file = process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || 'sh';
      const env = cleanEnv();
      delete env.NoDefaultCurrentDirectoryInExePath; // meant for the AIs' tools, not for your own prompt
      const term = this.spawn(file, process.platform === 'win32' ? ['-NoLogo'] : [], { name: 'xterm-256color', cols: size(cols, 80), rows: size(rows, 24), cwd: folder, env });
      const next = { term, text: shell?.text ?? '', end: shell?.end ?? 0, over: false };
      const write = (data) => {
        next.text = (next.text + data).slice(-KEEP);
        next.end += data.length;
        this.send(key, { data, end: next.end });
      };
      term.onData(write);
      term.onExit(() => { next.over = true; if (this.open_.get(key) === next) write('\r\n[The terminal ended. Press Restart to open a new one.]\r\n'); });
      this.open_.set(key, shell = next);
    } else this.resize(key, cols, rows);
    return { text: shell.text, end: shell.end };
  }

  // The numbers of one project's terminals, so the window can show them all again. Keys are project#number.
  numbers(project) {
    return [...this.open_.keys()].filter((key) => key.slice(0, key.lastIndexOf('#')) === project).map((key) => Number(key.slice(key.lastIndexOf('#') + 1))).sort((a, b) => a - b);
  }

  input(key, data) {
    const shell = this.open_.get(key);
    if (shell && !shell.over && typeof data === 'string') shell.term.write(data);
  }

  resize(key, cols, rows) {
    const shell = this.open_.get(key);
    if (shell && !shell.over) { try { shell.term.resize(size(cols, 80), size(rows, 24)); } catch { /* it just ended */ } }
  }

  close(key) {
    const shell = this.open_.get(key);
    this.open_.delete(key);
    if (shell && !shell.over) { try { shell.term.kill(); } catch { /* already gone */ } }
  }

  // The shells still running, to look for servers started from them.
  roots() { return [...this.open_].filter(([, shell]) => !shell.over).map(([key, shell]) => ({ key, pid: shell.term.pid })); }

  closeAll() { for (const key of [...this.open_.keys()]) this.close(key); }
}

const size = (n, otherwise) => (Number.isInteger(n) && n > 1 && n < 1000 ? n : otherwise);
