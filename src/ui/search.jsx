// Search through every chat in every project.
import { useEffect, useState } from 'react';
import { Dialog } from './dialog.jsx';
import { NAME } from './labels.js';

const day = (at) => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function Search({ pick, close }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState(null);
  useEffect(() => {
    if (query.trim().length < 2) { setHits(null); return undefined; }
    let late = false; // a slower, older search does not replace a newer one
    const timer = setTimeout(async () => { const found = await window.relaydesk.search(query); if (!late) setHits(found); }, 200);
    return () => { late = true; clearTimeout(timer); };
  }, [query]);
  return (
    <Dialog close={close} title="Search chats" sub="Every chat in every project.">
      <input autoFocus className="search-box" aria-label="Search for" placeholder="Type at least two letters" maxLength={100} value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && hits?.length) pick(hits[0]); }} />
      {hits && !hits.length && <p>Nothing found.</p>}
      {hits?.length > 0 && (
        <ul className="hits">
          {hits.map((h) => (
            <li key={`${h.chatId}:${h.index}`}>
              <button type="button" onClick={() => pick(h)}>
                <small>{[h.project, h.title, NAME[h.from], day(h.at)].filter(Boolean).join(' · ')}</small>
                <span>{h.before}<mark>{h.match}</mark>{h.after}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
