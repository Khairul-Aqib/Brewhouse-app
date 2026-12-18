// Claude runs as a normal interactive session in a hidden terminal. Brewhouse types into it and hooks report back.
import { resetTime } from './limits.js';
import { plainStep } from './plain.js';
import { classify, measure, describe } from './blastRadius.js';
import { editOf } from './replay.js';
import { SERVER_NAME, ALLOW_RULE, TOOL_NAMES } from './browserTools.js';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const HOOK = fileURLToPath(new URL('./turnHook.js', import.meta.url));
const BROWSER_SERVER = fileURLToPath(new URL('./browserServer.js', import.meta.url)); // gives Claude its browser tools, when they are on
// The installed app brings its own Node, as the computer it is on may have none. From source, Node is on the PATH.
const OWN_NODE = process.resourcesPath ? join(process.resourcesPath, 'node.exe') : '';
const NODE = OWN_NODE && existsSync(OWN_NODE) ? OWN_NODE : 'node';

// Describes the signed-in account for the Accounts screen. The result is not saved.
export async function claudeAccount(launch, cwd) {
  const run = launch('claude auth status', cwd);
  let out = '';
  run.child.stdout.on('data', (d) => { out += d; });
  run.child.stdin.end();
  const timer = setTimeout(() => run.stop(), 30000);
  const { errors } = await run.closed;
  clearTimeout(timer);
  const status = parse(out);
  if (!status) return 'Could not check the Claude sign-in. ' + errors;
  if (!status.loggedIn || status.authMethod !== 'claude.ai') return 'Not signed in with a claude.ai account.';
  return `Signed in: ${status.email ?? 'email not reported'}${status.subscriptionType ? `, plan ${status.subscriptionType}` : ''}`;
}

// How much of each limit is used, from Claude Code's own /usage command. It answers by itself: no message
// goes to Claude, so nothing is spent. An answer that did take a turn is not trusted.
export async function claudeUsage(launch, cwd) {
  const run = launch('claude -p "/usage" --model haiku --setting-sources project,local --no-session-persistence --output-format json', cwd);
  let out = '';
  run.child.stdout.on('data', (d) => { out += d; });
  run.child.stdin.end();
  const timer = setTimeout(() => run.stop(), 30000);
  await run.closed;
  clearTimeout(timer);
  const reply = parse(out);
  if (reply?.num_turns !== 0 || typeof reply.result !== 'string') return null;
  const read = (label) => {
    const found = reply.result.match(new RegExp(`^${label}[^:\\n]*: (\\d+)% used(.*)$`, 'm'));
    return found ? { percent: Number(found[1]), resets: resetTime(found[2]) } : null;
  };
  const five = read('Current session');
  const seven = read('Current week \\(all models\\)');
  return five === null && seven === null ? null : { five, seven };
}

// Only these go on the command line. "default" clears a model picked earlier in a resumed session.
// Fable is left out: it can use paid usage credits.
export const CLAUDE_MODELS = [{ id: 'sonnet', name: 'Sonnet' }, { id: 'opus', name: 'Opus' }, { id: 'haiku', name: 'Haiku' }];

// "ultracode" is left out: it is a wider setting that can spend much more than an effort level.
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

// Checks the login before any prompt is sent.
export async function claudeLogin(launch, cwd) {
  const run = launch('claude auth status', cwd);
  let out = '';
  run.child.stdout.on('data', (d) => { out += d; });
  run.child.stdin.end();
  const timer = setTimeout(() => run.stop(), 30000);
  const { errors } = await run.closed;
  clearTimeout(timer);
  const status = parse(out);
  if (!status) return 'Could not check the Claude login. ' + errors;
  if (!status.loggedIn || status.authMethod !== 'claude.ai') return 'This Claude account is not signed in with a claude.ai account. Click "Account", then "Sign in".';
  return null;
}

