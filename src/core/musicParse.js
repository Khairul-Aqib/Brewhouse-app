// Turns what YouTube Music's own page gets from Google into songs, albums, playlists and artists for our page.
// The responses are deeply nested and change shape between screens, so this looks for the few renderers that
// hold an item, wherever they are, and ignores the rest.
const text = (t) => (t?.runs ? t.runs.map((r) => r.text).join('') : t?.simpleText ?? '');

function find(node, key, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return null;
  if (Object.hasOwn(node, key)) return node[key];
  for (const value of Object.values(node)) {
    const hit = find(value, key, depth + 1);
    if (hit != null) return hit;
  }
  return null;
}

const picture = (node) => find(node, 'thumbnails')?.at?.(-1)?.url ?? '';

function playOf(endpoint) {
  const w = endpoint?.watchEndpoint ?? endpoint?.watchPlaylistEndpoint;
  if (!w || (!w.videoId && !w.playlistId)) return null;
  return { ...(w.videoId && { videoId: w.videoId }), ...(w.playlistId && { playlistId: w.playlistId }), ...(w.params && { params: w.params }) };
}

const pageType = (b) => b?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType ?? '';
function kindOf(b) {
  const type = pageType(b), id = b?.browseId ?? '';
  if (/ARTIST|USER_CHANNEL/.test(type) || /^UC/.test(id)) return 'artist';
  if (/ALBUM|AUDIOBOOK/.test(type) || /^MPRE/.test(id)) return 'album';
  if (/PLAYLIST/.test(type) || /^VL/.test(id)) return 'playlist';
  return 'page';
}

function links(runs) {
  const out = {};
  for (const run of runs ?? []) {
    const b = run.navigationEndpoint?.browseEndpoint;
    if (!b?.browseId) continue;
    const kind = kindOf(b);
    if (kind === 'artist' && !out.artistId) out.artistId = b.browseId;
    if (kind === 'album' && !out.albumId) out.albumId = b.browseId;
  }
  return out;
}

