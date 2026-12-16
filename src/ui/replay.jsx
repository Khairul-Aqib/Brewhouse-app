// Steps through the file edits in Latte's last reply.
import { useEffect, useState } from 'react';
import { Totals } from './changes.jsx';

const TONE = { '+': 'plus', '-': 'minus', ' ': '' };
const name = (path) => path.split(/[\\/]/).pop();

export function ReplaySteps({ edits }) {
  const [at, setAt] = useState(0);
  const last = (edits?.length ?? 0) - 1;
  const go = (n) => setAt(Math.max(0, Math.min(last, n)));
  useEffect(() => {
    const press = (e) => { if (e.key === 'ArrowLeft') go(at - 1); if (e.key === 'ArrowRight') go(at + 1); };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  });
  if (!edits) return <p>Reading the edits…</p>;
  if (!edits.length) return <p>Latte hasn't edited a file in the last reply.</p>;
  const edit = edits[Math.min(at, last)];
  return (
    <>
      <div className="steps-list">
        {edits.map((e, i) => (
          <button key={i} className={i === at ? 'on' : ''} title={e.path} onClick={() => go(i)}>
            <span className="grow">{i + 1}. {name(e.path)}</span><Totals added={e.added} removed={e.removed} />
          </button>
        ))}
      </div>
      <div className="changes">
        <details open>
          <summary onClick={(e) => e.preventDefault()}><span className="grow">{edit.path}</span><em>{edit.kind}</em></summary>
          <pre>{edit.lines.map((l, i) => <span key={i} className={TONE[l.mark]}>{`${String(l.n).padStart(4)} ${l.mark} ${l.text}\n`}</span>)}{edit.cut && <span className="at">The rest is not shown.</span>}</pre>
        </details>
      </div>
      <div className="row">
        <button onClick={() => go(at - 1)} disabled={at === 0}>← Previous</button>
        <span className="grow count">{at + 1} of {edits.length}</span>
        <button onClick={() => go(at + 1)} disabled={at === last}>Next →</button>
      </div>
    </>
  );
}
