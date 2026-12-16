// A Claude Code channel, started by Claude. It carries messages between Brewhouse and the open session.
import readline from 'node:readline';

const { RD_URL, RD_TOKEN } = process.env;
const headers = { 'x-rd-token': RD_TOKEN };
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const PERMISSION = 'notifications/claude/channel/permission';
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Asks Brewhouse for the next message and pushes it into the session.
async function deliver() {
  for (;;) {
    try {
      const res = await fetch(new URL('next', RD_URL), { headers });
      if (res.status === 200) {
        const { text } = await res.json();
        out({ method: 'notifications/claude/channel', params: { content: text } });
      } else if (res.status !== 204) await wait(2000);
    } catch { await wait(2000); }
  }
}

// Passes a permission question to Brewhouse and returns the answer to Claude.
async function ask(params) {
  try {
    const res = await fetch(new URL('permission', RD_URL), { method: 'POST', headers, body: JSON.stringify(params) });
    if (!res.ok) return;
    const { allow } = await res.json();
    out({ method: PERMISSION, params: { request_id: params.request_id, behavior: allow ? 'allow' : 'deny' } });
  } catch {} // the Claude window still shows the question
}

let delivering = false;
const input = readline.createInterface({ input: process.stdin });
input.on('close', () => process.exit(0)); // the session ended
input.on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'notifications/initialized' && !delivering) { delivering = true; deliver(); }
  if (msg.method === `${PERMISSION}_request`) ask(msg.params);
  if (msg.id === undefined) return;
  if (msg.method === 'initialize') {
    out({ id: msg.id, result: {
      protocolVersion: msg.params.protocolVersion,
      capabilities: { experimental: { 'claude/channel': {}, 'claude/channel/permission': {} } },
      serverInfo: { name: 'shell', version: '0.1.0' },
      instructions: 'Messages from the user arrive in <channel> tags. Answer them as you would any message.',
    } });
  } else if (msg.method === 'ping') {
    out({ id: msg.id, result: {} });
  } else {
    out({ id: msg.id, error: { code: -32601, message: 'Method not found' } });
  }
});
