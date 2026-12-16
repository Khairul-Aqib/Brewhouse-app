// Brewhouse's side of the channel: a small server on this computer only.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

// Decides whether a reply means Claude has finished with your message.
// reply is { text, final }. final is what Claude claims, and it can be missing.
export function isFinalReply(reply) {
  // TODO(human): return true when Brewhouse should stop showing "Claude is working".
  return false;
}

export async function openChannel({ onReply }) {
  const token = randomUUID();
  const queue = [];
  let waiting = null; // the channel's open request for the next message
  const hand = () => {
    if (!waiting || !queue.length) return;
    const res = waiting;
    waiting = null;
    res.end(JSON.stringify({ text: queue.shift() }));
  };
  const server = createServer((req, res) => {
    if (req.headers['x-rd-token'] !== token) { res.writeHead(403); return res.end(); }
    if (req.method === 'GET' && req.url === '/next') {
      waiting = res;
      const timer = setTimeout(() => { res.writeHead(204); res.end(); }, 25000);
      res.on('close', () => { clearTimeout(timer); if (waiting === res) waiting = null; });
      return hand();
    }
    if (req.method === 'POST' && req.url === '/reply') {
      let data = '';
      req.setEncoding('utf8');
      req.on('data', (d) => { data += d; });
      req.on('end', () => {
        let reply;
        try { reply = JSON.parse(data); } catch {}
        if (typeof reply?.text !== 'string') { res.writeHead(400); return res.end(); }
        onReply(reply);
        res.end();
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return {
    env: { RD_URL: `http://127.0.0.1:${server.address().port}/`, RD_TOKEN: token },
    send(text) { queue.push(text); hand(); },
    connected: () => Boolean(waiting),
    close() { server.close(); server.closeAllConnections(); },
  };
}
