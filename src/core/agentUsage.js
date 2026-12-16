// What a helper agent used, added up from the transcript Claude Code wrote for it.
import { readFileSync, statSync } from 'node:fs';
import { priceOf } from './prices.js';

export function agentUsage(path) {
  try {
    if (statSync(path).size > 20 * 1024 * 1024) return null;
    const requests = new Map(); // one request can be written as several lines
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      let m;
      try { m = JSON.parse(line).message; } catch { continue; }
      if (m?.usage && m.id) requests.set(m.id, m);
    }
    if (!requests.size) return null;
    let tokens = 0;
    let cost = 0;
    let model = null;
    for (const { usage: u, model: used } of requests.values()) {
      model = used ?? model;
      const [input, output, read, write] = [u.input_tokens, u.output_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens].map((n) => n || 0);
      tokens += input + output + write;
      const price = priceOf(used);
      if (!price) cost = null;
      else if (cost !== null) cost += (input * price.input + output * price.output + read * price.read + write * price.write) / 1e6;
    }
    return { model, tokens, cost };
  } catch { return null; }
}
