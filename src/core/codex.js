import readline from 'node:readline';

const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const SETTINGS = { sandbox: 'read-only', approvalPolicy: 'on-request' };

// Asks which account is signed in. Starts no thread and sends no prompt.
export async function codexAccount(launch, cwd) {
  const run = launch('codex app-server', cwd);
  const send = (m) => run.child.stdin.write(JSON.stringify(m) + '\n');
  let account;
  let limits = null;
  let wait;
  readline.createInterface({ input: run.child.stdout }).on('line', (line) => {
    const msg = parse(line);
    if (msg?.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'account/read', params: { refreshToken: false } }); }
    if (msg?.id === 2) {
      account = msg.result?.account ?? null;
      if (account?.type !== 'chatgpt') return void run.stop();
      send({ id: 3, method: 'account/rateLimits/read' });
      wait = setTimeout(() => run.stop(), 5000);
    }
    if (msg?.id === 3) { limits = msg.result?.rateLimits ?? null; run.stop(); }
  });
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'relaydesk', title: 'Brewhouse', version: '0.2.0' } } });
  const timer = setTimeout(() => run.stop(), 30000);
  const { errors } = await run.closed;
  clearTimeout(timer);
  clearTimeout(wait);
  if (account === undefined) return 'Could not check the Codex sign-in. ' + errors;
  if (account?.type !== 'chatgpt') return 'Not signed in with a ChatGPT account.';
  const used = [limits?.primary, limits?.secondary].filter((l) => typeof l?.usedPercent === 'number').map((l) => {
    const mins = l.windowDurationMins;
    const span = !mins ? 'Limit' : mins >= 1440 ? `${Math.round(mins / 1440)} day limit` : `${Math.round(mins / 60)} hour limit`;
    return `\n${span}: ${Math.round(l.usedPercent)}% used${typeof l.resetsAt === 'number' ? `, resets ${l.resetsAt}` : ''}`;
  }).join('');
  return `Signed in: ${account.email ?? 'email not reported'}${account.planType ? `, plan ${account.planType}` : ''}${used}`;
}

const visible = (data) => (Array.isArray(data) ? data : []).filter((m) => !m.hidden && typeof m.model === 'string')
  .map((m) => ({ id: m.model, name: m.displayName || m.model, isDefault: m.isDefault === true,
    efforts: (m.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort).filter((e) => typeof e === 'string') }));

// Asks Codex which models the signed-in account is offered. Starts no thread and sends no prompt.
export async function codexModels(launch, cwd) {
  const run = launch('codex app-server', cwd);
  const send = (m) => run.child.stdin.write(JSON.stringify(m) + '\n');
  let models = null;
  let problem = null;
  readline.createInterface({ input: run.child.stdout }).on('line', (line) => {
    const msg = parse(line);
    if (!msg) return;
    if (msg.error) { problem = msg.error.message ?? 'Codex returned an error.'; return run.stop(); }
    if (msg.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'account/read', params: { refreshToken: false } }); }
    if (msg.id === 2) {
      if (msg.result?.account?.type !== 'chatgpt') { problem = 'This Codex account is not signed in.'; return run.stop(); }
      send({ id: 3, method: 'model/list', params: { limit: 100 } });
    }
    if (msg.id === 3) { models = visible(msg.result?.data); run.stop(); }
  });
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'relaydesk', title: 'Brewhouse', version: '0.4.0' } } });
  const timer = setTimeout(() => run.stop(), 30000);
  const { errors } = await run.closed;
  clearTimeout(timer);
  if (!models?.length) throw new Error(problem || errors || 'Codex did not return any models.');
  return models;
}

