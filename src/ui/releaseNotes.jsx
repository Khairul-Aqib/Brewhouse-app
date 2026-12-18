// The notes of each version, under the card on the Updates tab. The newest is open; the rest open when pressed.
import { useEffect, useState } from 'react';
import { summaryOf } from '../core/releaseNotes.js';
import { Markdown } from './markdown.jsx';

const api = window.relaydesk;
const day = (at, year) => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) }) : '');

export function ReleaseNotes({ installed }) {
  const [releases, setReleases] = useState(null);
  const [open, setOpen] = useState(null); // versions that are open; null until one is pressed, when only the newest is
  useEffect(() => {
    let gone = false;
    api.updateHistory().then((found) => { if (!gone) setReleases(found); }, () => { if (!gone) setReleases([]); });
    return () => { gone = true; };
  }, []);
  if (!releases) return null;
  if (!releases.length) return <p className="muted update-how">Release notes will show here once Brewhouse can reach GitHub.</p>;
  const shown = open ?? new Set([releases[0].version]);
  const flip = (version) => { const next = new Set(shown); if (!next.delete(version)) next.add(version); setOpen(next); };
  return (
    <>
      <h3 className="notes-title">What’s new</h3>
      <div className="notes-line">
        {releases.map((r, i) => {
          const on = shown.has(r.version);
          return (
            <section key={r.version} className={`notes-card${on ? ' on' : ''}`}>
              <button type="button" className="notes-head" aria-expanded={on} onClick={() => flip(r.version)}>
                <b>{r.version}</b>
                {i === 0 && <span className="notes-tag">Latest</span>}
                {r.version === installed && <span className="notes-tag here">Installed</span>}
                <span className="notes-summary">{on ? '' : summaryOf(r.body)}</span>
                <time>{day(r.date, on)}</time>
                <i aria-hidden="true">{on ? '⌄' : '›'}</i>
              </button>
              {on && (r.body.trim()
                ? <div className="notes-body"><Markdown text={r.body.replace(/^\s*#{1,6}\s+What['’]s new\s*\n/i, '')} /></div>
                : <p className="notes-body muted">No notes for this version.</p>)}
            </section>
          );
        })}
      </div>
    </>
  );
}
