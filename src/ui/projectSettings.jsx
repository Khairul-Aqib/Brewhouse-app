// What new chats in one project start with, over the Defaults on your profile.
import { useEffect, useState } from 'react';
import { AGENTS, NAME, modelLabel, effortName } from './labels.js';
import { Character } from './characters.jsx';
import { Dialog } from './dialog.jsx';
import { Popover } from './popover.jsx';

const api = window.relaydesk;

function Drop({ label, value, options, change }) {
  // A saved choice stays listed while the choices are still being read.
  const all = value && !options.some(([id]) => id === value) ? [...options, [value, modelLabel(value)]] : options;
  return (
    <Popover title={label} label={<><span className={value ? undefined : 'unset'}>{all.find(([id]) => id === value)?.[1]}</span><span className="caret">▾</span></>}>
      {all.map(([id, name]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => change(id)}><span className="grow">{name}</span>{value === id && <span className="tick">✓</span>}</button>)}
    </Popover>
  );
}

export function ProjectSettings({ s, name, close }) {
  const [draft, setDraft] = useState(() => ({ accounts: {}, models: {}, efforts: {}, auto: null, ...s.projectSettings }));
  useEffect(() => { for (const agent of ['codex', 'agy']) if (!s.models[agent]?.models) api.loadModels(agent); }, []);
  const set = (field, agent) => (value) => setDraft((d) => ({ ...d, [field]: { ...d[field], [agent]: value } }));
  const list = (agent) => s.models[agent]?.models ?? [];
  const same = [['', 'Same as Defaults'], ['default', 'Default']];
  const levels = (agent) => (agent === 'claude' ? s.efforts.claude ?? [] : [...new Set(list('codex').flatMap((m) => m.efforts ?? []))]);
  const auto = draft.auto ?? s.defaults.auto;
  const save = async () => { if (await api.saveProjectSettings(draft) !== false) close(); };
  return (
    <Dialog close={close} title={`${name} settings`} sub="New chats in this project start with these.">
      <div className="project-table">
        <div className="project-row head"><span /><span>Account</span><span>Model</span><span>Effort</span></div>
        {AGENTS.map((agent) => (
          <div className="project-row" key={agent}>
            <div className="project-who"><Character who={agent} /><b>{NAME[agent]}</b></div>
            <Drop label={`${NAME[agent]} account`} value={draft.accounts[agent] ?? ''} change={set('accounts', agent)}
              options={[['', 'Last used'], ...(s.accounts[agent] ?? []).map((a) => [a.id, a.name === a.label ? a.name : `${a.name} (${a.label})`])]} />
            <Drop label={`${NAME[agent]} model`} value={draft.models[agent] ?? ''} change={set('models', agent)}
              options={[...same, ...list(agent).map((m) => [m.id, modelLabel(m.name)])]} />
            {agent === 'agy' ? <span className="set-by">Set by the model</span>
              : <Drop label={`${NAME[agent]} effort`} value={draft.efforts[agent] ?? ''} change={set('efforts', agent)} options={[...same, ...levels(agent).map((l) => [l, effortName(l)])]} />}
          </div>
        ))}
      </div>
      <label className="plugin">
        <span className="grow"><b>Auto mode</b><small>Latte acts without asking first.{draft.auto === null && ' Following your Defaults.'}</small></span>
        {draft.auto !== null && <button type="button" className="follow" onClick={(e) => { e.preventDefault(); setDraft((d) => ({ ...d, auto: null })); }}>Follow Defaults</button>}
        <input type="checkbox" className="toggle" aria-label="Auto mode" checked={auto} onChange={(e) => setDraft((d) => ({ ...d, auto: e.target.checked }))} />
      </label>
      <div className="row end"><button type="button" onClick={close}>Cancel</button><button type="button" className="primary" onClick={save}>Save</button></div>
    </Dialog>
  );
}
