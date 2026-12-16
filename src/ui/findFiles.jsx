// Search through the project's files, in the editor's side column.
import { useEffect, useRef, useState } from 'react';

const api = window.relaydesk;

// The line with what was found marked, starting near it so that it is in sight.
function Snippet({ text, query }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return text;
  const from = Math.max(0, at - 24);
  return <>{from > 0 && '…'}{text.slice(from, at)}<mark>{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}

export function FindFiles({ chatId, asked, open }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null); // { query, files, more } or { error }
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, [asked]);
  useEffect(() => {
    if (query.trim().length < 2) { setFound(null); return undefined; }
    let current = true;
    const timer = setTimeout(async () => {
      const answer = await api.searchFiles(chatId, query);
      if (current) setFound({ ...answer, query });
    }, 250); // once the typing pauses
    return () => { current = false; clearTimeout(timer); };
  }, [query, chatId]);
  const count = found?.files?.reduce((n, f) => n + f.lines.length, 0) ?? 0;
  return (
    <div className="find">
      <input ref={box} type="search" aria-label="Search in files" placeholder="Search in files" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
      <p className="muted" role="status">
        {found?.error ?? (query.trim().length < 2 ? 'Type two or more characters.' : !found || found.query !== query ? 'Searching…'
          : !count ? 'Nothing found.' : `${found.more ? 'First ' : ''}${count} in ${found.files.length} ${found.files.length === 1 ? 'file' : 'files'}`)}
      </p>
      {found?.files?.map((file) => (
        <div key={file.path} className="find-file">
          <b title={file.path}>{file.path.slice(file.path.lastIndexOf('/') + 1)}<small>{file.path.slice(0, Math.max(0, file.path.lastIndexOf('/')))}</small></b>
          {file.lines.map((hit) => (
            <button key={hit.line} title={`${file.path}:${hit.line}`} onClick={() => open(file.path, hit.line)}>
              <i>{hit.line}</i><span><Snippet text={hit.text} query={found.query} /></span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
