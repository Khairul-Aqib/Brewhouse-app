// What an AI is doing. While it works its bubble shows one line, the current step. The rest opens on request,
// and afterwards folds into a button under the reply. Each step is stamped like a loyalty card.
import { useEffect, useState } from 'react';
import { stepWords } from '../core/stepWords.js';
import { NAME } from './labels.js';
import { Character } from './characters.jsx';

const WORDS = { waiting: 'In progress', finished: 'Finished', failed: 'Failed', denied: 'Denied', unknown: 'Outcome unknown' };
const SAID = { failed: ' (failed)', denied: ' (denied)', unknown: ' (outcome unknown)' }; // not by colour alone

export function Stamp({ status }) {
  if (!status) return <span className="stamp note" aria-hidden="true" />;
  return (
    <svg className={`stamp ${status}`} viewBox="0 0 24 24" role="img" aria-label={WORDS[status]}>
      <title>{WORDS[status]}</title>
      <circle cx="12" cy="12" r="10" />
      {status === 'finished' && (
        <g transform="rotate(-12 12 12) translate(4.2 3.6) scale(.65)">
          <path className="coffee" d="M5 11h11v3a5.5 5.5 0 0 1-11 0z" />
          <path d="M4 10h13v4a6.5 6.5 0 0 1-13 0zM17 11.5h1.5a2.5 2.5 0 0 1 0 5H16.5" />
        </g>
      )}
      {(status === 'failed' || status === 'denied') && <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />}
      {status === 'unknown' && <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 16.5v.1" />}
    </svg>
  );
}

// Every step. Click one to see the exact command.
// dropped: how many earlier steps are no longer kept. Only the last 30 are.
const List = ({ steps, dropped = 0 }) => (
  <div className="steps">
    {dropped > 0 && <p className="steps-cut">The first {dropped} {dropped === 1 ? 'step is' : 'steps are'} not kept. This is the last {steps.length}.</p>}
    {steps.map((step, i) => (
      <details key={step.key ?? i} className={`step ${step.status ?? 'note'}`}>
        <summary><Stamp status={step.status} /><span>{stepWords(step)}{SAID[step.status] ?? ''}</span></summary>
        <pre>{step.text}</pre>
      </details>
    ))}
  </div>
);

const count = (n) => `${n} ${n === 1 ? 'step' : 'steps'}`;
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// The button under a finished reply.
export function Steps({ activity, dropped = 0 }) {
  const problems = activity.filter((a) => a.status === 'failed' || a.status === 'denied').length;
  return (
    <details className="activity">
      <summary><span className="pill-steps">{count(activity.length + dropped)}</span>{problems > 0 && <em>{problems} failed or denied</em>}</summary>
      <List steps={activity} dropped={dropped} />
    </details>
  );
}

// The bubble of the AI that is working.
// Claude has replied but is waiting on a job it left running. Its next reply arrives by itself.
export function Background({ background, stop }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const { since, labels, step } = background;
  return (
    <div className="line typing from-claude">
      <Character who="claude" className="avatar" mood="working" />
      <div className="stack">
        <div className="msg from-claude">
          <div className="who">{NAME.claude}<span className="clock">{clock(Math.max(0, now - since))}</span></div>
          <div className="now">
            <Stamp status="waiting" />
            <span className="doing" role="status">{step ? `${step}…` : `Still working in the background: ${labels.join(', ')}`}</span>
            <button type="button" className="pill-steps" onClick={stop}>Stop</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Working({ running, waiting, activity, dropped = 0 }) {
  const [now, setNow] = useState(Date.now);
  const [open, setOpen] = useState(false);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const name = NAME[running.agent];
  const current = !running.stopping && !waiting ? activity.findLast((a) => a.status === 'waiting') : null;
  return (
    <div className={`line typing from-${running.agent}`}>
      <Character who={running.agent} className="avatar" mood={waiting ? 'waiting' : 'working'} />
      <div className="stack">
        <div className={`msg from-${running.agent}`}>
          <div className="who">{name}<span className="clock">{clock(now - running.startedAt)}</span></div>
          <div className="now">
            <Stamp status="waiting" />
            <span className="doing" role="status">{running.stopping ? 'Stopping…' : waiting ? `${name} is waiting for you` : current ? `${stepWords(current)}…` : 'Working on it…'}</span>
            {activity.length > 0 && <button type="button" className="pill-steps" aria-expanded={open} onClick={() => setOpen(!open)}>{count(activity.length + dropped)}</button>}
          </div>
          {/* One mark for each step so far. */}
          {activity.length > 0 && <div className="bar" aria-hidden="true">{activity.map((a, i) => <i key={a.key ?? i} className={a.status ?? 'finished'} />)}</div>}
        </div>
        {open && activity.length > 0 && <div className="popped"><List steps={activity} dropped={dropped} /></div>}
      </div>
    </div>
  );
}
