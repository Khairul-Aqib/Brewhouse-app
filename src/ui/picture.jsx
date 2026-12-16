import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const STEP = 1.25;
const MOST = 8; // times the picture's own size

// The large picture. It opens fitted to the window. A click on it switches between fitted and zoomed in,
// Ctrl+wheel (or a pinch) and the + and - keys zoom further, and 0 fits it again. Zoomed in, it scrolls.
// A click beside it or Esc closes it.
function Viewer({ src, alt, close }) {
  const [zoom, setZoom] = useState(null); // times its own size; null is fitted
  const box = useRef(null);
  const image = useRef(null);
  const point = useRef(null); // what stays in place while zooming

  // `next` makes the new zoom from the current one; `at` is where the pointer is, or else the middle.
  const change = (next, at) => {
    const rect = image.current.getBoundingClientRect();
    if (!image.current.naturalWidth || !rect.width) return;
    const x = at?.clientX ?? window.innerWidth / 2;
    const y = at?.clientY ?? window.innerHeight / 2;
    point.current = { x, y, fx: (x - rect.left) / rect.width, fy: (y - rect.top) / rect.height };
    const now = rect.width / image.current.naturalWidth;
    const wanted = next(now);
    setZoom(wanted === null ? null : Math.min(MOST, Math.max(Math.min(now, 0.1), wanted)));
  };

  useLayoutEffect(() => {
    const kept = point.current;
    if (!kept) return;
    const rect = image.current.getBoundingClientRect();
    box.current.scrollLeft += rect.left + kept.fx * rect.width - kept.x;
    box.current.scrollTop += rect.top + kept.fy * rect.height - kept.y;
    point.current = null;
  }, [zoom]);

  useEffect(() => {
    const press = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === '+' || e.key === '=') change((now) => now * STEP);
      else if (e.key === '-') change((now) => now / STEP);
      else if (e.key === '0') change(() => null);
      else return;
      e.preventDefault();
    };
    // Added here because React's own wheel handler cannot stop the browser from zooming the whole page.
    const wheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      change((now) => now * (e.deltaY < 0 ? STEP : 1 / STEP), e);
    };
    const around = box.current;
    window.addEventListener('keydown', press);
    around.addEventListener('wheel', wheel, { passive: false });
    return () => { window.removeEventListener('keydown', press); around.removeEventListener('wheel', wheel); };
  });

  // A press on the scroll bars is not a press beside the picture.
  const beside = (e) => {
    if (e.target === box.current && e.nativeEvent.offsetX < box.current.clientWidth && e.nativeEvent.offsetY < box.current.clientHeight) close();
  };

  return (
    <div ref={box} className={zoom === null ? 'overlay viewer' : 'overlay viewer zoomed'} role="dialog" aria-label={alt} onClick={beside}>
      <img ref={image} src={src} alt={alt} title={zoom === null ? 'Click to zoom in' : 'Click to fit'}
        style={zoom === null ? undefined : { width: image.current.naturalWidth * zoom }}
        onClick={(e) => change((now) => (zoom === null ? Math.max(1, now * 2) : null), e)} />
    </div>
  );
}

// A small picture that opens large when clicked.
export function Picture({ src, alt, onError }) {
  const [large, setLarge] = useState(false);
  return (
    <>
      <button type="button" className="thumb" title="Click to view" onClick={() => setLarge(true)}><img src={src} alt={alt} onError={onError} /></button>
      {large && <Viewer src={src} alt={alt} close={() => setLarge(false)} />}
    </>
  );
}
