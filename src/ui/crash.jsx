// What you see when something goes wrong: a card in place of the window when its code throws an error, and a
// note after the whole app was cut off last time. (When the window's process stops, crash.html is shown instead.)
import { Component, useEffect, useState } from 'react';

const api = window.relaydesk;

const copyText = (text) => api.copy(text);
const reload = () => (api.remote || !api.reloadWindow ? window.location.reload() : api.reloadWindow());

function Card({ error }) {
  const [shown, setShown] = useState(true);
  const [copied, setCopied] = useState(false);
  const details = [
    `window error · ${error.message}`,
    new Date().toLocaleString(),
    '',
    error.stack ?? '',
  ].join('\n').trim();
  return (
    <div className="crash-page">
      <div className="crash-card" role="alert">
        <div className="crash-icon" aria-hidden="true">⚠</div>
        <h2>Brewhouse hit a problem</h2>
        <p>The window stopped working because of an error. Your chats and projects are saved.</p>
        <div className="crash-buttons">
          <button type="button" className="go" autoFocus onClick={reload}>Reload</button>
          <button type="button" onClick={() => { copyText(details); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy details'}</button>
          <button type="button" onClick={() => setShown(!shown)}>{shown ? 'Hide details' : 'Show details'}</button>
        </div>
        <pre className="crash-details" hidden={!shown}>{details}</pre>
      </div>
    </div>
  );
}

// An error while drawing would otherwise leave an empty window with nothing to say what happened.
export class CrashBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error: error instanceof Error ? error : new Error(String(error)) }; }

  componentDidCatch(error) { console.error(error); }

  render() { return this.state.error ? <Card error={this.state.error} /> : this.props.children; }
}

// Brewhouse was cut off last time: the whole app crashed, was killed, or lost power. Shown once, at the top.
export function ExitNote() {
  const [note, setNote] = useState(null);
  useEffect(() => {
    if (api.remote) return;
    api.lastExit().then((found) => setNote(found), () => {});
  }, []);
  if (!note) return null;
  const when = new Date(note.at);
  const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const details = [`Brewhouse closed unexpectedly. It was last seen running at ${when.toLocaleString()}.`,
    ...(note.lines.length ? ['', 'crash.log:', ...note.lines] : ['', 'Nothing was written to crash.log.'])].join('\n');
  return (
    <div className="exit-note" role="status">
      <span>⚠ <b>Brewhouse closed unexpectedly last time</b> (about {time}).</span>
      <button type="button" onClick={() => copyText(details)}>Copy details</button>
      <button type="button" onClick={() => { setNote(null); api.dismissLastExit(); }}>Dismiss</button>
    </div>
  );
}
