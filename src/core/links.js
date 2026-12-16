// Links Brewhouse opens. An artifact on claude.ai opens with a click; any other web address needs Ctrl+click.
export function isArtifactLink(address) {
  let url;
  try { url = new URL(address); } catch { return false; }
  return url.protocol === 'https:' && url.host === 'claude.ai' && !url.username && !url.password &&
    /^\/(code\/)?artifacts?\/|^\/public\/artifacts\//.test(url.pathname);
}

// An artifact or a design on claude.ai, which opens in the browser part.
export function isClaudePage(address) {
  if (isArtifactLink(address)) return true;
  let url;
  try { url = new URL(address); } catch { return false; }
  return url.protocol === 'https:' && url.host === 'claude.ai' && !url.username && !url.password && /^\/design(\/|$)/.test(url.pathname);
}

// A plain web address: nothing that runs a program or opens a file, and no name or password hidden in it.
export function isWebLink(address) {
  let url;
  try { url = new URL(address); } catch { return false; }
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
}
