// Music: our own page over YouTube Music, and the small player in the top bar for everywhere else. YouTube Music
// does the playing and knows the answers; its page stays out of sight unless you ask to see it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const api = window.relaydesk;
const ask = async (op, args) => {
  const reply = await api.musicCall(op, args);
  if (reply?.error) throw new Error(reply.error);
  return reply?.value;
};
const act = (name, value) => api.musicAct(name, value);

// What is playing, or null.
export function useMusic() {
  const [now, setNow] = useState(null);
  useEffect(() => (api.remote ? undefined : api.onMusic(setNow)), []);
  return now;
}

// The position in the song, moving smoothly between the twice-a-second reports from the page.
function usePosition(now) {
  const seen = useRef({ now: null, at: 0 });
  if (seen.current.now !== now) seen.current = { now, at: performance.now() };
  const [, tick] = useState(0);
  const running = Boolean(now?.playing);
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(timer);
  }, [running]);
  if (!now) return 0;
  return Math.min(now.duration, now.time + (running ? Math.min(1.5, (performance.now() - seen.current.at) / 1000) : 0));
}

const lyricsSeen = new Map();
function useLyrics(now, wanted) {
  const id = wanted && now && !now.ad && now.duration ? now.videoId : '';
  const [found, setFound] = useState({ id: '', lines: [], plain: '' });
  useEffect(() => {
    if (!id) return undefined;
    if (!lyricsSeen.has(id)) {
      const job = ask('lyrics', { videoId: id, title: now.title, artist: now.artist, duration: now.duration }).catch(() => { lyricsSeen.delete(id); return { lines: [], plain: '' }; });
      lyricsSeen.set(id, job);
    }
    let here = true;
    lyricsSeen.get(id).then((l) => { if (here) setFound({ id, ...l }); });
    return () => { here = false; };
  }, [id]);
  return id && found.id === id ? found : { id: '', lines: [], plain: '', loading: Boolean(id) };
}
const lineAt = (lines, time) => { let at = -1; for (let i = 0; i < lines.length && lines[i].at <= time + 0.15; i++) at = i; return at; };

const pictures = new Map();
function usePicture(url) {
  const [data, setData] = useState('');
  useEffect(() => {
    setData('');
    if (!url) return undefined;
    // One that did not arrive is asked for again the next time it is shown.
    if (!pictures.has(url)) pictures.set(url, ask('art', { url }).catch(() => '').then((d) => { if (!d) pictures.delete(url); return d; }));
    let here = true;
    pictures.get(url).then((d) => { if (here) setData(d); });
    return () => { here = false; };
  }, [url]);
  return data;
}
function Art({ url, className = '' }) {
  const data = usePicture(url);
  return <span className={`m-art ${className}`} style={data ? { backgroundImage: `url(${data})` } : undefined} aria-hidden="true" />;
}

