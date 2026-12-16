// A tiny MCP server started by Claude. It forwards approval requests to RelayDesk on this computer.
import readline from 'node:readline';

const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return;
  if (msg.method === 'initialize') {
    out({ id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'relaydesk', version: '0.1.0' } } });
  } else if (msg.method === 'tools/list') {
    out({ id: msg.id, result: { tools: [{ name: 'approve', description: 'Ask the user to approve a tool call', inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] } }] } });
  } else if (msg.method === 'tools/call') {
    let decision = { behavior: 'deny', message: 'Approval service unavailable' };
    try {
      const res = await fetch(process.env.RD_URL, { method: 'POST', headers: { 'x-rd-token': process.env.RD_TOKEN }, body: JSON.stringify(msg.params.arguments) });
      if (res.ok) decision = await res.json();
    } catch {}
    out({ id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(decision) }] } });
  } else if (msg.method === 'ping') {
    out({ id: msg.id, result: {} });
  } else {
    out({ id: msg.id, error: { code: -32601, message: 'Method not found' } });
  }
});
