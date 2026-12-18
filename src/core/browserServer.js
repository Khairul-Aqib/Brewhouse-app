// A tiny MCP server that Claude Code starts. It lists the browser tools and passes each call to Brewhouse,
// which drives the page. It holds no page and no login of its own.
// BH_URL and BH_TOKEN say where Brewhouse is listening for this Claude session.
import readline from 'node:readline';
import { TOOLS, SERVER_NAME } from './browserTools.js';

const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');

async function call(name, args) {
  try {
    const res = await fetch(`${process.env.BH_URL}browser`, {
      method: 'POST', headers: { 'x-rd-token': process.env.BH_TOKEN ?? '' }, body: JSON.stringify({ tool: name, args: args ?? {} }), signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) return { isError: true, content: [{ type: 'text', text: 'Brewhouse did not answer this browser request.' }] };
    const r = await res.json();
    const content = [];
    if (r.text) content.push({ type: 'text', text: String(r.text) });
    if (r.image?.data) content.push({ type: 'image', data: r.image.data, mimeType: r.image.mime || 'image/jpeg' });
    if (r.error) content.push({ type: 'text', text: String(r.error) });
    return { isError: Boolean(r.error), content: content.length ? content : [{ type: 'text', text: 'Done.' }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: 'Brewhouse could not be reached for this browser request: ' + e.message }] };
  }
}

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return; // a notice, such as "initialized": nothing to answer
  if (msg.method === 'initialize') {
    out({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: SERVER_NAME, version: '0.1.0' } } });
  } else if (msg.method === 'tools/list') {
    out({ id: msg.id, result: { tools: TOOLS } });
  } else if (msg.method === 'tools/call') {
    if (!TOOLS.some((t) => t.name === msg.params?.name)) return out({ id: msg.id, error: { code: -32602, message: 'Unknown tool' } });
    out({ id: msg.id, result: await call(msg.params.name, msg.params.arguments) });
  } else if (msg.method === 'ping') {
    out({ id: msg.id, result: {} });
  } else {
    out({ id: msg.id, error: { code: -32601, message: 'Method not found' } });
  }
});