const ICONS = {
  shuffle: 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5',
  previous: 'M6 5h2v14H6zM20 5v14L9 12z',
  next: 'M16 5h2v14h-2zM4 5v14l11-7z',
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h4v14H7zM13 5h4v14h-4z',
  repeat: 'm17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3',
  volume: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7',
  muted: 'M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6',
  close: 'M18 6 6 18M6 6l12 12',
  lyrics: 'M4 6h16M4 12h10M4 18h13',
  noLyrics: 'M4 6h12M4 12h7M4 18h6M3 21 21 3',
  like: 'M7 11v10H3V11zM7 11l5-9a3 3 0 0 1 2 3l-1 5h7a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 2H7',
  dislike: 'M7 13V3H3v10zM7 13l5 9a3 3 0 0 0 2-3l-1-5h7a2 2 0 0 0 2-2l-2-7a2 2 0 0 0-2-2H7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  grip: 'M5 8h14M5 12h14M5 16h14',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
};
const SOLID = new Set(['previous', 'next', 'play', 'pause']);
const Icon = ({ name }) => <svg viewBox="0 0 24 24" aria-hidden="true" className={SOLID.has(name) ? 'fill' : undefined}><path d={ICONS[name]} /></svg>;
function Control({ name, label, on, run, className = '', ...rest }) {
  return <button type="button" className={`m-icon${on ? ' on' : ''} ${className}`} title={label} aria-label={label} aria-pressed={on} onClick={run} {...rest}><Icon name={name} /></button>;
}
function Volume({ now }) {
  return (
    <>
      <Control name={now.muted ? 'muted' : 'volume'} className="quiet" label={now.muted ? 'Unmute' : 'Mute'} run={() => act('mute')} />
      <Slider className="vol" label="Volume" value={now.muted ? 0 : now.volume} max={1} step={0.02} set={(v) => act('volume', v)} />
    </>
  );
}
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// A slider that shows your value while you move it, and for a moment after, rather than the page's.
function Slider({ value, max, step = 1, label, set, className = '', disabled }) {
  const [held, setHeld] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = Math.min(held ?? value, max);
  return (
    <input type="range" className={`m-range ${className}`} aria-label={label} min={0} max={max} step={step} value={shown} disabled={disabled}
      style={{ '--fill': `${(shown / max) * 100}%` }}
      onChange={(e) => {
        const v = Number(e.target.value);
        setHeld(v); set(v);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setHeld(null), 900);
      }} />
  );
}

// One line that glides to its end and back when it is too long to fit.
function Scrolling({ text, className }) {
  const box = useRef(null);
  const [over, setOver] = useState(0);
  useLayoutEffect(() => {
    const measure = () => setOver(Math.max(0, box.current.firstElementChild.scrollWidth - box.current.clientWidth));
    measure();
    const size = new ResizeObserver(measure);
    size.observe(box.current);
    return () => size.disconnect();
  }, [text]);
  return (
    <span ref={box} className={`m-scroll ${className}`}>
      <span key={text} className={over ? 'gliding' : undefined} style={over ? { '--over': `-${over}px`, animationDuration: `${Math.max(3.5, over / 22 + 2)}s` } : undefined}>{text}</span>
    </span>
  );
}

