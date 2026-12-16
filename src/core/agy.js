// Matcha: Gemini through the official Antigravity CLI (agy) and its own sign-in. Brewhouse never reads that
// sign-in. Matcha only reads: writing files, commands, MCP tools and web actions are denied for every run.
import readline from 'node:readline';

export const AGY_SETTINGS = { permissions: { deny: ['write_file(*)', 'command(*)', 'mcp(*)', 'execute_url(*)'] } };

const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const NAME = /^[A-Za-z0-9._-]{1,80}$/; // a model
const CONVERSATION = /^[0-9a-f-]{36}$/;

// Runs a command that asks no AI anything, and gives back what it printed.
async function ask(launch, command, cwd) {
  const run = launch(command, cwd);
  let out = '';
  run.child.stdout.on('data', (d) => { out += d; });
  run.child.stdin.end();
  const timer = setTimeout(() => run.stop(), 30000);
  const { errors } = await run.closed;
  clearTimeout(timer);
  return { out, errors };
}

// "agy usage" says how much is left. It does not say who is signed in.
export async function agyAccount(launch, cwd) {
  const { out, errors } = await ask(launch, 'agy usage', cwd);
  const used = [...out.matchAll(/^Gemini[^\n]*?\t([^\t\n]+?) Limit Remaining\t([\d.]+)%(?:\t(\d{4}-\d\d-\d\dT[\d:.]+Z))?/gm)]
    .map(([, span, left, resets]) => `\n${span === 'Weekly' ? '7 day' : span} limit: ${Math.round(100 - Number(left))}% used${resets ? `, resets ${resets}` : ''}`);
  return used.length ? `Signed in: Google account${used.join('')}` : `Antigravity did not report any usage. Check that you are signed in. ${errors}`.trim();
}

export async function agyModels(launch, cwd) {
  const { out, errors } = await ask(launch, 'agy models', cwd);
  const models = [...out.matchAll(/^([^\t\r\n]+)\t([^\r\n]+)/gm)].filter(([, id]) => NAME.test(id)).map(([, id, name]) => ({ id, name, efforts: [] }));
  if (!models.length) throw new Error(errors || 'Antigravity did not return any models.');
  return models;
}

// Its file links point at this computer; the name alone reads better.
const clean = (text) => text.replace(/\[([^\]\n]+)\]\(file:\/\/\/[^)\n]+\)/g, '`$1`').trim();

// Returns { stop, done } like the Codex run. There is no way to add a message to a reply that is running.
export function startAgy({ launch, cwd, prompt, sessionId, model, settings, imageDir, on }) {
  const quoted = (path) => `"${path}"`;
  const command = ['agy', '--settings', quoted(settings), '--sandbox', '--disable-slash-commands',
    ...(model && NAME.test(model) && model !== 'default' ? ['--model', model] : []),
    ...(sessionId && CONVERSATION.test(sessionId) ? ['--conversation', sessionId] : []),
    ...(imageDir ? ['--add-dir', quoted(imageDir)] : []),
    '--input-format', 'stream-json', '--output-format', 'stream-json', '-p='].join(' ');
  const run = launch(command, cwd);
  let ok = false;
  let sent = false;
  let said = false;
  let error = null;
  let over = false;
  let using = null;
  const words = new Map(); // reply text so far, by step
  const tools = new Set(); // steps already listed
  const end = (why) => {
    if (over) return;
    if (why) error = why;
    over = true;
    run.stop();
  };

  readline.createInterface({ input: run.child.stdout }).on('line', (line) => {
    const msg = parse(line);
    if (!msg || over) return;
    if (msg.event === 'init') {
      // Checked before the message goes, as for the other AIs.
      if (msg.init?.permission_mode !== 'request-review') return end('Antigravity reported different permission settings, so no message was sent.');
      using = msg.init.model ?? null;
      on.session(msg.conversation_id);
      on.used({ model: using });
      sent = true;
      run.child.stdin.end(JSON.stringify({ event: 'user', message: { role: 'user', content: prompt } }) + '\n');
    }
    const step = msg.event === 'step_update' ? msg.step_update : null;
    if (step?.step_type === 'tool') {
      const key = `agy-${step.step_index}`;
      const target = String(Object.values(step.tool_info?.parameters ?? {})[0] ?? '');
      if (!tools.has(key)) {
        tools.add(key);
        on.activity(`${step.tool_name}: ${target}`, key, `Using ${String(step.tool_name).replace(/_/g, ' ')}`);
      }
      if (step.state === 'DONE') on.outcome(key, 'finished');
      if (step.state === 'ERROR') on.outcome(key, /permission/i.test(step.tool_info?.error?.message ?? '') ? 'denied' : 'failed');
    }
    if (step?.step_type === 'agent_response') {
      const text = (words.get(step.step_index) ?? '') + (step.text_delta ?? '');
      words.set(step.step_index, text);
      if (step.state === 'DONE' && clean(text)) { said = true; words.delete(step.step_index); on.text(clean(text), using); }
    }
    if (msg.event === 'result') {
      const result = msg.result ?? {};
      ok = result.status === 'SUCCESS';
      if (ok && !said && clean(result.response ?? '')) on.text(clean(result.response), using);
      if (Number.isFinite(result.usage?.total_tokens)) on.tokens?.(result.usage.total_tokens);
      end(ok ? null : result.error || 'Antigravity could not answer.');
    }
  });

  const done = run.closed.then(({ jobEmpty, errors }) => {
    over = true;
    return { ok, jobEmpty, sent, error: ok ? null : error || errors || 'Antigravity ended without a result.' };
  });
  return { stop: () => { over = true; run.stop(); }, done };
}
