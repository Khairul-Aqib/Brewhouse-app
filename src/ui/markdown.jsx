// A small formatter for AI replies: code blocks, `code`, **bold**, headings, quotes and lists.
// There is no raw HTML. Only claude.ai artifact links, file paths and pictures saved on this computer work.
import { Fragment, useState } from 'react';
import { isClaudePage, isWebLink } from '../core/links.js';
import { openedHere } from './openPage.js';
import { Picture } from './picture.jsx';
import { FileRef } from './fileRef.jsx';
import { Copy } from './copy.jsx';
import { mentions } from './mentions.jsx';

const FENCE = /^\s*```/;
const ITEM = /^(\s*)(?:([-*])|(\d{1,9})[.)])\s+(.*)$/;
const HEADING = /^#{1,6}\s+(.*)$/;
const QUOTE = /^ {0,3}> ?/;
// A table is a row of cells followed by a line of dashes.
const ROW = /^\s*\|.*\|\s*$/;
const DIVIDER = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;
// A picture on a line of its own. Only a drive letter path is loaded: a web or network address would make
// the app contact another computer just by showing a reply.
const PICTURE = /^\s*!\[([^\]\n]*)\]\((?:<([A-Za-z]:[\\/][^<>:\n]+\.(?:png|jpe?g|gif|webp))>|([A-Za-z]:[\\/][^():\n]+\.(?:png|jpe?g|gif|webp)))\)\s*$/i;
// The same picture written as an HTML tag. Only its path and description are read; nothing is run as HTML.
const TAG = /^\s*<img\s+src="([A-Za-z]:[\\/][^"<>:\n]+\.(?:png|jpe?g|gif|webp))"[^<>\n]*>\s*$/i;
const isPicture = (line) => PICTURE.test(line) || TAG.test(line);
const fileUrl = (path) => 'file:///' + path.replace(/\\/g, '/').split('/').map((part, i) => (i ? encodeURIComponent(part) : part)).join('/');
const cells = (line) => line.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

// An artifact opens with a click. Any other address was written by an AI or pasted, so it takes Ctrl+click, and
// hovering shows where it really goes. Shift+click copies the address, to paste into another browser.
function WebLink({ address, label }) {
  const [copied, setCopied] = useState(false);
  const safe = isClaudePage(address);
  const press = (e) => {
    if (e.shiftKey) {
      e.preventDefault();
      window.relaydesk.copy(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else if (safe) {
      if (openedHere(e, { address })) e.preventDefault();
    } else if (!e.ctrlKey && !e.metaKey) e.preventDefault();
  };
  const how = `${!safe ? 'Ctrl+click to open' : window.relaydesk.remote ? 'Click to open' : 'Click to open here, Ctrl+click for your browser'}, Shift+click to copy\n${address}`;
  return <><a href={address} title={how} target="_blank" rel="noreferrer" onClick={press}>{label}</a>{copied && <small className="copied" role="status"> Copied</small>}</>;
}
const link = (address, label, key) => <WebLink key={key} address={address} label={label} />;

// A full Windows path. Folder names may have spaces; a bare file name may not, so that the sentence after it is left out.
const BARE_PATH = /([A-Za-z]:\\(?:[^\\/:*?"<>|\n`]+\\)*[^\\/:*?"<>|\n`\s]*\.[A-Za-z0-9]{1,8}(?![A-Za-z0-9]))/;
const WHOLE_PATH = /^[A-Za-z]:[\\/][^:*?"<>|\n]+$/;
const fileLink = (path, key) =>
  <a key={key} href="#" title={/\.html?$/i.test(path) ? 'Open here. Ctrl+click for your browser' : 'Open, or show in File Explorer'}
    onClick={(e) => { e.preventDefault(); if (!(/\.html?$/i.test(path) && openedHere(e, { file: path }))) window.relaydesk.openPath(path); }}>{path}</a>;

// A name with an ending, perhaps with folders before it and a line number after it.
const NAMED_FILE = /((?<![\w.@\\/:-])(?:[\w.@-]+\/)*[\w@-][\w.@-]*\.[A-Za-z0-9]{1,8}(?::\d{1,6}(?::\d+)?)?(?![\w\\/]))/;
const named = (text, key) => text.split(NAMED_FILE).map((piece, i) => (i % 2 ? <FileRef key={`${key}.${i}`} target={piece}>{piece}</FileRef> : <Fragment key={`${key}.${i}`}>{mentions(piece)}</Fragment>));
// A full path inside the project opens in the editor; any other is opened by Windows, as before.
const fullPath = (path, key) => <FileRef key={key} target={path} fallback={fileLink(path, key)}>{path}</FileRef>;

// Makes file paths clickable. A path in quotes may have spaces anywhere.
export function paths(text) {
  return text.split(/"([A-Za-z]:[\\/][^:*?"<>|\n]+)"/).map((part, i) => {
    if (i % 2) return <span key={`q${i}`}>"{fullPath(part, 0)}"</span>;
    return part.split(BARE_PATH).map((piece, j) => (j % 2 ? fullPath(piece, `${i}.${j}`) : named(piece, `${i}.${j}`)));
  });
}

