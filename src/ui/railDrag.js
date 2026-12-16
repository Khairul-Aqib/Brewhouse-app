// Carrying a project or group down the rail. A copy follows the pointer, and a line or ring shows where it
// would land. Positions are written straight to the copy, so nothing is re-rendered while moving.
const START = 5; // pixels of movement before a press becomes a drag, so a click still opens the project
const MARKS = ['drop-before', 'drop-after', 'drop-into'];

// What is under the pointer: another item and which part of it, or the empty end of the list.
function target(x, y, id, isGroup) {
  const under = document.elementFromPoint(x, y);
  if (!under?.closest('.projects-list')) return null;
  const node = under.closest('[data-rail]');
  if (!node) {
    const items = [...document.querySelectorAll('.projects-list [data-rail]')];
    const last = items.at(-1)?.getBoundingClientRect();
    return last && y > last.bottom ? { node: null, over: null, where: 'after' } : null;
  }
  if (node.dataset.rail === id) return null;
  const box = node.getBoundingClientRect();
  const part = (y - box.top) / box.height;
  // The middle groups. Inside a group, or when carrying a group, there is only above and below.
  const into = !isGroup && node.dataset.grouped === undefined && part > 0.28 && part < 0.72;
  return { node, over: node.dataset.rail, where: into ? 'into' : part < 0.5 ? 'before' : 'after' };
}

// Returns a function that drops everything at once.
export function carryProject(event, id, drop) {
  const tile = event.currentTarget;
  const isGroup = tile.dataset.group !== undefined;
  const from = tile.getBoundingClientRect();
  const start = { x: event.clientX, y: event.clientY };
  let copy = null;
  let spot = null;

  const mark = (next) => {
    spot?.node?.classList.remove(...MARKS);
    spot = next;
    spot?.node?.classList.add(`drop-${spot.where}`);
  };
  const listen = (on) => {
    const change = on ? 'addEventListener' : 'removeEventListener';
    window[change]('pointermove', move);
    window[change]('pointerup', release);
    window[change]('pointercancel', end);
    window[change]('blur', end);
    window[change]('keydown', key, true);
  };
  function end() {
    listen(false);
    mark(null);
    document.body.classList.remove('carrying');
    tile.classList.remove('lifted');
    copy?.remove();
    copy = null;
  }
  function move(e) {
    const x = e.clientX - start.x;
    const y = e.clientY - start.y;
    if (!copy) {
      if (Math.hypot(x, y) < START) return;
      copy = tile.cloneNode(true);
      copy.removeAttribute('data-rail');
      copy.classList.add('rail-carried');
      Object.assign(copy.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
      tile.closest('.projects').append(copy);
      tile.classList.add('lifted');
      document.body.classList.add('carrying');
    }
    copy.style.transform = `translate(${x}px, ${y}px) scale(1.08)`;
    mark(target(e.clientX, e.clientY, id, isGroup));
  }
  // Letting go must not also count as a click.
  const noClick = () => {
    const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', swallow, true);
    setTimeout(() => window.removeEventListener('click', swallow, true));
  };
  function release() {
    const landed = copy ? spot : null;
    if (copy) noClick();
    end();
    if (landed) drop(landed.over, landed.where);
  }
  function key(e) {
    if (e.key !== 'Escape' || !copy) return;
    e.stopImmediatePropagation();
    window.addEventListener('pointerup', noClick, { once: true, capture: true }); // the button is still down
    end();
  }
  listen(true);
  return end;
}
