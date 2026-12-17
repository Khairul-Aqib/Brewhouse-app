// @ts-check
// What Brewhouse reads from the YouTube Music page and does to it. There is no official API, so everything that
// depends on how Google built the page is in this file: when the player stops working, look here first.
export const HOME = 'https://music.youtube.com/';

/** @param {string} address */
export function isMusicPage(address) {
  try { return new URL(address).origin === 'https://music.youtube.com'; } catch { return false; }
}

/** @param {unknown} address */
export function isArt(address) {
  try {
    const url = new URL(String(address));
    return url.protocol === 'https:' && /(^|\.)(googleusercontent\.com|ggpht\.com|ytimg\.com)$/.test(url.hostname);
  } catch { return false; }
}

// Time, length and seeking are asked of YouTube's player, not the <video>: it can join the next song onto the same
// stream, and then the video's clock counts every song so far. An ad is the other way round, so it keeps the video's.
const SONG_PLAYER = `((p) => p && p.seekTo && p.getCurrentTime && p.getDuration && p.getDuration() > 0 && !document.querySelector('.ad-showing') ? p : null)(document.querySelector('#movie_player'))`;
/** @param {number} seconds */
const seekTo = (seconds) => `(() => { const p = ${SONG_PLAYER}, v = document.querySelector('video'); if (p) p.seekTo(${seconds}, true); else if (v) v.currentTime = ${seconds}; })();`;

// Run in the page. The song comes from the media session, which is what Windows' own media controls read.
export const READ = `(() => {
  const video = document.querySelector('video');
  const song = navigator.mediaSession && navigator.mediaSession.metadata;
  if (!video || !song || !song.title) return null;
  const art = song.artwork && song.artwork.length ? song.artwork[song.artwork.length - 1].src : '';
  const player = document.querySelector('#movie_player');
  const data = player && player.getVideoData ? player.getVideoData() : null;
  const clock = ${SONG_PLAYER};
  const queue = document.querySelector('ytmusic-player-queue')?.queue?.store?.store?.getState().queue;
  const rated = document.querySelector('ytmusic-player-bar ytmusic-like-button-renderer');
  return { videoId: data ? data.video_id : '', album: song.album, rating: rated ? rated.getAttribute('like-status') : '', shuffle: !!queue?.shuffleEnabled, repeat: queue ? String(queue.repeatMode) : '', title: song.title, artist: song.artist, art, ad: !!document.querySelector('.ad-showing'), playing: !video.paused, time: clock ? clock.getCurrentTime() : video.currentTime, duration: clock ? clock.getDuration() : video.duration, volume: video.volume, muted: player && player.isMuted ? player.isMuted() : video.muted };
})()`;

/**
 * What was read, with only the expected fields in the expected shapes. It comes from a web page.
 * @param {any} raw
 */
export function cleanMusic(raw) {
  if (!raw || typeof raw.title !== 'string' || !raw.title) return null;
  /** @param {unknown} v */
  const seconds = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return {
    videoId: isId(raw.videoId) ? raw.videoId : '', album: typeof raw.album === 'string' ? raw.album.slice(0, 300) : '',
    rating: raw.rating === 'LIKE' || raw.rating === 'DISLIKE' ? raw.rating : '', shuffle: raw.shuffle === true,
    repeat: /ALL/.test(raw.repeat) ? 'all' : /(^|_)ONE$/.test(raw.repeat) ? 'one' : '',
    title: raw.title.slice(0, 300), artist: typeof raw.artist === 'string' ? raw.artist.slice(0, 300) : '',
    playing: raw.playing === true, muted: raw.muted === true, ad: raw.ad === true, time: seconds(raw.time), duration: seconds(raw.duration),
    volume: typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.round(Math.min(1, Math.max(0, raw.volume)) * 100) / 100 : 1,
  };
}

/** @param {unknown} v @returns {v is string} */
export const isId = (v) => typeof v === 'string' && /^[\w-]{1,128}$/.test(v);
/** @param {unknown} v */
const isParams = (v) => typeof v === 'string' && /^[\w%=.-]{1,6000}$/.test(v);

const APP = `document.querySelector('ytmusic-app')`;
const STORE = `document.querySelector('ytmusic-player-queue').queue.store.store`;
/** @param {string} path @param {object} body */
const request = (path, body) => `${APP}.networkManager.fetch(${JSON.stringify(path)}, ${JSON.stringify(body)}).then((r) => JSON.stringify(r))`;

/**
 * The script for something our music page asks of theirs, or null if the request is not one we make. They are run by
 * the page itself, signed in as it is, so Brewhouse never handles the Google session. Everything that goes into one is
 * checked first and written as JSON.
 * @param {unknown} op
 * @param {any} args
 */