// Turns a message into a "paste", so new lines stay inside it and no character acts as a key.
export function asPaste(text) {
  let clean = text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
  // These first characters would start a command or a mode instead of a message.
  if (/^\s*[\/!#]/.test(clean)) clean = 'Message from Brewhouse:\n' + clean;
  return `\x1b[200~${clean.replace(/\n/g, '\r')}\x1b[201~`;
}

// Claude Code shortens longer hook text, so a longer message waits for the reply instead.
export const CLAUDE_STEER_LIMIT = 8000;
const steered = (text) => 'The user sent this message through the Brewhouse app while you were working. Take it into account now:\n\n' + text;

// Opens one hidden Claude session. send() returns { stop, done }; done resolves to { ok, error, jobEmpty }.
// Which other AI a shell command starts, if any. A time limit or a variable set in front does not hide it.
const START = String.raw`(^|[;&|\n]\s*)(?:timeout\s+(?:(?:-\S+|[\d.]+[smhd]?)\s+)+|[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|[^\s;&|]*)\s+)*`;
const CODEX = new RegExp(START + String.raw`codex(\.cmd|\.exe)?\s+exec\b`);
const AGY = new RegExp(START + String.raw`agy(\.exe|\.cmd)?\s[^;&|\n]*(?<=\s)(-p|--print|--prompt)\b`);
export const jobOf = (command) => (CODEX.test(command) ? 'codex' : AGY.test(command) ? 'agy' : null);

export async function openClaude({ launchTerminal, cwd, accountEnv = {}, sessionId, model, effort, onScreen = () => {}, onStatus = () => {}, onHelper = () => {}, helpers = false, auto = false, imageDir, wait = {}, pluginDirs = [],
  onBackground = () => {}, onLate = () => {}, onLateStep = () => {}, onLateAttention = () => {}, browser = null }) {
  const { settle: pause = 800, ready: readyLimit = 20000, received: receivedLimit = 15000 } = wait;
  if (effort && effort !== 'default' && !CLAUDE_EFFORTS.includes(effort)) throw new Error('That Claude effort level is not on the list.');
  if (model && model !== 'default' && !CLAUDE_MODELS.some((m) => m.id === model)) throw new Error('That Claude model is not on the list.');
  if (sessionId && !/^[A-Za-z0-9-]+$/.test(sessionId)) throw new Error('The saved Claude session ID is not valid.');
  const id = sessionId ?? randomUUID();
  // These go inside quotes on a command line, so a path that could break out of them is left out.
  const plugins = pluginDirs.filter((p) => !/["%!^\r\n]/.test(p));
  const pluginDir = mkdtempSync(join(tmpdir(), 'relaydesk-claude-'));
  const token = randomUUID();
  let term = null;
  let alive = true;
  let ready = false;
  let screen = '';
  let current = null; // the message being answered: { prompt, on, finish, typed, received, timers }
  // Claude carries on by itself when a background job finishes. That reply answers no message of yours.
  let pending = 0; // background jobs still running when Claude last stopped
  let selfTurn = false; // a turn Claude Code started itself is running
  let entered = false; // Enter was pressed in the terminal while no message was waiting
  let byHand = false; // the turn running now was typed straight into the terminal
  const expecting = () => !current?.typed && !byHand && (selfTurn || pending > 0);

  const settle = (result) => {
    const message = current;
    current = null;
    if (!message) return;
    message.timers.forEach(clearTimeout);
    message.steer?.done(false);
    message.finish(result);
  };
  // Hands over the waiting message, if there is one, and reports that it was delivered.
  const takeSteer = () => {
    const waiting = current.steer;
    if (!waiting) return null;
    current.steer = null;
    waiting.done(true);
    return steered(waiting.text);
  };
  // Something is probably waiting in the terminal, so Brewhouse shows it.
  const later = (ms, test) => current.timers.push(setTimeout(() => { if (current && test(current)) current.on.attention(); }, ms));
  const type = () => {
    const message = current;
    if (!message || !ready || message.typed) return;
    message.typed = true;
    message.timers.push(setTimeout(() => {
      term.write(asPaste(message.prompt));
      // A long paste needs a moment before Enter.
      message.timers.push(setTimeout(() => { term.write('\r'); later(receivedLimit, (m) => !m.received); },
        pause && Math.min(pause + message.prompt.length / 100, 3000)));
    }, pause));
  };

  const server = createServer((req, res) => {
    if (req.headers['x-rd-token'] !== token) { res.writeHead(403); return res.end(); }
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { data += d; });
    req.on('end', async () => {
      const body = parse(data);
      if (req.url === '/ready') { ready = true; type(); return res.end(); }
      // Claude's browser tools. They belong to the session, so they are answered whether or not a message is waiting.
      if (req.url === '/browser') {
        if (!browser || !TOOL_NAMES.has(body?.tool)) { res.writeHead(404); return res.end(); }
        return res.end(JSON.stringify(await browser.call(body.tool, body.args ?? {})));
      }
      // Usage and helper agents belong to the session, not to one message.
      if (req.url === '/status' && body) { onStatus(body); return res.end(); }
      if (req.url === '/helper' && body?.id) { onHelper(body); return res.end(); }
      const shell = /^(Bash|PowerShell)$/.test(body?.name);
      const risk = req.url === '/tool' && shell && !body.status ? classify(body.detail, body.name === 'PowerShell') : null;
      // A helper still working after the reply has nobody to ask here, so Claude Code asks in its terminal.
      if (risk && !current?.typed) { if (expecting()) onLateAttention(); return res.end(JSON.stringify({ decision: 'ask' })); }
      if (req.url === '/received') {
        const own = current?.typed && !current.prompt.includes('<task-notification>');
        if (body?.auto && (own ? !current.received : !current?.typed)) { selfTurn = true; byHand = false; }
        else if (current?.typed) { current.received = true; selfTurn = false; byHand = false; }
        else { byHand = entered; }
        entered = false;
        return res.end();
      }
      if (req.url === '/reply' && body) {
        const late = !body.error && (current?.typed ? selfTurn && !current.received : expecting());
        const running = Array.isArray(body.background) ? body.background.filter((t) => typeof t === 'string') : [];
        pending = running.length;
        onBackground(running);
        if (late) {
          selfTurn = false;
          if (body.text) onLate(body.text);
          return res.end();
        }
        if (!current?.typed) byHand = false;
      }
      // Anything typed straight into the terminal while no message is waiting is not Brewhouse's.
      if (!current?.typed) {
        if (expecting() && req.url === '/tool' && body?.id && !body.status) onLateStep(plainStep(body.name, body.detail, body.title));
        if (expecting() && req.url === '/permission') onLateAttention(); // Claude Code asks in its terminal
        res.writeHead(409);
        return res.end();
      }
      if (req.url === '/tool' && body?.id) {
        if (body.status) {
          current.on.outcome(body.id, body.status);
          const edit = current.edits.get(body.id);
          if (edit && body.status === 'finished') {
            const done = editOf(edit.name, edit.input);
            if (done) current.on.edit?.(done);
          }
          const steer = body.helper ? null : takeSteer();
          return res.end(steer ? JSON.stringify({ steer }) : '');
        } else {
          current.tools.push({ id: body.id, name: body.name });
          current.on.activity(`${body.name}: ${body.detail}`, body.id, plainStep(body.name, body.detail, body.title));
          // Claude handing a job to Codex is shown as one of Mocha's tasks. Only its short description is kept.
          const job = shell ? jobOf(body.detail) : null;
          if (job) current.on.codexTask?.(body.id, body.title, body.background, job === 'agy' ? 'Antigravity' : undefined);
          if (body.edit) current.edits.set(body.id, { name: body.name, input: body.edit });
          // A keep-warm request must not do anything.
          if (current.on.noTools) return res.end(JSON.stringify({ decision: 'deny', reason: 'No tools are used for this message.' }));
          if (risk) {
            const message = current;
            const report = await measure(risk, cwd);
            const allow = current === message && await message.on.approval({ title: `Risky command: ${risk.label}`, detail: describe(body.detail, report) });
            if (!allow) message.on.outcome(body.id, 'denied');
            return res.end(JSON.stringify(allow ? { decision: 'allow', reason: 'The user approved this in Brewhouse.' }
              : { decision: 'deny', reason: `The user did not approve this command. It would ${report.summary}. Do not retry it unless the user asks.` }));
          }
        }
        return res.end();
      }
      if (req.url === '/reply' && body) {
        current.on.session(id);
        if (body.text) current.on.text(body.text);
        const steer = body.error ? null : takeSteer();
        if (steer) return res.end(JSON.stringify({ steer })); // not finished yet
        settle({ ok: !body.error, error: body.error ?? null, jobEmpty: true });
        return res.end();
      }
      if (req.url === '/permission' && body) {
        const allow = await current.on.approval({ title: `Claude wants to use ${body.tool_name}`, detail: JSON.stringify(body.tool_input, null, 2) });
        // Claude reports nothing more about a tool that was denied, so mark it here.
        const asked = current?.tools.findLast((t) => t.name === body.tool_name);
        if (!allow && asked) current.on.outcome(asked.id, 'denied');
        return res.end(JSON.stringify({ allow }));
      }
      res.writeHead(400);
      res.end();
    });
  });
  const cleanUp = () => { alive = false; server.close(); server.closeAllConnections(); rmSync(pluginDir, { recursive: true, force: true }); browser?.end(); };

  try {
    await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
    const url = `http://127.0.0.1:${server.address().port}/`;
    const events = ['SessionStart', 'UserPromptSubmit', 'Stop', 'StopFailure', 'PermissionRequest', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'SubagentStart', 'SubagentStop'];
    const hooks = Object.fromEntries(events.map((event) =>
      [event, [{ hooks: [{ type: 'command', command: NODE, args: [HOOK, url, token], ...(event === 'PermissionRequest' || event === 'PreToolUse' ? { timeout: 3600 } : {}) }] }]]));
    mkdirSync(join(pluginDir, '.claude-plugin'));
    writeFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'shell-hooks', version: '0.1.0' }));
    mkdirSync(join(pluginDir, 'hooks'));
    writeFileSync(join(pluginDir, 'hooks', 'hooks.json'), JSON.stringify({ hooks }));
    const forwardSlashes = (p) => p.replace(/\\/g, '/');
    const settings = join(pluginDir, 'settings.json');
    // Pasted pictures live outside the project. Claude may read that folder, and nothing more, so it is not
    // added as a working folder (which also makes Claude Code stop and ask whether you trust it).
    const allow = [...(imageDir ? [`Read(//${forwardSlashes(imageDir).replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase())}/**)`] : []),
      ...(browser ? [ALLOW_RULE] : [])]; // the browser's tools only ever act on a page on this computer, so they do not ask each time
    const readable = allow.length ? { permissions: { allow } } : {};
    const mcp = join(pluginDir, 'browser-mcp.json');
    if (browser) writeFileSync(mcp, JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: NODE, args: [BROWSER_SERVER], env: { BH_URL: url, BH_TOKEN: token } } } }));
    writeFileSync(settings, JSON.stringify({ ...readable, statusLine: { type: 'command', command: `${NODE === 'node' ? NODE : `"${forwardSlashes(NODE)}"`} "${forwardSlashes(HOOK)}" ${url} ${token} status` } }));
    const command = `claude --plugin-dir "${pluginDir}" ${plugins.map((p) => `--plugin-dir "${p}" `).join('')}--settings "${settings}" ${browser ? `--mcp-config "${forwardSlashes(mcp)}" ` : ''}--setting-sources project,local --permission-mode ${auto ? 'auto' : 'default'} ` +
      `--tools "Read,Glob,Grep,Write,Edit,Bash,PowerShell,WebSearch,WebFetch${plugins.length ? ',Skill' : ''}${helpers ? ',Agent' : ''}" ` +
      (model ? `--model ${model} ` : '') +
      (effort && effort !== 'default' ? `--effort ${effort} ` : '') +
      (sessionId ? `--resume ${sessionId}` : `--session-id ${id}`);
    term = launchTerminal(command, cwd, { ...accountEnv, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' });
  } catch (e) { cleanUp(); throw e; }

  term.onData((d) => { screen = (screen + d).slice(-200000); onScreen(d); });
  const closed = term.closed.then(({ jobEmpty }) => {
    cleanUp();
    onBackground(null); // whatever was still running went with it
    // The last words on screen usually say why Claude ended.
    const last = screen.replace(/\x1b\[[0-?]*[ -\/]*[@-~]|\x1b\][^\x07]*\x07|[\x00-\x09\x0b-\x1f]/g, ' ').replace(/ +/g, ' ').trim().slice(-300);
    settle({ ok: false, jobEmpty, error: 'Claude closed before it finished. ' + last });
    return { jobEmpty };
  });
  return {
    get alive() { return alive; },
    get screen() { return screen; },
    write: (data) => { if (!alive) return; if (!current && data.includes('\r')) entered = true; term.write(data); },
    resize: (cols, rows) => { if (alive) term.resize(cols, rows); },
    send(prompt, on) {
      let finish;
      const done = new Promise((resolve) => { finish = resolve; });
      current = { prompt, on, finish, typed: false, received: false, timers: [], tools: [], edits: new Map() };
      if (!alive) settle({ ok: false, jobEmpty: false, error: 'Claude is not running.' });
      else if (ready) type();
      else later(readyLimit, (m) => !m.typed);
      const message = current;
      return {
        done,
        stop: () => { alive = false; term.stop(); },
        // delivered(true) once Claude has the text, delivered(false) if this reply ends first.
        steer: (text, delivered) => {
          if (current !== message) return delivered(false);
          message.steer = { text, done: delivered };
        },
        unsteer: () => { if (message) message.steer = null; },
      };
    },
    close() { alive = false; settle({ ok: false, jobEmpty: false, error: 'Claude was closed.' }); term.stop(); return closed; },
  };
}
