// Claude's hidden terminal, shown when you ask for it or when it needs you.
import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

export function ClaudeTerminal({ close }) {
  const box = useRef(null);
  useEffect(() => {
    const api = window.relaydesk;
    const term = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, monospace', fontSize: 13, theme: { background: '#17100e' } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current);
    let replaying = true; // so old screen text cannot answer itself back to Claude
    let waiting = [];
    const stop = api.onScreen((d) => { if (replaying) waiting.push(d); else term.write(d); });
    api.screenHistory().then((old) => {
      term.write(old, () => { replaying = false; waiting.forEach((d) => term.write(d)); waiting = []; });
    });
    term.onData((d) => { if (!replaying) api.terminalInput(d); });
    const size = () => { fit.fit(); api.terminalResize(term.cols, term.rows); };
    size();
    term.focus();
    const watch = new ResizeObserver(size);
    watch.observe(box.current);
    return () => { watch.disconnect(); stop(); term.dispose(); };
  }, []);
  return (
    <section className="terminal">
      <div className="terminal-bar"><span>Latte's terminal (Claude)</span><button onClick={close}>Hide</button></div>
      <div className="terminal-box" ref={box} />
    </section>
  );
}
