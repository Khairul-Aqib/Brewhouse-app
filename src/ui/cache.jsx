// The prompt cache: whether your next message to Latte reuses it, and what it costs if not.
// Brings the Cache Tax guard and the Cache Panel controls into Brewhouse.
import { useEffect, useState } from 'react';
import { priceOf } from '../core/prices.js';

const api = window.relaydesk;
const LIFE = 60 * 60 * 1000; // a cache lasts about an hour after the last request
export const GUARD_FROM = 50000; // tokens; smaller chats are cheap to send again
export const minutes = (ms) => { const m = Math.max(0, Math.ceil(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`; };
const dollars = (n) => (n < 0.01 ? 'under $0.01' : `about $${n.toFixed(2)}`);

export function cacheState(s, now = Date.now()) {
  if (!s.cache) return null;
  const price = priceOf(s.cache.model);
  const cost = (rate) => (price && s.cache.tokens ? s.cache.tokens * price[rate] / 1e6 : null);
  return { cold: now - s.cache.at >= LIFE, left: s.cache.at + LIFE - now, tokens: s.cache.tokens, rewrite: cost('write'), warm: cost('read') };
}

export const coldText = (c) => `Latte's cache has gone cold. Your next message re-reads ${c.tokens ? `about ${Math.round(c.tokens / 1000)}k tokens` : 'the whole chat'} at full price${c.rewrite === null ? '' : ` (${dollars(c.rewrite)} at API prices)`}.`;

export function CacheCard({ s }) {
  const [now, setNow] = useState(Date.now());
  const [confirm, setConfirm] = useState(0); // hours waiting for your yes
  useEffect(() => { setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(timer); }, [s.cache?.at]);
  useEffect(() => setConfirm(0), [s.chatId]);
  const c = cacheState(s, now);
  return (
    <div className="cache">
      <h2>Prompt cache</h2>
      <p className={c?.cold ? 'cache-state cold' : c ? 'cache-state warm' : 'cache-state'}>{!c ? 'Unknown until Latte replies' : c.cold ? 'Cold' : `Warm for about ${minutes(c.left)}`}</p>
      {c?.rewrite != null && <p className="small">{c.cold ? `Sending now: ${dollars(c.rewrite)}` : `If it goes cold: ${dollars(c.rewrite)} · warm: ${dollars(c.warm)}`} (API prices)</p>}
      {s.warm ? (
        <div className="row"><span className="grow small">Keeping warm, {minutes(s.warm.until - now)} left</span><button onClick={() => api.setKeepWarm(0)}>Stop</button></div>
      ) : confirm ? (
        <>
          <p className="small">Keep warm for {confirm}h? While you're idle, Brewhouse sends Latte a tiny message every 50 minutes. It uses some of your limit.</p>
          <div className="row"><button className="primary" onClick={() => { api.setKeepWarm(confirm); setConfirm(0); }}>Yes</button><button onClick={() => setConfirm(0)}>Cancel</button></div>
        </>
      ) : (
        <div className="row"><span className="grow small">Keep warm</span><button disabled={!c || c.cold} onClick={() => setConfirm(1)}>1h</button><button disabled={!c || c.cold} onClick={() => setConfirm(6)}>6h</button></div>
      )}
      <label className="small guard"><input type="checkbox" checked={s.guard === 'ask'} onChange={(e) => api.setGuard(e.target.checked ? 'ask' : 'show')} /> Ask before a cold send</label>
    </div>
  );
}
