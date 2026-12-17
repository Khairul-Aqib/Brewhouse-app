// The Guide tab of the profile: how to use Brewhouse, and its keyboard shortcuts.
import { useState } from 'react';

const At = ({ children }) => <span className="guide-at">{children}</span>;
const Example = ({ children, to }) => <div className="guide-ex"><span>{children}</span>{to && <span className="guide-to">→ {to}</span>}</div>;

function HowTo() {
  return (
    <div className="guide-grid">
      <section className="guide-card"><h3>Talk to one agent</h3>
        <p>Start your message with @ and a name. A name in the middle is just text.</p>
        <Example to="Mocha"><At>@Mocha</At> fix this bug</Example>
        <Example to="whoever is selected">ask <At>@Mocha</At> later</Example>
      </section>
      <section className="guide-card"><h3>Talk to two or three</h3>
        <p>Put all the names at the start. They answer in that order, and each one reads the answers before it.</p>
        <Example to="Mocha, then Latte"><At>@Mocha</At> <At>@Latte</At> discuss this design</Example>
      </section>
      <section className="guide-card"><h3>Who is who</h3>
        <p><b>Latte</b> is Claude. <b>Mocha</b> is Codex. <b>Matcha</b> is Gemini.<br />You need to be signed in to each one you want to use.</p>
        <Example>Profile → Accounts → Add account</Example>
      </section>
      <section className="guide-card"><h3>Start chatting</h3>
        <p><b>Quick chat</b> is for general questions. <b>Open folder</b> is for working on a project, so the agents can read and edit its files.</p>
        <Example>☕ Quick chat&ensp;·&ensp;+ Open folder</Example>
      </section>
      <section className="guide-card"><h3>Send while it’s working</h3>
        <p>Type and press Enter. Your message waits, and sends when the reply finishes.</p>
        <Example>Press <kbd>Ctrl</kbd> <kbd>Enter</kbd> to send it now</Example>
      </section>
      <section className="guide-card"><h3>Reuse a message</h3>
        <p>Save something you type often in Preferences, then call it with /.</p>
        <Example to="Check my code for bugs and tell me what you’d fix"><At>/review</At></Example>
      </section>
    </div>
  );
}

const KEYS = [
  [
    ['Chat', [['Go to chat', 'Ctrl Shift W'], ['Type a message', 'Ctrl T'], ['New chat', 'Ctrl N'], ['Quick chat', 'Ctrl Q'], ['Search chats', 'Ctrl F'], ['New line in a message', 'Shift Enter']]],
    ['Projects', [['Open folder', 'Ctrl O'], ['Switch to project 1–9', 'Ctrl 1 … 9'], ['Project board', 'Ctrl G']]],
  ],
  [
    ['Panels', [['Chat list', 'Ctrl S'], ['Usage and agents', 'Ctrl B'], ['Browser', 'Ctrl Shift Q'], ['Music', 'Ctrl M']]],
    ['Browser', [['New tab', 'Ctrl T'], ['Close tab', 'Ctrl W'], ['Address', 'Ctrl L'], ['Reload', 'Ctrl R'], ['Back', 'Alt Left'], ['Forward', 'Alt Right']]],
    ['Code', [['Files and editor', 'Ctrl Shift E'], ['Search in files', 'Ctrl Shift F'], ['Terminal', 'Ctrl `'], ['Changes', 'Ctrl D'], ['Replay edits', 'Ctrl E'], ['Find in a file', 'Ctrl F'], ['Replace in a file', 'Ctrl H']]],
    ['App', [['Keyboard shortcuts', 'Ctrl /'], ['Zoom in', 'Ctrl +'], ['Zoom out', 'Ctrl −'], ['Reset zoom', 'Ctrl 0'], ['Restart Brewhouse', 'Ctrl Shift R']]],
  ],
];

function Shortcuts() {
  return (
    <div className="guide-keys">
      {KEYS.map((column, i) => (
        <div key={i}>
          {column.map(([title, rows]) => (
            <section className="guide-card" key={title}>
              <h4>{title}</h4>
              {rows.map(([what, keys]) => <div className="guide-row" key={what}>{what}<kbd>{keys}</kbd></div>)}
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Guide({ start = 'How to' }) {
  const [page, setPage] = useState(start);
  return (
    <div className="guide">
      <div className="guide-tabs" role="tablist">
        {['How to', 'Shortcuts'].map((p) => <button key={p} role="tab" aria-selected={p === page} className={p === page ? 'on' : ''} onClick={() => setPage(p)}>{p}</button>)}
      </div>
      {page === 'How to' ? <HowTo /> : <Shortcuts />}
    </div>
  );
}
