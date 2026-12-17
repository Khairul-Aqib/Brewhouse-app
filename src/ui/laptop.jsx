// On another computer: whether the laptop doing the work is plugged in, and how much battery it has left.
import { useEffect, useRef, useState } from 'react';

const api = window.relaydesk;

export function Laptop() {
  const [power, setPower] = useState(null);
  const was = useRef(null);
  useEffect(() => {
    const look = () => api.power().then((now) => {
      if (!now) return;
      if (was.current?.plugged && !now.plugged) api.alerts?.show('Laptop unplugged', `${now.percent}% battery left. Plug it in to keep working.`);
      was.current = now;
      setPower(now);
    }).catch(() => {}); // unreachable: the page already says it is reconnecting
    look();
    const timer = setInterval(look, 30000);
    return () => clearInterval(timer);
  }, []);
  if (!power || window.brewhouseHost) return null; // in the app it is shown in the computer switcher instead
  const tone = power.plugged ? '' : power.percent <= 20 ? ' low' : ' on-battery';
  return (
    <span className={`laptop${tone}`} title={power.plugged ? 'Your laptop is plugged in' : 'Your laptop is running on battery'}>
      <i aria-hidden="true" style={{ '--level': `${power.percent}%` }} />
      Laptop {power.percent}% · {power.plugged ? 'plugged in' : 'on battery'}
    </span>
  );
}