// The record turns while the song plays. Take hold of it and turn it to move through the song: a full turn is 15 seconds.
function Record({ now, small }) {
  const disc = useRef(null);
  const state = useRef({ angle: 0, playing: false, drag: null });
  state.current.playing = Boolean(now?.playing);
  const [seekTo, setSeekTo] = useState(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let frame, last = performance.now(), speed = 0;
    const turn = (t) => {
      const s = state.current, dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      speed += ((s.playing && !s.drag ? 45 : 0) - speed) * Math.min(1, dt * 4);
      s.angle += speed * dt;
      if (disc.current) disc.current.style.transform = `rotate(${s.angle}deg)`;
      frame = requestAnimationFrame(turn);
    };
    frame = requestAnimationFrame(turn);
    return () => cancelAnimationFrame(frame);
  }, []);
  const art = usePicture(now?.artUrl);
  const picture = now?.art || art;
  const label = <i style={picture ? { backgroundImage: `url(${picture})` } : undefined} />;
  if (small) return <span className="m-record small" ref={disc}>{label}</span>;
  const angleOf = (e) => { const r = disc.current.getBoundingClientRect(); return Math.atan2(e.clientY - r.y - r.height / 2, e.clientX - r.x - r.width / 2) * 180 / Math.PI; };
  const can = now && !now.ad && now.duration > 0;
  const down = (e) => {
    if (!can || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    state.current.drag = { from: now.time, at: angleOf(e), turned: 0 };
    setSeekTo(now.time);
  };
  const move = (e) => {
    const d = state.current.drag;
    if (!d) return;
    const a = angleOf(e), delta = ((a - d.at + 540) % 360) - 180;
    d.at = a; d.turned += delta;
    state.current.angle += delta;
    disc.current.style.transform = `rotate(${state.current.angle}deg)`;
    d.to = Math.min(now.duration - 1, Math.max(0, d.from + d.turned / 360 * 15));
    setSeekTo(d.to);
  };
  const up = () => {
    const d = state.current.drag;
    state.current.drag = null;
    setSeekTo(null);
    if (d?.to != null) act('seek', d.to);
  };
  return (
    <div className="m-record-wrap">
      <div className="m-record" ref={disc} title={can ? 'Turn to move through the song' : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>{label}</div>
      {seekTo != null && <span className="m-seek-to">{clock(seekTo)}</span>}
    </div>
  );
}

function useLyricsOn() {
  const [on, setOn] = useState(() => localStorage.getItem('music-lyrics') !== 'off');
  return [on, () => { localStorage.setItem('music-lyrics', on ? 'off' : 'on'); setOn(!on); }];
}

// The player in the top bar: the record, the title and the line being sung. Hovering it drops the controls down.
export function Pill({ now, open }) {
  const [lyricsOn, toggle] = useLyricsOn();
  const lyrics = useLyrics(now, lyricsOn);
  const time = usePosition(now);
  const [down, setDown] = useState(false);
  const timer = useRef(null);
  const shown = down && Boolean(now);
  useEffect(() => () => clearTimeout(timer.current), []);
  // The browser's page is drawn over this window, so it puts a picture of itself in its place while the panel is down.
  useEffect(() => {
    if (!shown) return undefined;
    window.dispatchEvent(new CustomEvent('music-panel', { detail: true }));
    return () => window.dispatchEvent(new CustomEvent('music-panel', { detail: false }));
  }, [shown]);
  if (!now) return null;
  const come = () => { clearTimeout(timer.current); setDown(true); };
  // A moment's grace to cross over to the panel, and it stays for as long as a slider or the record is held.
  const go = (e) => {
    clearTimeout(timer.current);
    if (e.buttons) { window.addEventListener('pointerup', () => { if (!box.matches(':hover')) setDown(false); }, { once: true }); return; }
    timer.current = setTimeout(() => setDown(false), 220);
  };
  let box = null;
  const line = lyricsOn ? lyrics.lines[lineAt(lyrics.lines, time)]?.text : '';
  return (
    <div className={`m-pill${shown ? ' down' : ''}`} ref={(el) => { box = el; }} onPointerEnter={come} onPointerLeave={go}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) come(); }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDown(false); }}>
      <button type="button" className="m-pill-song" title="Open the music page" onClick={open}>
        <Record now={now} small />
        <span className="m-pill-words">
          <b>{now.title}</b>
          {line ? <Scrolling className="lyric" text={line} /> : <span className="m-scroll"><span>{now.ad ? `Ad · ${now.artist}` : now.artist}</span></span>}
        </span>
      </button>
      {shown && (
        <div className="m-drop">
          <div className="m-drop-card">
            <div className="m-drop-top">
              <Record now={now} />
              <div className="m-drop-song">
                <b>{now.title}</b>
                <small>{now.ad ? `Ad · ${now.artist}` : now.artist}</small>
                <Slider label="Position in the song" value={time} max={now.duration || 1} disabled={now.ad || !now.duration} set={(v) => act('seek', v)} />
                <div className="m-drop-times"><span>{clock(time)}</span><span>{clock(now.duration)}</span></div>
              </div>
            </div>
            <div className="m-drop-row">
              <div><Control name={lyricsOn ? 'lyrics' : 'noLyrics'} className={lyricsOn ? 'lit' : 'off'} label={lyricsOn ? 'Turn lyrics off' : 'Turn lyrics on'} run={toggle} /></div>
              <div className="mid">
                <Control name="previous" label="Previous" run={() => act('previous')} />
                <Control name={now.playing ? 'pause' : 'play'} className="m-play" label={now.playing ? 'Pause' : 'Play'} run={() => act('toggle')} />
                <Control name="next" label="Next" run={() => act('next')} />
              </div>
              <div className="end">
                <Volume now={now} />
                <Control name="close" className="quiet" label="Stop the music" run={() => act('stop')} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const playItem = (item) => ask('play', item.play ?? { videoId: item.videoId });

function Row({ item, on, run, menu, end }) {
  return (
    <div className={`m-row${on ? ' on' : ''}`}>
      <button type="button" className="m-row-main" onClick={run}>
        <Art url={item.art} className={item.kind === 'artist' ? 'round' : ''} />
        <span className="m-row-words"><span>{item.title}</span><small>{item.subtitle}</small></span>
        <span className="m-row-time">{item.duration}</span>
      </button>
      {menu && item.kind === 'song' && <Control name="more" label={`More for ${item.title}`} run={(e) => menu(item, e.currentTarget)} />}
      {end}
    </div>
  );
}

function Card({ item, run }) {
  return (
    <button type="button" className={`m-card${item.kind === 'artist' ? ' artist' : ''}`} onClick={run}>
      <Art url={item.art?.replace(/=w\d+-h\d+/, '=w344-h344')} />
      <span>{item.title}</span><small>{item.subtitle}</small>
    </button>
  );
}

function Sections({ sections, open, now, menu, rows }) {
  return sections.map((section, i) => {
    const categories = section.items.filter((x) => x.kind === 'category');
    const items = section.items.filter((x) => x.kind !== 'category');
    const songs = items.filter((x) => x.kind === 'song');
    const asRows = rows || (songs.length === items.length && !/video|performance/i.test(section.title));
    return (
      <section key={`${i}:${section.title}`}>
        {section.title && <h2>{section.title}</h2>}
        {categories.length > 0 && <div className="m-tiles">{categories.map((c, j) => <button type="button" key={j} onClick={() => open(c)}>{c.title}</button>)}</div>}
        {items.length > 0 && (asRows
          ? <div className="m-rows">{items.map((item, j) => <Row key={j} item={item} on={item.videoId && item.videoId === now?.videoId} run={() => open(item)} menu={menu} />)}</div>
          : <div className="m-cards">{items.map((item, j) => <Card key={j} item={item} run={() => open(item)} />)}</div>)}
      </section>
    );
  });
}

// Loads something from YouTube Music, and again when the key changes or you press Try again.
function useLoad(key, load) {
  const [state, setState] = useState({ key: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let here = true;
    setState({ key, loading: true });
    load().then((value) => { if (here) setState({ key, value }); }, (e) => { if (here) setState({ key, error: e.message }); });
    return () => { here = false; };
  }, [key, again]);
  return { ...(state.key === key ? state : { loading: true }), retry: () => setAgain((n) => n + 1) };
}
function Waiting({ state }) {
  if (state.error) return <div className="m-empty"><p>{state.error}</p><button type="button" className="m-btn" onClick={state.retry}>Try again</button></div>;
  return <p className="m-empty">Loading…</p>;
}

function Browse({ view, open, now, menu, go }) {
  const searching = view.name === 'search';
  const key = JSON.stringify(view);
  const state = useLoad(key, () => (searching ? ask('search', { query: view.query, params: view.params }) : ask('browse', { browseId: view.browseId, params: view.params })));
  // The filters come with the unfiltered answer, and stay while one is picked.
  const chips = useRef({ for: '', list: [] });
  const owner = searching ? view.query : view.browseId;
  if (state.value && (chips.current.for !== owner || (!view.params && state.value.chips.length))) chips.current = { for: owner, list: state.value.chips };
  const page = state.value;
  const header = page?.header;
  const filters = (searching || view.browseId === 'FEmusic_home') && chips.current.for === owner ? chips.current.list : [];
  return (
    <>
      {searching && <h1>Results for “{view.query}”</h1>}
      {view.browseId === 'FEmusic_home' && <h1>Home</h1>}
      {view.browseId === 'FEmusic_explore' && <h1>Explore</h1>}
      {view.title && !header && <h1>{view.title}</h1>}
      {filters.length > 0 && (
        <div className="m-chips">
          {[{ title: 'All' }, ...filters].map((c) => (
            <button type="button" key={c.title} className={(view.params ?? '') === (c.params ?? '') ? 'on' : ''} onClick={() => go({ ...view, params: c.params }, true)}>{c.title}</button>
          ))}
        </div>
      )}
      {!page && <Waiting state={state} />}
      {header && (
        <div className="m-head">
          <Art url={header.art} className={/^UC/.test(view.browseId ?? '') ? 'round' : ''} />
          <div>
            <small>{header.subtitle}</small>
            <h1>{header.title}</h1>
            {header.play?.playlistId && (
              <div className="m-head-buttons">
                <button type="button" className="m-btn primary" onClick={() => ask('play', header.play)}>Play</button>
                <button type="button" className="m-btn" onClick={() => ask('play', { playlistId: header.play.playlistId, params: 'wAEB8gECKAE%3D' })}>Shuffle</button>
              </div>
            )}
          </div>
        </div>
      )}
      {page && <Sections sections={page.sections} open={open} now={now} menu={menu} rows={searching} />}
      {page && !page.sections.length && <p className="m-empty">Nothing here.</p>}
    </>
  );
}

const LIBRARY = [['Playlists', 'FEmusic_liked_playlists'], ['Songs', 'FEmusic_liked_videos'], ['Albums', 'FEmusic_liked_albums'], ['Artists', 'FEmusic_library_corpus_track_artists']];
function Library({ view, open, now, menu, go, signedIn, theirs }) {
  const browseId = view.browseId ?? LIBRARY[0][1];
  const state = useLoad(`${browseId}:${signedIn}`, () => (signedIn ? ask('browse', { browseId }) : Promise.resolve(null)));
  return (
    <>
      <h1>Library</h1>
      {signedIn === false ? <SignIn theirs={theirs} /> : (
        <>
          <div className="m-chips">{LIBRARY.map(([title, id]) => <button type="button" key={id} className={id === browseId ? 'on' : ''} onClick={() => go({ name: 'library', browseId: id }, true)}>{title}</button>)}</div>
          {state.value ? <Sections sections={state.value.sections} open={open} now={now} menu={menu} /> : <Waiting state={state} />}
          {state.value && !state.value.sections.length && <p className="m-empty">Nothing here yet.</p>}
        </>
      )}
    </>
  );
}

function SignIn({ theirs }) {
  return (
    <div className="m-empty">
      <p>Sign in to YouTube Music to see your library and playlists. Signing in happens on Google’s own page.</p>
      <button type="button" className="m-btn primary" onClick={theirs}>Sign in</button>
    </div>
  );
}

function LyricsTab({ now }) {
  const lyrics = useLyrics(now, true);
  const time = usePosition(now);
  const at = lineAt(lyrics.lines, time);
  const box = useRef(null);
  useEffect(() => {
    const line = box.current?.querySelector('.sung');
    line?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [at, lyrics.id]);
  if (lyrics.loading) return <p className="m-empty">Looking for lyrics…</p>;
  if (lyrics.lines.length) {
    return <div className="m-lyrics" ref={box}>{lyrics.lines.map((l, i) => <p key={i} className={i === at ? 'sung' : ''} onClick={() => act('seek', l.at)}>{l.text || '♪'}</p>)}</div>;
  }
  if (lyrics.plain) return <div className="m-lyrics plain">{lyrics.plain}</div>;
  return <p className="m-empty">No lyrics for this song.</p>;
}

function UpNext({ now, menu }) {
  const [queue, setQueue] = useState(null);
  const [drag, setDrag] = useState(null);
  const read = () => ask('queue').then(setQueue, () => {});
  useEffect(() => {
    read();
    const timer = setInterval(read, 1500);
    return () => clearInterval(timer);
  }, []);
  if (!queue) return <p className="m-empty">Loading…</p>;
  const rows = queue.items.map((item, index) => ({ item, index })).filter((x) => x.item && x.index >= queue.at);
  if (!rows.length) return <p className="m-empty">Nothing queued.</p>;
  const drop = async (to) => {
    const from = drag;
    setDrag(null);
    if (from == null || from === to) return;
    await ask('move', { from, to }).catch(() => {});
    read();
  };
  return (
    <div className="m-queue">
      {rows.map(({ item, index }, n) => (
        <div key={`${index}:${item.videoId}`}>
          {n < 2 && <h3>{index === queue.at ? 'Now playing' : 'Next'}</h3>}
          <div draggable={index > queue.at} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDrag(index); }} onDragEnd={() => setDrag(null)}
            onDragOver={(e) => { if (drag != null && index > queue.at) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); drop(index); }}>
            <Row item={item} on={index === queue.at} run={() => { if (index !== queue.at) ask('jump', { index }).then(read, () => {}); }} menu={menu}
              end={index > queue.at && <span className="m-grip" title="Drag to reorder"><Icon name="grip" /></span>} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Related({ now, open, menu }) {
  const state = useLoad(now.videoId, () => ask('related', { videoId: now.videoId }));
  if (!state.value) return <Waiting state={state} />;
  if (!state.value.sections.length) return <p className="m-empty">Nothing related to this song.</p>;
  return <Sections sections={state.value.sections} open={open} now={now} menu={menu} />;
}

function NowPlaying({ now, open, menu, search }) {
  const [tab, setTab] = useState('Lyrics');
  return (
    <div className="m-playing">
      <div className="m-playing-left">
        <Record now={now} />
        <h1>{now.title}</h1>
        <small>{[now.ad ? 'Ad' : '', now.artist, now.album].filter(Boolean).join(' · ')}</small>
      </div>
      <div className="m-playing-right">
        <div className="m-tabs" role="tablist">
          {['Lyrics', 'Up next', 'Related'].map((t) => <button type="button" role="tab" key={t} aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
          {search}
        </div>
        <div className="m-tab">
          {tab === 'Lyrics' && <LyricsTab now={now} />}
          {tab === 'Up next' && <UpNext now={now} menu={menu} />}
          {tab === 'Related' && now.videoId && <Related now={now} open={open} menu={menu} />}
        </div>
      </div>
    </div>
  );
}

function SongMenu({ at, close, open, playlists, say }) {
  const [adding, setAdding] = useState(false);
  const box = useRef(null);
  const { item } = at;
  useEffect(() => {
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current.contains(e.target)) close(); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', away);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away); };
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    el.style.left = `${Math.max(8, Math.min(at.x - el.offsetWidth, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [adding]);
  const run = (work, done) => async () => {
    close();
    try { await work(); if (done) say(done); } catch (e) { say(e.message); }
  };
  const add = (p) => run(() => (p.browseId === 'VLLM' ? ask('rate', { videoId: item.videoId, rating: 'LIKE' }) : ask('add', { videoId: item.videoId, playlistId: p.browseId })), `Added to ${p.title}`);
  return (
    <div className="m-menu" ref={box} role="menu">
      {adding ? (
        <>
          <button type="button" className="back" onClick={() => setAdding(false)}>‹ Add to</button>
          {playlists.map((p) => <button type="button" key={p.browseId} onClick={add(p)}>{p.title}</button>)}
          {!playlists.length && <p>No playlists found. Sign in to add songs.</p>}
        </>
      ) : (
        <>
          <button type="button" onClick={run(() => ask('enqueue', { videoId: item.videoId, next: true }), 'Playing next')}>Play next</button>
          <button type="button" onClick={run(() => ask('enqueue', { videoId: item.videoId }), 'Added to the queue')}>Add to queue</button>
          <button type="button" onClick={() => setAdding(true)}>Add to playlist<span aria-hidden="true">›</span></button>
          {(item.artistId || item.albumId) && <hr />}
          {item.artistId && <button type="button" onClick={() => { close(); open({ kind: 'artist', browseId: item.artistId }); }}>Go to artist</button>}
          {item.albumId && <button type="button" onClick={() => { close(); open({ kind: 'album', browseId: item.albumId }); }}>Go to album</button>}
          <hr />
          <button type="button" onClick={run(() => ask('copy', { videoId: item.videoId }), 'Link copied')}>Copy link</button>
        </>
      )}
    </div>
  );
}

function Bar({ now, showPlaying, menu, say }) {
  const time = usePosition(now);
  // Shown at once, as the page takes a while to notice a rating made this way.
  const [rated, setRated] = useState({ id: '', value: '' });
  const rating = rated.id === now.videoId ? rated.value : now.rating;
  const rate = (value) => {
    const next = rating === value ? '' : value;
    setRated({ id: now.videoId, value: next });
    ask('rate', { videoId: now.videoId, rating: next }).catch((e) => { setRated({ id: '', value: '' }); say(e.message); });
  };
  return (
    <div className="m-bar">
      <Slider className="edge" label="Position in the song" value={time} max={now.duration || 1} disabled={now.ad || !now.duration} set={(v) => act('seek', v)} />
      <div className="m-bar-left">
        <Control name="previous" label="Previous" run={() => act('previous')} />
        <Control name={now.playing ? 'pause' : 'play'} className="m-play big" label={now.playing ? 'Pause' : 'Play'} run={() => act('toggle')} />
        <Control name="next" label="Next" run={() => act('next')} />
        <small>{clock(time)} / {clock(now.duration)}</small>
      </div>
      <div className="m-bar-mid">
        <button type="button" className="m-bar-song" title="Show what’s playing" onClick={showPlaying}>
          <span className="m-art" style={now.art ? { backgroundImage: `url(${now.art})` } : undefined} aria-hidden="true" />
          <span className="m-row-words"><span>{now.title}</span><small>{[now.ad ? 'Ad' : '', now.artist, now.album].filter(Boolean).join(' · ')}</small></span>
        </button>
        {!now.ad && now.videoId && (
          <>
            <Control name="like" label="Like" on={rating === 'LIKE'} run={() => rate('LIKE')} />
            <Control name="dislike" label="Dislike" on={rating === 'DISLIKE'} run={() => rate('DISLIKE')} />
            <Control name="more" label="More for this song" run={(e) => menu({ kind: 'song', videoId: now.videoId, title: now.title }, e.currentTarget)} />
          </>
        )}
      </div>
      <div className="m-bar-right">
        <Volume now={now} />
        <span className="m-repeat">
          <Control name="repeat" label={now.repeat === 'one' ? 'Repeating this song' : now.repeat === 'all' ? 'Repeating all' : 'Repeat'} on={Boolean(now.repeat)} run={() => act('repeat')} />
          {now.repeat === 'one' && <i aria-hidden="true">1</i>}
        </span>
        <Control name="shuffle" label="Shuffle" run={() => act('shuffle')} />
      </div>
    </div>
  );
}

// YouTube Music's own page, for signing in and for what ours leaves out.
function Theirs({ back }) {
  const box = useRef(null);
  useEffect(() => {
    const rect = () => { const r = box.current.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    let drawn = null;
    // The page is drawn over this window, so it steps aside while a question or a menu is open.
    const update = () => {
      const show = !document.querySelector('.overlay, .menubar .dropdown, .rail-menu');
      if (show !== drawn) { drawn = show; if (show) api.showMusic(rect()); else api.hideMusic(); }
    };
    update();
    const covers = new MutationObserver(update);
    covers.observe(document.body, { childList: true, subtree: true });
    const move = () => { if (drawn) api.boundsMusic(rect()); };
    const size = new ResizeObserver(move);
    size.observe(box.current);
    window.addEventListener('resize', move);
    return () => { covers.disconnect(); size.disconnect(); window.removeEventListener('resize', move); api.hideMusic(); };
  }, []);
  return (
    <div className="music theirs">
      <div className="m-theirs-top">
        <button type="button" className="m-btn" onClick={back}>← Back</button>
        <span>YouTube Music</span>
      </div>
      <div className="m-theirs-box" ref={box} />
    </div>
  );
}

export function MusicPage({ now }) {
  // Opens on what is playing, or on Home.
  const [stack, setStack] = useState(() => [{ name: now ? 'playing' : 'browse', ...(!now && { browseId: 'FEmusic_home' }) }]);
  const [theirs, setTheirs] = useState(false);
  const [typed, setTyped] = useState('');
  const [menu, setMenu] = useState(null);
  const [note, setNote] = useState('');
  const main = useRef(null);
  const view = stack[stack.length - 1];
  const go = (next, replace) => setStack((all) => [...(replace ? all.slice(0, -1) : all.slice(-30)), next]);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [view]);
  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(''), 3500);
    return () => clearTimeout(timer);
  }, [note]);

  // Whether you are signed in, and your playlists for the sidebar. Looked at again after their page was open.
  const account = useLoad(`account:${theirs}`, async () => {
    if (theirs) return null;
    if (!(await ask('account'))) return { signedIn: false, playlists: [] };
    const page = await ask('browse', { browseId: 'FEmusic_liked_playlists' });
    return { signedIn: true, playlists: page.sections.flatMap((s) => s.items).filter((x) => x.kind === 'playlist') };
  });
  const signedIn = account.value?.signedIn;
  const playlists = account.value?.playlists ?? [];

  const open = (item) => {
    if (item.kind === 'song') return void playItem(item).then(() => {}, (e) => setNote(e.message));
    go({ name: 'browse', browseId: item.browseId, params: item.params, ...(item.kind === 'category' && { title: item.title }) });
  };
  const openMenu = (item, button) => { const r = button.getBoundingClientRect(); setMenu({ item, x: r.right, y: r.bottom + 4 }); };

  if (theirs) return <Theirs back={() => setTheirs(false)} />;
  const search = (
    <form className="m-search" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) go({ name: 'search', query: typed.trim() }); }}>
      <Icon name="search" />
      <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search songs, artists…" aria-label="Search YouTube Music" maxLength={300} />
    </form>
  );
  const is = (test) => (test ? 'on' : '');
  const at = (browseId) => view.name === 'browse' && view.browseId === browseId;
  const playing = view.name === 'playing' && now;
  return (
    <div className="music">
      <div className="m-body">
        <nav className="m-nav">
          <button type="button" className={is(at('FEmusic_home') || (view.name === 'playing' && !now))} onClick={() => go({ name: 'browse', browseId: 'FEmusic_home' })}>Home</button>
          <button type="button" className={is(at('FEmusic_explore'))} onClick={() => go({ name: 'browse', browseId: 'FEmusic_explore' })}>Explore</button>
          <button type="button" className={is(view.name === 'library')} onClick={() => go({ name: 'library' })}>Library</button>
          {playlists.length > 0 && <h3>Your playlists</h3>}
          <div className="m-playlists">
            {playlists.map((p) => <button type="button" key={p.browseId} className={is(at(p.browseId))} onClick={() => open(p)}>{p.title}</button>)}
          </div>
          <button type="button" className="m-out" onClick={() => setTheirs(true)}>Open in YouTube Music ↗</button>
        </nav>
        <main className={playing ? 'm-main full' : 'm-main'} ref={main}>
          {stack.length > 1 && !playing && <button type="button" className="m-back" onClick={() => setStack((all) => all.slice(0, -1))}>← Back</button>}
          {!playing && search}
          {playing ? <NowPlaying now={now} open={open} menu={openMenu} search={search} />
            : view.name === 'library' ? <Library view={view} open={open} now={now} menu={openMenu} go={go} signedIn={signedIn} theirs={() => setTheirs(true)} />
            : <Browse view={view.name === 'playing' ? { name: 'browse', browseId: 'FEmusic_home' } : view} open={open} now={now} menu={openMenu} go={go} />}
        </main>
      </div>
      {now && <Bar now={now} showPlaying={() => go({ name: 'playing' })} menu={openMenu} say={setNote} />}
      {menu && <SongMenu at={menu} close={() => setMenu(null)} open={open} playlists={playlists} say={setNote} />}
      {note && <div className="m-note" role="status">{note}</div>}
    </div>
  );
}
