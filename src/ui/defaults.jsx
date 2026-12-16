// The Defaults tab: what every new chat starts with.
import { useEffect } from 'react';
import { AGENTS, AI, NAME, cap, modelLabel, effortName } from './labels.js';
import { Popover } from './popover.jsx';
import { Character } from './characters.jsx';

const api = window.relaydesk;

// A saved choice stays listed while the models are still being read, written as a name and not as its id.
const withSaved = (value, options, show) => (value && !options.some(([id]) => id === value) ? [...options, [value, show(value)]] : options);

// For long names, which would wrap unevenly as buttons side by side.
function Drop({ label, value, options, change, show }) {
  const all = withSaved(value, options, show);
  return (
    <div className="default-drop">
      <Popover title={label} label={<><span>{all.find(([id]) => id === value)?.[1]}</span><span className="caret">▾</span></>}>
        {all.map(([id, name]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => change(id)}><span className="grow">{name}</span>{value === id && <span className="tick">✓</span>}</button>)}
      </Popover>
    </div>
  );
}

function Pick({ label, value, options, change, show = cap }) {
  const all = withSaved(value, options, show);
  return (
    <div className="seg" role="group" aria-label={label}>
      {all.map(([id, name]) => <button key={id} className={value === id ? 'on' : ''} aria-pressed={value === id} onClick={() => change(id)}>{name}</button>)}
    </div>
  );
}

export function Defaults({ s }) {
  const d = s.defaults;
  // Codex and Gemini are asked for their models the first time they are wanted.
  useEffect(() => { for (const agent of ['codex', 'agy']) if (!s.models[agent]?.models) api.loadModels(agent); }, []);
  const save = (change) => api.saveDefaults({ ...d, ...change });
  const list = (agent) => s.models[agent]?.models ?? [];
  const models = (agent) => [['', 'Last used'], ['default', 'Default'], ...list(agent).map((m) => [m.id, modelLabel(m.name)])];
  const levels = (agent) => (agent === 'claude' ? s.efforts.claude ?? [] : [...new Set(list('codex').flatMap((m) => m.efforts ?? []))]);
  const efforts = (agent) => [['', 'Last used'], ['default', 'Default'], ...levels(agent).map((l) => [l, effortName(l)])];

  // The next new chat, said in one sentence.
  const who = d.agent;
  const chosen = d.models[who];
  const model = chosen === '' ? 'your last-used model' : chosen === 'default' ? `${AI[who]}’s own model` : modelLabel(list(who).find((m) => m.id === chosen)?.name ?? chosen);
  const level = d.efforts[who];
  const effort = who === 'agy' ? '' : level === '' ? ' at your last-used effort' : level === 'default' ? ' at its own effort' : ` at ${effortName(level).toLowerCase()} effort`;

  const mode = who === 'claude' && d.auto ? ', on Auto' : '';

  return (
    <>
      {s.error && <div className="banner bad">{s.error}</div>}
      <section className="default-hero">
        <Character who={who} />
        <div className="grow">
          <small>YOUR NEXT NEW CHAT</small>
          <h2>{NAME[who]} answers, {chosen === '' && level === '' && who !== 'agy' ? 'with the model and effort you used last' : `with ${model}${effort}`}{mode}</h2>
          <p className="muted">Also used for new tasks from your phone. Chats you already have keep their own settings.</p>
        </div>
        <Pick label="Who answers first" value={who} options={AGENTS.map((a) => [a, NAME[a]])} change={(agent) => save({ agent })} />
      </section>
      {!s.folder && <p className="muted">Open a project to choose models.</p>}
      <div className="default-table">
        {AGENTS.map((agent) => (
          <div className="default-row" key={agent}>
            <div className="default-name"><Character who={agent} /><b>{NAME[agent]}</b></div>
            {(() => {
              const Model = agent === 'agy' ? Drop : Pick;
              return <Model show={modelLabel} label={`${NAME[agent]} model`} value={d.models[agent]} options={models(agent)} change={(id) => save({ models: { ...d.models, [agent]: id } })} />;
            })()}
            {agent !== 'agy'
              ? <Pick show={effortName} label={`${NAME[agent]} effort`} value={d.efforts[agent]} options={efforts(agent)} change={(id) => save({ efforts: { ...d.efforts, [agent]: id } })} />
              : <span className="muted">Effort is set by the model.</span>}
          </div>
        ))}
      </div>
      <div className="default-toggles">
        <label className="plugin">
          <span className="grow"><b>Ask before a cold send</b><small>Warns you when a message would cost extra.</small></span>
          <input type="checkbox" className="toggle" checked={s.guard === 'ask'} onChange={(e) => api.setGuard(e.target.checked ? 'ask' : 'show')} />
        </label>
        <label className="plugin">
          <span className="grow"><b>Helper agents</b><small>Faster big jobs, more of your limit.</small></span>
          <input type="checkbox" className="toggle" checked={d.helpers} onChange={(e) => save({ helpers: e.target.checked })} />
        </label>
        <label className="plugin">
          <span className="grow"><b>Auto mode</b><small>Latte acts without asking first.</small></span>
          <input type="checkbox" className="toggle" checked={d.auto} onChange={(e) => save({ auto: e.target.checked })} />
        </label>
      </div>
    </>
  );
}
