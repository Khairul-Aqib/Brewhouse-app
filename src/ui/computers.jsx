// Which of your computers you are working on. A faint icon while it is this one, and the other computer's name in
// green while it is that one. Nothing at all until another computer running Brewhouse is found.
import { useEffect, useRef, useState } from 'react';

const api = window.relaydesk;
// In another computer's window the app hands over only listing and switching; an ordinary browser tab gets neither.
const host = api.remote ? window.brewhouseHost : {
  computers: () => api.listComputers(),
  switchTo: (id) => api.switchComputer(id),
};

const Screen = () => (
  <svg viewBox="0 0 24 22" width="18" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="14" rx="2.5" /><path d="M8 20h8M12 16v4" /></svg>
);
const Laptop = () => (
  <svg viewBox="0 0 24 22" width="18" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><rect x="4" y="3" width="16" height="12" rx="2" /><path d="M2 19h20" /></svg>
);
const icon = (label) => (/laptop/i.test(label) ? <Laptop /> : <Screen />);

export function Computers() {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(false);
  const [pairing, setPairing] = useState(null); // the computer a code is being typed for
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [power, setPower] = useState(null); // of the computer being worked on
  const box = useRef(null);
  useEffect(() => {
    if (!host || !api.remote || !open) return undefined;
    const look = () => api.power().then((now) => { if (now) setPower(now); }, () => {});
    look();
    const timer = setInterval(look, 30000);
    return () => clearInterval(timer);
  }, [open]);
  useEffect(() => {
    if (!host) return undefined;
    let current = true;
    const look = () => host.computers().then((found) => { if (current && found?.computers) setList(found); }, () => {});
    look();
    const timer = setInterval(look, open ? 5000 : 60000);
    return () => { current = false; clearInterval(timer); };
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', away);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away); };
  }, [open]);
  if (!host || !list?.computers.length) return null;

  const there = list.computers.find((c) => c.id === list.current);
  const run = async (fn, c) => {
    setBusy(true); setError('');
    try {
      const answer = await fn();
      if (answer?.needsCode && !api.remote) { setPairing(c); setCode(''); }
      else if (answer?.needsCode) setError(`Go back to this PC first, and connect to your ${c.label} from there.`);
      else if (answer?.error) setError(answer.error);
      else { setOpen(false); setPairing(null); }
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const pick = (c) => {
    if (c.id === list.current) return setOpen(false);
    if (!c.paired) { setError(''); setCode(''); return setPairing(c); }
    return run(() => host.switchTo(c.id), c);
  };
  const connect = () => { if (code.length === 6 && !busy) run(() => api.pairComputer(pairing.id, code), pairing); };
  const row = (c, label, note) => (
    <button type="button" key={c.id} className={c.id === list.current ? 'computer on' : 'computer'} disabled={busy || c.online === false} onClick={() => pick(c)}>
      {icon(label)}
      <span><b>{label}</b><small>{note}</small>
        {api.remote && power && c.id === list.current && <small className={`computer-power${power.plugged ? '' : power.percent <= 20 ? ' low' : ' on-battery'}`}>{power.percent}% · {power.plugged ? 'plugged in' : 'on battery'}</small>}</span>
      {c.id === list.current && <em aria-hidden="true">✓</em>}
    </button>
  );
  const here = list.current === 'local';
  return (
    <div className={`computers${api.remote ? ' hosted' : ''}`} ref={box}>
      <button type="button" className={`computers-chip${there ? ' there' : ''}${open ? ' open' : ''}`} aria-haspopup="true" aria-expanded={open}
        title="Choose which computer to work on" aria-label={there ? `Working on ${there.label}. Choose a computer` : 'Choose which computer to work on'}
        onClick={() => { setOpen(!open); setPairing(null); setError(''); }}>
        {there ? <>{icon(there.label)}<span>{there.label}</span><i aria-hidden="true">▾</i></> : <Screen />}
      </button>
      {open && (
        <div className="computers-menu">
          {pairing ? (
            <form onSubmit={(e) => { e.preventDefault(); connect(); }}>
              <button type="button" className="computers-back" onClick={() => { setPairing(null); setError(''); }}>‹ Connect to {pairing.label}</button>
              <input autoFocus inputMode="numeric" autoComplete="off" placeholder="••••••" aria-label="Six digit code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              <p>On your {pairing.label.toLowerCase() === 'pc' ? 'PC' : pairing.label.toLowerCase()}: Profile → Devices → Add a device</p>
              <button type="submit" className="primary" disabled={code.length !== 6 || busy}>{busy ? 'Connecting…' : 'Connect'}</button>
            </form>
          ) : (
            <>
              <small className="computers-title">Work on</small>
              {row({ id: 'local' , paired: true }, api.remote ? 'This computer' : list.here, here ? 'You’re here' : 'Go back')}
              {list.computers.map((c) => row(c, c.label, c.id === list.current ? 'You’re here' : !c.online ? 'Off or asleep' : c.paired ? 'On' : 'On · tap to connect'))}
            </>
          )}
          {error && <p className="computers-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
