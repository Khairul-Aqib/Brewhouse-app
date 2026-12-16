// A button that opens a small panel above itself. Clicking inside the panel, outside it or Escape closes it.
import { useEffect, useRef, useState } from 'react';

export function Popover({ label, title, disabled, children }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', away);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away); };
  }, [open]);
  return (
    <div className="popover" ref={box}>
      <button type="button" className="chip" title={title} disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="dropdown up" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}