export function pageScript(op, args = {}) {
  const { videoId, playlistId, browseId, params, continuation, query } = args ?? {};
  const extra = isParams(params) ? { params } : {};
  switch (op) {
    case 'account': return `Boolean(window.ytcfg && window.ytcfg.get('LOGGED_IN'))`;
    case 'browse':
      if (isParams(continuation)) return request('/browse', { continuation });
      return isId(browseId) ? request('/browse', { browseId, ...extra }) : null;
    case 'search': return typeof query === 'string' && query.trim() && query.length <= 300 ? request('/search', { query, ...extra }) : null;
    case 'tabs': return isId(videoId) ? request('/next', { videoId }) : null;
    case 'play': {
      if (!isId(videoId) && !isId(playlistId)) return null;
      const endpoint = isId(videoId)
        ? { watchEndpoint: { videoId, playlistId: isId(playlistId) ? playlistId : 'RDAMVM' + videoId, ...extra } }
        : { watchPlaylistEndpoint: { playlistId, ...extra } };
      return `${APP}.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: ${JSON.stringify(endpoint)} } }))`;
    }
    case 'queue': return `(() => { const q = ${STORE}.getState().queue; return JSON.stringify({ at: q.selectedItemIndex, items: q.items }); })()`;
    case 'move': {
      const { from, to } = args;
      if (![from, to].every((n) => Number.isInteger(n) && n >= 0 && n < 5000)) return null;
      return `(() => { ${STORE}.dispatch({ type: 'MOVE_ITEM', payload: { fromIndex: ${from}, toIndex: ${to} } }); return true; })()`;
    }
    case 'jump': {
      const { index } = args;
      if (!Number.isInteger(index) || index < 0 || index >= 5000) return null;
      return index > 0
        ? `(async () => { const s = ${STORE}, pause = (ms) => new Promise((done) => setTimeout(done, ms)); for (let go = 0; go < 3; go++) { s.dispatch({ type: 'SET_INDEX', payload: ${index - 1} }); await pause(300); document.querySelector('ytmusic-player-bar .next-button').click(); for (let i = 0; i < 10; i++) { if (s.getState().queue.selectedItemIndex === ${index}) return true; await pause(200); } } return false; })()`
        : `(() => { ${STORE}.dispatch({ type: 'SET_INDEX', payload: 1 }); ${seekTo(0)} document.querySelector('ytmusic-player-bar .previous-button').click(); return true; })()`;
    }
    case 'enqueue': {
      if (!isId(videoId)) return null;
      const index = args.next ? 'q.selectedItemIndex + 1' : 'q.items.length';
      return `${APP}.networkManager.fetch('/music/get_queue', ${JSON.stringify({ videoIds: [videoId] })}).then((r) => { const s = ${STORE}, q = s.getState().queue; s.dispatch({ type: 'ADD_ITEMS', payload: { nextQueueItemId: q.nextQueueItemId, index: ${index}, items: r.queueDatas.map((d) => d.content), shuffleEnabled: false, shouldAssignIds: true } }); return true; })`;
    }
    case 'rate': {
      const path = { LIKE: 'like', DISLIKE: 'dislike', '': 'removelike' }[/** @type {string} */ (args.rating)];
      return path && isId(videoId) ? request('/like/' + path, { target: { videoId } }) : null;
    }
    case 'add': return isId(videoId) && isId(playlistId)
      ? request('/browse/edit_playlist', { playlistId: playlistId.replace(/^VL/, ''), actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId }] }) : null;
    default: return null;
  }
}

/** @param {string} selectors */
const click = (selectors) => `document.querySelector(${JSON.stringify(selectors)})?.click()`;
const BUTTONS = {
  next: click('ytmusic-player-bar .next-button'),
  previous: click('ytmusic-player-bar .previous-button'),
  shuffle: click('ytmusic-player-bar .shuffle'),
  repeat: click('ytmusic-player-bar .repeat'),
  mute: `(() => { const p = document.querySelector('#movie_player'), v = document.querySelector('video'); if (p && p.isMuted) { if (p.isMuted()) p.unMute(); else p.mute(); } else if (v) v.muted = !v.muted; })()`,
  pause: `document.querySelector('video')?.pause()`,
  toggle: `(() => { const v = document.querySelector('video'); if (v) { if (v.paused) v.play(); else v.pause(); } })()`,
};

/**
 * The script for one of the player bar's controls, or null. Only a number is ever put into one.
 * @param {unknown} action
 * @param {unknown} value
 */
export function actionScript(action, value) {
  if (typeof action === 'string' && Object.hasOwn(BUTTONS, action)) return BUTTONS[/** @type {keyof typeof BUTTONS} */ (action)];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  if (action === 'seek') return seekTo(value);
  if (action === 'volume' && value <= 1) return `(() => { const p = document.querySelector('#movie_player'); if (p && p.setVolume) { p.unMute?.(); p.setVolume(${Math.round(value * 100)}); } const v = document.querySelector('video'); if (v) v.volume = ${value}; })()`;
  return null;
}
