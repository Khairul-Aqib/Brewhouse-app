// Carrying a board card with the pointer. A copy of the card follows the pointer exactly, and glides into
// place when let go. Positions are written straight to that copy, so nothing is re-rendered while moving.
const START = 5; // pixels of movement before a press becomes a drag, so a click still opens the card

// Where the card would go: the stage under the pointer, and the card it would sit above.
function target(x, y, id) {
  const stage = document.elementFromPoint(x, y)?.closest('.stage');
  if (!stage) return null;
  const next = [...stage.querySelectorAll('.kcard[data-id]')].filter((c) => c.dataset.id !== id)
    .find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
  return { stage: stage.dataset.stage, before: next?.dataset.id ?? null };
}

// Returns a function that drops everything at once, for when the board closes.
export function carry(event, id, { lift, over, drop, rest }) {
  const card = event.currentTarget;
  const from = card.getBoundingClientRect();
  const start = { x: event.clientX, y: event.clientY };
  let copy = null;
  let spot = null;
  let at = { x: 0, y: 0 };
  let timer = null;

  const place = (x, y, held) => { copy.style.transform = `translate(${x}px, ${y}px)${held ? ' rotate(2.5deg) scale(1.04)' : ''}`; };
  const listen = (on) => {
    const change = on ? 'addEventListener' : 'removeEventListener';
    window[change]('pointermove', move);
    window[change]('pointerup', release);
    window[change]('pointercancel', cancel);
    window[change]('blur', cancel);
    window[change]('keydown', key, true);
  };
  const end = () => {
    clearTimeout(timer);
    listen(false);
    document.body.classList.remove('carrying');
    if (copy) { copy.remove(); copy = null; rest(); }
  };
  // Glides to where the card now is, then shows the real one again.
  const settle = () => {
    const now = document.querySelector(`.kcard[data-id="${id}"]`);
    if (!copy || !now || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return end();
    const to = now.getBoundingClientRect();
    copy.classList.add('landing');
    place(to.left - from.left, to.top - from.top, false);
    timer = setTimeout(end, 200);
  };
  function move(e) {
    at = { x: e.clientX - start.x, y: e.clientY - start.y };
    if (!copy) {
      if (Math.hypot(at.x, at.y) < START) return;
      copy = card.cloneNode(true);
      copy.removeAttribute('data-id');
      copy.classList.add('carried');
      Object.assign(copy.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
      document.body.append(copy);
      document.body.classList.add('carrying');
      lift(id);
    }
    place(at.x, at.y, true);
    spot = target(e.clientX, e.clientY, id);
    over(spot);
  }
  async function finish(where) {
    listen(false);
    if (!copy) return;
    over(null);
    if (where) await drop(id, where.stage, where.before);
    // The board redraws first, so the card's new place can be measured.
    timer = setTimeout(settle, 30);
  }
  // Letting go over the card itself must not also count as a click on it.
  const noClick = () => {
    const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', swallow, true);
    setTimeout(() => window.removeEventListener('click', swallow, true));
  };
  const release = () => { if (copy) noClick(); finish(spot); };
  const cancel = () => finish(null);
  function key(e) {
    if (e.key !== 'Escape' || !copy) return;
    e.stopImmediatePropagation(); // Escape puts the card back; it does not also close the board
    window.addEventListener('pointerup', noClick, { once: true, capture: true }); // the button is still down
    finish(null);
  }
  listen(true);
  return end;
}
