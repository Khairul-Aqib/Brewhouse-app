// Tries the channel on its own, without the Brewhouse window. Type a message and press Enter.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { openChannel, isFinalReply } from '../src/core/claudeChannel.js';

const folder = fileURLToPath(new URL('../channel-test', import.meta.url));
const config = join(folder, '.mcp.json');
const channel = await openChannel({
  onReply: (r) => console.log(`\nClaude: ${r.text}\n${isFinalReply(r) ? '(done)' : '(may still be working)'}`),
});
mkdirSync(folder, { recursive: true });
writeFileSync(config, JSON.stringify({ mcpServers: { shell: {
  command: process.execPath,
  args: [fileURLToPath(new URL('../src/core/channelServer.js', import.meta.url))],
  env: channel.env,
} } }, null, 2));

console.log(`Open a second PowerShell window and run:
  cd "${folder}"
  claude --dangerously-load-development-channels server:shell
Then type here. Ctrl+C stops.`);

const input = readline.createInterface({ input: process.stdin });
input.on('line', (line) => {
  if (!line.trim()) return;
  if (!channel.connected()) console.log('(Claude is not connected yet, so this will wait)');
  channel.send(line);
});
input.on('close', () => { channel.close(); rmSync(config, { force: true }); });
