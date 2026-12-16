// The small icon buttons under a message and on a code block.
import { useEffect, useState } from 'react';

const Icon = ({ d }) => <svg viewBox="0 0 16 16" aria-hidden="true"><path d={d} /></svg>;
const COPY = 'M6 5.5h6.5a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6.500a1 1 0 0 1 1-1ZM3 10.500a1 1 0 0 1-.5-.9V3a1 1 0 0 1 1-1h6.600a1 1 0 0 1 .9.500';
const DONE = 'M3 8.500l3.500 3.500L13 4.500';
const REPLY = 'M6.500 3.500L2.500 7.500l4 4M2.500 7.500h6a5 5 0 0 1 5 5';

// Puts text on the clipboard and shows a tick for a moment.
export function Copy({ text, label }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    const timer = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(timer);
  }, [done]);
  return (
    <button type="button" className="act copy" title={done ? 'Copied' : label} aria-label={done ? 'Copied' : label}
      onClick={async () => { await window.relaydesk.copy(text); setDone(true); }}><Icon d={done ? DONE : COPY} /></button>
  );
}

export function Reply({ onClick }) {
  return <button type="button" className="act reply" title="Reply" aria-label="Reply" onClick={onClick}><Icon d={REPLY} /></button>;
}