// Finds [name](address) and bare web addresses.
export function links(text) {
  return text.split(/(\[[^\]\n]+\]\((?:<[^<>\n]+>|[^\s()]+)\)|https?:\/\/[^\s()<>"'\]`]*[^\s()<>"'\]`.,;:!?*])/).map((part, i) => {
    if (i % 2 === 0) return <span key={`t${i}`}>{paths(part)}</span>;
    const parts = part.match(/^\[(.+)\]\((.+)\)$/);
    const address = parts ? parts[2].replace(/^<(.*)>$/, '$1') : part;
    if (isWebLink(address)) return link(address, parts ? parts[1] : part, i);
    // A link to a file in the project shows its words, highlighted.
    return parts ? <FileRef key={i} target={address} fallback={<span key={i}>{paths(part)}</span>}>{parts[1]}</FileRef> : part;
  });
}

function inline(text) {
  return text.split(/(`[^`\n]+`|\*\*(?:`[^`\n]*`|[^*\n`])+\*\*)/).map((part, i) => {
    if (i % 2 === 0) return <span key={`s${i}`}>{links(part)}</span>;
    const code = part.slice(1, -1);
    return part[0] === '`' ? <code key={i}>{isWebLink(code) ? link(code, code, 0) : <FileRef target={code} fallback={WHOLE_PATH.test(code) ? fileLink(code, 0) : code}>{code}</FileRef>}</code> : <strong key={i}>{inline(part.slice(2, -2))}</strong>;
  });
}

// A picture that has since been moved or deleted shows its path instead.
// In a browser on another computer the file cannot be opened, so the PC sends it: `from` is its address there.
function LocalPicture({ path, alt, from }) {
  const [gone, setGone] = useState(false);
  if (gone) return <p>{alt || 'Picture'}: {fileLink(path, 0)}</p>;
  return <div className="reply-picture"><Picture src={from ?? fileUrl(path)} alt={alt || 'Picture'} onError={() => setGone(true)} /></div>;
}

// `from` gives each picture its address on the PC. Inside a quote it is null and a picture stays as text,
// because the PC does not count quoted pictures when it numbers them.
function blocksOf(lines, from) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = blocks.length;
    if (FENCE.test(line)) {
      const code = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i]);
      i++;
      blocks.push(<div key={key} className="code"><pre><code>{code.join('\n')}</code></pre><Copy text={code.join('\n')} label="Copy code" /></div>);
    } else if (!line.trim()) {
      i++;
    } else if (QUOTE.test(line)) {
      const quoted = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) quoted.push(lines[i].replace(QUOTE, ''));
      blocks.push(<blockquote key={key}>{blocksOf(quoted, null)}</blockquote>);
    } else if (from && TAG.test(line)) {
      blocks.push(<LocalPicture key={key} alt={line.match(/\balt="([^"]*)"/i)?.[1] ?? ''} path={line.match(TAG)[1]} from={from()} />);
      i++;
    } else if (from && PICTURE.test(line)) {
      const [, alt, angled, plain] = line.match(PICTURE);
      blocks.push(<LocalPicture key={key} alt={alt} path={angled ?? plain} from={from()} />);
      i++;
    } else if (HEADING.test(line)) {
      blocks.push(<div key={key} className="heading">{inline(line.match(HEADING)[1])}</div>);
      i++;
    } else if (ROW.test(line) && DIVIDER.test(lines[i + 1] ?? '')) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && ROW.test(lines[i]); i++) rows.push(cells(lines[i]));
      blocks.push(
        <table key={key}>
          <thead><tr>{head.map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((row, r) => <tr key={r}>{row.map((c, n) => <td key={n}>{inline(c)}</td>)}</tr>)}</tbody>
        </table>);
    } else if (ITEM.test(line)) {
      // Numbers are shown as the AI wrote them.
      const items = [];
      for (; i < lines.length; i++) {
        const m = lines[i].match(ITEM);
        if (m) items.push({ indent: m[1].length, marker: m[3] ? `${m[3]}.` : '•', text: m[4] });
        else if (/^\s+\S/.test(lines[i]) && !FENCE.test(lines[i])) items.at(-1).text += '\n' + lines[i].trim();
        else break;
      }
      blocks.push(
        <div key={key} className="list" role="list">
          {items.map((item, n) => (
            <div className="item" role="listitem" key={n} style={{ marginLeft: Math.min(item.indent, 12) * 6 }}>
              <span className="marker">{item.marker}</span><span>{inline(item.text)}</span>
            </div>
          ))}
        </div>);
    } else {
      const paragraph = [];
      for (; i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !ITEM.test(lines[i]) && !HEADING.test(lines[i]) && !QUOTE.test(lines[i]) && !(from && isPicture(lines[i])) && !(ROW.test(lines[i]) && DIVIDER.test(lines[i + 1] ?? '')); i++) paragraph.push(lines[i]);
      blocks.push(<p key={key}>{inline(paragraph.join('\n'))}</p>);
    }
  }
  return blocks;
}

export function Markdown({ text, served = null }) {
  let pictures = 0; // the PC knows a reply's pictures by their number
  const from = () => (served ? served + pictures++ : null);
  return <div className="body markdown">{blocksOf(text.replace(/\r\n/g, '\n').split('\n'), from)}</div>;
}