function listItem(r) {
  const columns = (r.flexColumns ?? []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text).filter(Boolean);
  const title = text(columns[0]);
  if (!title) return null;
  const rest = columns.slice(1);
  let subtitle = rest.map(text).filter(Boolean).join(' · ').replaceAll(' • ', ' · ');
  let duration = text(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
  const timed = subtitle.match(/(?:^| · )(\d{1,2}(?::\d\d){1,2})(?= · |$)/);
  if (!duration && timed) { duration = timed[1]; subtitle = subtitle.replace(timed[0], '').replace(/^ · /, ''); }
  const b = r.navigationEndpoint?.browseEndpoint;
  const videoId = r.playlistItemData?.videoId ?? find(r.overlay, 'watchEndpoint')?.videoId ?? columns[0].runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
  const play = playOf(columns[0].runs?.[0]?.navigationEndpoint) ?? (videoId ? { videoId } : playOf(find(r.overlay, 'playNavigationEndpoint')));
  const item = { title, subtitle, duration, art: picture(r.thumbnail), ...links(rest.flatMap((t) => t.runs ?? [])) };
  if (b?.browseId) return { ...item, kind: kindOf(b), browseId: b.browseId, ...(b.params && { params: b.params }) };
  if (videoId) return { ...item, kind: 'song', videoId, play };
  return null;
}

function card(r) {
  const title = text(r.title);
  if (!title) return null;
  const item = { title, subtitle: text(r.subtitle).replaceAll(' • ', ' · '), duration: '', art: picture(r.thumbnailRenderer), ...links(r.subtitle?.runs) };
  const b = r.navigationEndpoint?.browseEndpoint;
  if (b?.browseId) return { ...item, kind: kindOf(b), browseId: b.browseId, ...(b.params && { params: b.params }) };
  const play = playOf(r.navigationEndpoint);
  return play?.videoId ? { ...item, kind: 'song', videoId: play.videoId, play } : null;
}

function button(r) {
  const b = r.clickCommand?.browseEndpoint;
  const title = text(r.buttonText);
  return title && b?.browseId ? { kind: 'category', title, browseId: b.browseId, ...(b.params && { params: b.params }) } : null;
}

export function queueItem(r) {
  const v = r?.playlistPanelVideoRenderer ?? r?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
  if (!v?.videoId) return null;
  return { kind: 'song', videoId: v.videoId, title: text(v.title), subtitle: text(v.shortBylineText) || text(v.longBylineText), duration: text(v.lengthText), art: picture(v.thumbnail), ...links(v.longBylineText?.runs) };
}

const SHELVES = ['musicCarouselShelfRenderer', 'musicShelfRenderer', 'gridRenderer', 'musicPlaylistShelfRenderer', 'musicCardShelfRenderer', 'musicDescriptionShelfRenderer'];
const HEADERS = ['musicResponsiveHeaderRenderer', 'musicImmersiveHeaderRenderer', 'musicVisualHeaderRenderer', 'musicDetailHeaderRenderer', 'musicHeaderRenderer'];

function itemsIn(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return out;
  let item;
  if (node.musicResponsiveListItemRenderer) item = listItem(node.musicResponsiveListItemRenderer);
  else if (node.musicTwoRowItemRenderer) item = card(node.musicTwoRowItemRenderer);
  else if (node.musicNavigationButtonRenderer) item = button(node.musicNavigationButtonRenderer);
  else { for (const value of Object.values(node)) itemsIn(value, out, depth + 1); return out; }
  if (item) out.push(item);
  return out;
}

export function parsePage(response) {
  const page = { header: null, sections: [], chips: [], more: '' };
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 30) return;
    for (const [key, value] of Object.entries(node)) {
      if (SHELVES.includes(key)) {
        const head = value.header ? find(value.header, 'title') : value.title;
        const items = itemsIn(value.contents ?? value.items, []);
        if (key === 'musicCardShelfRenderer') {
          const top = card({ ...value, navigationEndpoint: value.title?.runs?.[0]?.navigationEndpoint, thumbnailRenderer: value.thumbnail });
          if (top) items.unshift(top);
        }
        if (items.length) page.sections.push({ title: text(head), items });
        const token = find(value.continuations, 'continuation') ?? find((value.contents ?? []).at?.(-1)?.continuationItemRenderer, 'token');
        if (token && key !== 'musicCarouselShelfRenderer') page.more = token;
      } else if (HEADERS.includes(key) && !page.header && text(value.title)) {
        page.header = { title: text(value.title), subtitle: [text(value.subtitle), text(value.secondSubtitle)].filter(Boolean).join(' · ').replaceAll(' • ', ' · '), art: picture(value.thumbnail ?? value.foregroundThumbnail),
          play: playOf(find(value, 'watchPlaylistEndpoint') ? { watchPlaylistEndpoint: find(value, 'watchPlaylistEndpoint') } : { watchEndpoint: find(value, 'watchEndpoint') }) };
      } else if (key === 'chipCloudChipRenderer') {
        const e = value.navigationEndpoint, to = e?.searchEndpoint ?? e?.browseEndpoint;
        if (text(value.text) && to?.params) page.chips.push({ title: text(value.text), params: to.params, ...(to.browseId && { browseId: to.browseId }) });
      } else if (key === 'appendContinuationItemsAction' || key === 'musicPlaylistShelfContinuation' || key === 'musicShelfContinuation' || key === 'gridContinuation') {
        const items = itemsIn(value.continuationItems ?? value.contents ?? value.items, []);
        if (items.length) page.sections.push({ title: '', items });
        const token = find(value.continuations, 'continuation') ?? find((value.continuationItems ?? value.contents ?? []).at?.(-1)?.continuationItemRenderer, 'token');
        if (token) page.more = token;
      } else walk(value, depth + 1);
    }
  };
  walk(response, 0);
  // An album's songs come without pictures, as YouTube Music numbers them instead. They get the album's cover.
  if (page.header?.art) for (const section of page.sections) for (const item of section.items) if (item.kind === 'song' && !item.art) item.art = page.header.art;
  return page;
}

export function parseTabs(response) {
  const out = { lyrics: '', related: '' };
  for (const tab of find(response, 'tabs') ?? []) {
    const b = tab.tabRenderer?.endpoint?.browseEndpoint;
    if (pageType(b) === 'MUSIC_PAGE_TYPE_TRACK_LYRICS') out.lyrics = b.browseId;
    if (pageType(b) === 'MUSIC_PAGE_TYPE_TRACK_RELATED') out.related = b.browseId;
  }
  return out;
}

export const parsePlainLyrics = (response) => text(find(response, 'musicDescriptionShelfRenderer')?.description);
