// Your own terminal under the editor, in the project's folder. The program runs in the main process.
import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

const api = window.relaydesk;

export function Shell({ chatId, terms, active, setActive, add, end, close }) {
  const n = active;
  const box = useRef(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0); // raised to draw a restarted terminal
  const [height, setHeight] = useState(() => Number(localStorage.getItem('shellHeight')) || 260);

  useEffect(() => {
    const term = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: 13, theme: { background: '#17100e' } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current);
    // Ctrl+C copies when text is selected, and otherwise stops the running command as usual.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || e.key.toLowerCase() !== 'c' || !term.hasSelection()) return true;
      api.copy(term.getSelection());
      term.clearSelection();
      return false;
    });
    let drawn = null; // how much of the output is on screen; null until the old text is written
    let waiting = [];
    let gone = false;
    const show = (d) => { if (d.end > drawn) { term.write(d.data); drawn = d.end; } };
    const stop = api.onShell((id, which, d) => { if (id !== chatId || which !== n) return; if (drawn === null) waiting.push(d); else show(d); });
    // Replies the terminal makes while old text is redrawn must not reach the program.
    let replaying = true;
    term.onData((d) => { if (!replaying) api.shellInput(chatId, n, d); });
    fit.fit();
    api.openShell(chatId, n, term.cols, term.rows).then((r) => {
      if (gone) return;
      if (r.error) return setError(r.error);
      setError('');
      term.write(r.text, () => { drawn = r.end; waiting.forEach(show); waiting = []; replaying = false; });
      term.focus();
    });
    const watch = new ResizeObserver(() => {
      if (!box.current?.offsetParent) return;
      fit.fit();
      api.resizeShell(chatId, n, term.cols, term.rows);
    });
    watch.observe(box.current);
    return () => { gone = true; watch.disconnect(); stop(); term.dispose(); };
  }, [chatId, n, round]);

  // Drag the top edge to change the height.
  const drag = (down) => {
    const from = down.clientY;
    const start = height;
    let next = start;
    const move = (e) => { next = Math.max(120, Math.min(window.innerHeight - 220, start + from - e.clientY)); setHeight(next); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); localStorage.setItem('shellHeight', String(next)); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <section className="terminal shell" style={{ height }}>
      <div className="shell-grip" onPointerDown={drag} title="Drag to resize" />
      <div className="terminal-bar">
        <span className="shell-tabs">
          {terms.map((id) => (
            <span key={id} className={id === n ? 'shell-tab on' : 'shell-tab'}>
              <button title={`PowerShell (Ctrl+${id})`} onClick={() => setActive(id)}>Terminal {id}</button>
              <button className="shut" aria-label={`End terminal ${id}`} title="End this terminal" onClick={() => end(id)}>✕</button>
            </span>
          ))}
          {terms.length < 6 && <button className="plus" title="Another terminal" aria-label="New terminal" onClick={add}>+</button>}
        </span>
        <span>
          <button title="End this terminal and open a new one" onClick={() => api.closeShell(chatId, n).then(() => setRound((r) => r + 1))}>Restart</button>
          <button title="Hide (Ctrl+`). It keeps running." onClick={close}>Hide</button>
        </span>
      </div>
      {error ? <p className="muted">{error}</p> : null}
      <div className="terminal-box" ref={box} />
    </section>
  );
}
