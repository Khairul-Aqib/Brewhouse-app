// What changed in the project folder since the last commit.
import { useEffect, useState } from 'react';

const tone = (line) => (line[0] === '+' ? 'plus' : line[0] === '-' ? 'minus' : line[0] === '@' ? 'at' : '');

export const Totals = ({ added, removed }) => <span className="totals"><b className="plus">+{added}</b> <b className="minus">−{removed}</b></span>;

export function ChangeList({ data, refresh }) {
  const [open, setOpen] = useState({});
  useEffect(() => { refresh(); }, []);
  if (!data) return <p>Reading the changes…</p>;
  if (data.error) return <p>{data.error}</p>;
  if (!data.files.length) return <p>Nothing has changed since the last commit.</p>;
  return (
    <>
      <div className="row">
        <span className="grow">{data.files.length} {data.files.length === 1 ? 'file' : 'files'} <Totals added={data.added} removed={data.removed} /></span>
        <button onClick={refresh}>Refresh</button>
      </div>
      <div className="changes">
        {data.files.map((f) => (
          <details key={f.path} onToggle={(e) => { const now = e.currentTarget.open; setOpen((o) => ({ ...o, [f.path]: now })); }}>
            <summary><span className="grow">{f.path}</span>{f.status !== 'changed' && <em>{f.status}</em>}<Totals added={f.added} removed={f.removed} /></summary>
            {open[f.path] && (f.lines.length
              ? <pre>{f.lines.map((line, i) => <span key={i} className={tone(line)}>{line || ' '}{'\n'}</span>)}{f.cut && <span className="at">The rest is not shown.</span>}</pre>
              : <p>No text to show.</p>)}
          </details>
        ))}
      </div>
      {data.more > 0 && <p>{data.more} more files are not shown.</p>}
    </>
  );
}
