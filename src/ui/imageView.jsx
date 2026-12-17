// A picture open in the editor. It opens fitted; Ctrl+wheel (or a pinch) and the buttons zoom, and Fit goes back.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const api = window.relaydesk;
const STEP = 1.25;
const clamp = (zoom) => Math.min(8, Math.max(0.05, zoom));

// Not in a browser on another computer, which cannot read this PC's files.
export const isImage = (path) => !api.remote && /\.(?:png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(path ?? '');

function addressOf(folder, path) {
  const parts = `${folder}\\${path}`.split(/[\\/]+/).filter(Boolean)
    .map((part, i) => (i === 0 && /^[a-z]:$/i.test(part) ? part : encodeURIComponent(part)));
  return (/^[\\/]{2}/.test(folder) ? 'file://' : 'file:///') + parts.join('/');
}

const fileSize = (n) => (n < 1024 ? `${n} bytes` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

// about(text) puts the dimensions and size in the editor's status bar.
export function ImageView({ chatId, folder, path, shown, about }) {
  const [stamp, setStamp] = useState(undefined); // undefined until asked; null when the file is gone
  const [bytes, setBytes] = useState(null);
  const [natural, setNatural] = useState(null); // { w, h }
  const [broken, setBroken] = useState(false);
  const [zoom, setZoom] = useState(null); // times its own size; null is fitted
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const box = useRef(null);

  // Follows the disk, so a picture that an AI or another program writes over is drawn again.
  useEffect(() => {
    if (!shown) return undefined;
    let gone = false;
    const check = () => api.fileStamp(chatId, path).then((now) => { if (!gone) setStamp(now); });
    check();
    const timer = setInterval(check, 2000);
    return () => { gone = true; clearInterval(timer); };
  }, [chatId, path, shown]);
  useEffect(() => {
    setBroken(false);
    if (stamp === undefined || stamp === null) return undefined;
    let gone = false;
    api.entryInfo(chatId, path).then((r) => { if (!gone) setBytes(typeof r?.size === 'number' ? r.size : null); });
    return () => { gone = true; };
  }, [chatId, path, stamp]);
  useEffect(() => {
    const parts = [natural?.w ? `${natural.w} × ${natural.h}` : '', bytes === null ? '' : fileSize(bytes)];
    about(stamp === null || broken ? '' : parts.filter(Boolean).join(' · '));
  }, [natural, bytes, stamp, broken]);
  useLayoutEffect(() => {
    if (!box.current) return undefined;
    const watch = new ResizeObserver(([entry]) => setRoom({ w: entry.contentRect.width, h: entry.contentRect.height }));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [stamp === null, broken]);

  const fitted = natural?.w && room.w ? Math.min(1, room.w / natural.w, room.h / natural.h) : 1;
  const scale = zoom ?? fitted;
  const by = useRef(() => {});
  by.current = (factor) => setZoom(clamp(scale * factor));
  useEffect(() => {
    const around = box.current;
    if (!around) return undefined;
    // Added here because React's own wheel handler cannot stop the browser from zooming the whole page.
    const wheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      by.current(e.deltaY < 0 ? STEP : 1 / STEP);
    };
    around.addEventListener('wheel', wheel, { passive: false });
    return () => around.removeEventListener('wheel', wheel);
  }, [stamp === null, broken]);

  if (stamp === null) return <p className="empty muted">This file is no longer there.</p>;
  if (broken) return <p className="empty muted">This picture could not be shown. It may be damaged or still being written.</p>;
  return (
    <div className="image-view">
      <div className="image-scroll" ref={box}>
        {stamp !== undefined && (
          <img src={`${addressOf(folder, path)}?v=${encodeURIComponent(stamp)}`} alt={path} draggable={false}
            style={natural?.w ? { width: natural.w * scale } : undefined}
            onLoad={(e) => setNatural({ w: e.target.naturalWidth, h: e.target.naturalHeight })} onError={() => setBroken(true)} />
        )}
      </div>
      <div className="image-zoom">
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => by.current(1 / STEP)}>−</button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => by.current(STEP)}>+</button>
        <button type="button" className="fit" aria-pressed={zoom === null} onClick={() => setZoom(null)}>Fit</button>
      </div>
    </div>
  );
}
