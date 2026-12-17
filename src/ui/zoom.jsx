// Zooming all of Brewhouse, as a browser zooms a page, and the small box that says how far. Pages in the browser
// part have their own zoom (previewView.js), and so does a picture that is open.
import { useEffect, useRef, useState } from 'react';
import { zoomFactor, zoomKey, zoomed } from '../core/zoom.js';

const api = window.relaydesk;
const STORE = 'zoom';

export function useZoom() {
  const [factor, setFactor] = useState(() => zoomFactor(Number(localStorage.getItem(STORE)) || 1));
  const [shown, setShown] = useState(0); // counts up each time you zoom, which brings the box back
  const now = useRef(factor);
  const zoom = useRef((action) => {
    now.current = zoomed(now.current, action);
    setFactor(now.current);
    setShown((n) => n + 1);
  }).current;
  useEffect(() => {
    if (!api.setZoom) return;
    api.setZoom(factor);
    try { localStorage.setItem(STORE, String(factor)); } catch { /* the storage is full */ }
  }, [factor]);
  useEffect(() => {
    if (!api.setZoom) return undefined;
    const press = (e) => {
      const action = zoomKey({ key: e.key, control: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
      if (!action || document.querySelector('.overlay.viewer')) return;
      e.preventDefault();
      e.stopPropagation(); // before the terminal or the editor sees it
      zoom(action);
    };
    let turned = 0;
    const wheel = (e) => {
      if (!e.ctrlKey || e.target.closest?.('.image-view, .overlay.viewer')) return;
      e.preventDefault();
      e.stopPropagation();
      // A wheel notch is about 100; a touchpad pinch arrives in much smaller pieces.
      turned += e.deltaY;
      if (Math.abs(turned) < 40) return;
      zoom(turned < 0 ? 'in' : 'out');
      turned = 0;
    };
    window.addEventListener('keydown', press, true);
    window.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('keydown', press, true);
      window.removeEventListener('wheel', wheel, { capture: true });
    };
  }, []);
  const percent = Math.round(factor * 100);
  const items = api.setZoom ? [null,
    { label: 'Zoom in', key: 'Ctrl +', run: () => zoom('in') },
    { label: 'Zoom out', key: 'Ctrl −', run: () => zoom('out') },
    { label: percent === 100 ? 'Reset zoom' : `Reset zoom (${percent}%)`, key: 'Ctrl 0', disabled: percent === 100, run: () => zoom('reset') },
  ] : [];
  return { percent, shown, zoom, items };
}

export function ZoomBox({ percent, shown, zoom }) {
  const [visible, setVisible] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => { if (shown) setVisible(true); }, [shown]);
  useEffect(() => {
    if (!visible || over) return undefined;
    const timer = setTimeout(() => setVisible(false), 2000);
    return () => clearTimeout(timer);
  }, [visible, over, shown]);
  return (
    <div className={`zoom-box${visible ? ' on' : ''}`} inert={!visible} role="status" onMouseEnter={() => setOver(true)} onMouseLeave={() => setOver(false)}>
      <button type="button" aria-label="Zoom out" onClick={() => zoom('out')}>−</button>
      <span>{percent}%</span>
      <button type="button" aria-label="Zoom in" onClick={() => zoom('in')}>+</button>
      <button type="button" className="reset" onClick={() => zoom('reset')}>Reset</button>
    </div>
  );
}