// Returns { stop, done }. done resolves to { ok, error, jobEmpty, sent }.
// The login and the sandbox settings are checked before the prompt is sent.
export async function startCodex({ launch, cwd, prompt, images = [], sessionId, model: wanted, effort: wantedEffort, on }) {
  const run = launch('codex app-server', cwd);
  const items = new Map();
  let threadId = sessionId;
  let ok = false;
  let sent = false;
  let model = null; // as reported when the thread was started or resumed
  let error = null;
  let over = false;
  let turnId = null;
  const steers = new Map(); // request id to the callback waiting for Codex's answer
  let nextSteer = 100;
  const send = (m) => { if (!over) run.child.stdin.write(JSON.stringify(m) + '\n'); };
  let chosen = wanted === 'default' ? null : wanted ?? null;
  let effort = wantedEffort === 'default' ? null : wantedEffort ?? null;
  let catalog = [];
  const openThread = () => {
    const params = { cwd, ...SETTINGS, ...(chosen ? { model: chosen } : {}) };
    send(sessionId ? { id: 3, method: 'thread/resume', params: { threadId: sessionId, ...params } } : { id: 3, method: 'thread/start', params });
  };
  const end = (why) => {
    if (over) return;
    if (why) error = why;
    over = true;
    for (const done of steers.values()) done(false);
    steers.clear();
    run.stop(); // app-server does not exit by itself; this also ends anything it left running
  };

  async function handleRequest(msg) {
    const p = msg.params ?? {};
    const item = items.get(p.itemId);
    if (msg.method === 'item/commandExecution/requestApproval') {
      const command = p.command ?? item?.command;
      if (!command || p.networkApprovalContext || p.additionalPermissions) {
        on.activity('Declined: this version does not handle network or extra permission requests.');
        return send({ id: msg.id, result: { decision: 'decline' } });
      }
      const allow = await on.approval({ title: 'Codex wants to run a command',
        detail: `${command}\n\nFolder: ${p.cwd ?? cwd}${p.reason ? `\nReason given: ${p.reason}` : ''}\nIf approved, it may run outside the read-only sandbox.` });
      return send({ id: msg.id, result: { decision: allow ? 'accept' : 'decline' } });
    }
    if (msg.method === 'item/fileChange/requestApproval') {
      const changes = item?.changes ?? [];
      if (!changes.length || p.grantRoot) {
        on.activity('Declined: a file change without details, or asking for wider write access.');
        return send({ id: msg.id, result: { decision: 'decline' } });
      }
      const allow = await on.approval({ title: 'Codex wants to change files',
        detail: changes.map((c) => `${c.kind?.type ?? c.kind}: ${c.path}${c.kind?.move_path ? ` -> ${c.kind.move_path}` : ''}\n${c.diff ?? ''}`).join('\n\n') });
      return send({ id: msg.id, result: { decision: allow ? 'accept' : 'decline' } });
    }
    send({ id: msg.id, error: { code: -32601, message: 'The Brewhouse app does not support this request yet.' } });
    on.activity(`Not supported yet: ${msg.method}`);
  }

  readline.createInterface({ input: run.child.stdout }).on('line', (line) => {
    const msg = parse(line);
    if (!msg || over) return;
    if (msg.method && msg.id !== undefined) return void handleRequest(msg).catch((e) => end(e.message));
    // A refused steer leaves the turn running; the message stays queued.
    if (steers.has(msg.id)) {
      const done = steers.get(msg.id);
      steers.delete(msg.id);
      return done(!msg.error);
    }
    if (msg.error) return end(msg.error.message ?? JSON.stringify(msg.error));
    if (msg.id === 4) turnId = msg.result?.turn?.id ?? null;
    if (msg.id === 1) {
      send({ method: 'initialized' });
      send({ id: 2, method: 'account/read', params: { refreshToken: false } });
    } else if (msg.id === 2) {
      if (msg.result?.account?.type !== 'chatgpt') return end('This Codex account is not signed in with a ChatGPT account. Click "Account", then "Sign in".');
      // Going back to "Default" in a resumed thread needs the default model named.
      if (wanted === 'default' || wantedEffort === 'default') send({ id: 5, method: 'model/list', params: { limit: 100, includeHidden: true } });
      else openThread();
    } else if (msg.id === 5) {
      catalog = msg.result?.data ?? [];
      if (wanted === 'default') {
        chosen = visible(catalog).find((m) => m.isDefault)?.id ?? null;
        if (!chosen) return end('Codex did not say which model is its default, so no prompt was sent. Pick a model, or click "Fresh Codex session".');
      }
      openThread();
    } else if (msg.id === 3) {
      threadId = msg.result?.thread?.id;
      if (!threadId) return end('Codex returned no thread ID.');
      if (msg.result.sandbox?.type !== 'readOnly' || msg.result.approvalPolicy !== SETTINGS.approvalPolicy) {
        return end('Codex reported different sandbox or approval settings, so no prompt was sent.');
      }
      if (chosen && msg.result.model !== chosen) return end('Codex did not report the chosen model, so no prompt was sent.');
      if (wantedEffort === 'default') {
        // Codex keeps the last effort in a thread, so going back to Default must name the model's default.
        effort = catalog.find((m) => m.model === msg.result.model)?.defaultReasoningEffort ?? null;
        if (!effort) return end('Codex did not say what the default effort is, so no prompt was sent. Pick an effort level, or click "Fresh Codex session".');
      }
      on.session(threadId);
      model = msg.result.model ?? null;
      on.used({ model, effort: effort ?? msg.result.reasoningEffort });
      sent = true;
      send({ id: 4, method: 'turn/start', params: { threadId, input: [{ type: 'text', text: prompt }, ...images.map((path) => ({ type: 'localImage', path }))], ...(chosen ? { model: chosen } : {}), ...(effort ? { effort } : {}) } });
    }
    if (msg.method === 'item/started') {
      const item = msg.params?.item;
      items.set(item?.id, item);
      if (item?.type === 'commandExecution') on.activity(`Command: ${item.command}`, item.id);
      if (item?.type === 'fileChange') on.activity(`File change: ${(item.changes ?? []).map((c) => c.path).join(', ')}`, item.id);
    }
    if (msg.method === 'item/completed' && ['commandExecution', 'fileChange'].includes(msg.params?.item?.type)) {
      const item = msg.params.item;
      const outcome = item.status === 'declined' ? 'denied' : item.status === 'completed' ? 'finished'
        : item.status === 'failed' ? 'failed' : 'unknown';
      on.outcome(item.id, outcome);
    }
    if (msg.method === 'item/completed' && msg.params?.item?.type === 'agentMessage') on.text(msg.params.item.text, model);
    if (msg.method === 'thread/tokenUsage/updated') {
      const total = msg.params?.tokenUsage?.total?.totalTokens;
      if (Number.isFinite(total)) on.tokens?.(total);
    }
    if (msg.method === 'turn/completed') {
      const status = msg.params?.turn?.status;
      ok = status === 'completed';
      end(ok ? null : msg.params?.turn?.error?.message ?? `Turn ${status}.`);
    }
  });
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'relaydesk', title: 'Brewhouse', version: '0.1.2' } } });

  const done = run.closed.then(({ jobEmpty, errors }) => {
    over = true;
    return { ok, jobEmpty, sent, error: ok ? null : error || errors || 'Codex ended without a result.' };
  });
  // Adds a message to the turn that is running. delivered(false) if it could not be added.
  const steer = (text, delivered) => {
    if (over || !turnId) return delivered(false);
    const id = nextSteer++;
    steers.set(id, delivered);
    send({ id, method: 'turn/steer', params: { threadId, expectedTurnId: turnId, input: [{ type: 'text', text }] } });
  };
  return { stop: () => { over = true; run.stop(); }, done, steer };
}
