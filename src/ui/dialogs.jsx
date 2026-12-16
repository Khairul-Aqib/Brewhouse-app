// The smaller windows: handoff notes, changes, replay, model and effort.
import { useEffect, useState } from 'react';
import { Dialog, askHere } from './dialog.jsx';
import { ChangeList } from './changes.jsx';
import { ReplaySteps } from './replay.jsx';
import { AI, effortName, modelLabel } from './labels.js';

const api = window.relaydesk;

const NOTES_TEMPLATE = '## Goal\n\n## Progress\n\n## Decisions and why\n\n## Open problems\n\n## Next steps\n';

export function Notes({ s, close }) {
  const [value, setValue] = useState(s.notes);
  const [chatId] = useState(s.chatId);
  const tooLong = value.trim().length > s.notesLimit;
  const leave = () => {
    if (value === s.notes) return close();
    askHere({ message: 'Close without saving your changes to the notes?', buttons: ['Keep editing', 'Close without saving'], answer: (yes) => { if (yes) close(); } });
  };
  const save = async () => {
    const next = await api.saveNotes(chatId, value);
    if (!next.error) close();
  };
  return (
    <Dialog close={leave} title="Handoff notes" sub="Passed to each AI in this chat.">
        <p>A short summary you control. Each AI session gets it with your next message, and again after you change it. A new account or fresh session gets it too. Don't put passwords or keys here.</p>
        {s.error && <div className="banner bad">{s.error}</div>}
        <textarea className="notes-box" aria-label="Handoff notes" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        <div className="row">
          <span className={tooLong ? 'grow count over' : 'grow count'}>{value.trim().length} / {s.notesLimit} characters</span>
          {!value.trim() && <button onClick={() => setValue(NOTES_TEMPLATE)}>Insert headings</button>}
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={save} disabled={tooLong || !!s.running}>Save</button>
        </div>
    </Dialog>
  );
}

export function Changes({ chatId, close }) {
  const [data, setData] = useState(null);
  const refresh = async () => { setData(null); setData(await api.changes()); };
  return (
    <Dialog close={close} title="Changes" sub="Since the last commit, whoever made them.">
      <ChangeList key={chatId} data={data} refresh={refresh} />
    </Dialog>
  );
}

export function Replay({ close }) {
  const [edits, setEdits] = useState(null);
  useEffect(() => { api.replay().then(setEdits); }, []);
  return (
    <Dialog close={close} title="Replay edits" sub="What Latte changed in the last reply.">
      <ReplaySteps edits={edits} />
    </Dialog>
  );
}

const ABOUT = { sonnet: 'Balanced, for everyday work', opus: 'Most capable, uses more', haiku: 'Quickest and lightest' };

export function Models({ s, agent, close }) {
  const list = s.models[agent];
  // The Codex list is asked for the first time this window opens, or again after a failure.
  useEffect(() => { if (agent !== 'claude' && !list?.models) api.loadModels(agent); }, []);
  const options = [{ id: '', name: 'Default' }, ...(list?.models ?? [])];
  const pick = async (id) => { const next = await api.chooseModel(agent, id); if (!next.error) close(); };
  return (
    <Dialog close={close} who={agent} title={`${AI[agent]} model`} sub="Used from your next message.">
        {s.error && <div className="banner bad">{s.error}</div>}
        {list?.loading && <p>Loading models from {AI[agent]}...</p>}
        {list?.error && <div className="banner bad"><span>Could not load models: {list.error}</span><button onClick={() => api.loadModels(agent)}>Try again</button></div>}
        <div className="choices">
          {options.map((m) => {
            const on = s.model[agent] === m.id;
            const about = m.id === '' ? 'Let the app choose' : agent === 'claude' ? ABOUT[m.id] : m.isDefault ? `${AI[agent]} default` : '';
            return (
              <button key={m.id} className={on ? 'choice on' : 'choice'} aria-pressed={on} onClick={() => pick(m.id)} disabled={!!s.running}>
                <b>{modelLabel(m.name)}</b><small>{about}</small>{on && <span className="mark">✓</span>}
              </button>
            );
          })}
        </div>
        <p className="foot">Which models work, and how much usage they take, depends on your account.</p>
    </Dialog>
  );
}

export function Efforts({ s, agent, close }) {
  const list = s.models[agent];
  useEffect(() => { if (agent !== 'claude' && !list?.models) api.loadModels(agent); }, []);
  const pick = async (level) => { const next = await api.chooseEffort(agent, level); if (!next.error) close(); };
  return (
    <Dialog close={close} who={agent} title={`${AI[agent]} effort`} sub="How hard it thinks, from your next message.">
        {s.error && <div className="banner bad">{s.error}</div>}
        {list?.loading && <p>Loading levels from Codex...</p>}
        {list?.error && <div className="banner bad"><span>Could not load levels: {list.error}</span><button onClick={() => api.loadModels(agent)}>Try again</button></div>}
        {list?.models && s.efforts[agent].length === 0 && <p>Codex listed no effort levels for this model.</p>}
        <div className="levels">
          {['', ...s.efforts[agent]].map((level, i) => {
            const on = s.effort[agent] === level;
            return (
              <button key={level} className={on ? 'level on' : 'level'} aria-pressed={on} onClick={() => pick(level)} disabled={!!s.running}>
                <span className="grow">{effortName(level)}</span>
                {level && <span className="meter-bars" aria-hidden="true">{s.efforts[agent].map((x, n) => <i key={x} className={n < i ? 'full' : ''} />)}</span>}
              </button>
            );
          })}
        </div>
        <p className="foot">Higher levels can be slower and use more of your allowance.{agent === 'claude' ? ' A model that does not support a level may use a lower one.' : ''}</p>
    </Dialog>
  );
}
