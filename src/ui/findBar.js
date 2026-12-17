// Find and replace in the open file: a small box over the top right of the code. CodeMirror does the searching.
import { Prec } from '@codemirror/state';
import { keymap, runScopeHandlers } from '@codemirror/view';
import {
  SearchQuery, search, getSearchQuery, setSearchQuery, openSearchPanel, closeSearchPanel,
  findNext, findPrevious, selectMatches, replaceNext, replaceAll,
} from '@codemirror/search';

const MOST = 10000; // counting stops here, so that a huge file stays quick to type in
const panels = new WeakMap(); // view -> its open box

function make(tag, className, parent, props = {}) {
  const node = Object.assign(document.createElement(tag), { className, ...props });
  parent?.append(node);
  return node;
}

function panel(view) {
  let query = getSearchQuery(view.state);
  let matches = [];
  let origin = view.state.selection.main.from; // typing searches onward from here, not from the last match it reached

  const dom = make('div', 'find-box');
  const button = (parent, className, text, title, run) => {
    const b = make('button', className, parent, { type: 'button', textContent: text, title, onclick: run });
    b.setAttribute('aria-label', title);
    return b;
  };
  const top = make('div', 'find-row', dom);
  const chevron = button(top, 'find-more', '', 'Replace (Ctrl+H)', () => showReplace(replaceRow.hidden));
  const field = make('div', 'find-field', top);
  const input = make('input', '', field, { placeholder: 'Find', spellcheck: false, value: query.search });
  input.setAttribute('main-field', 'true'); // where CodeMirror puts the cursor on Ctrl+F
  input.setAttribute('aria-label', 'Find');
  const toggles = [
    ['caseSensitive', 'Aa', 'Match case'], ['regexp', '.*', 'Regular expression'], ['wholeWord', 'ab', 'Whole word'],
  ].map(([key, text, title]) => [key, button(field, 'find-toggle', text, title, () => commit({ [key]: !query[key] }))]);
  const count = make('span', 'find-count', top);
  count.setAttribute('aria-live', 'polite');
  const needs = [
    button(top, 'find-btn', '↑', 'Previous (Shift+Enter)', () => findPrevious(view)),
    button(top, 'find-btn', '↓', 'Next (Enter)', () => findNext(view)),
    button(top, 'find-btn filled', 'All', 'Select every match', () => { selectMatches(view); view.focus(); }),
  ];
  button(top, 'find-btn', '✕', 'Close (Esc)', () => closeSearchPanel(view));

  const replaceRow = make('div', 'find-row', dom, { hidden: true });
  make('span', 'find-more', replaceRow);
  const replaceField = make('div', 'find-field', replaceRow);
  const replace = make('input', '', replaceField, { placeholder: 'Replace', spellcheck: false, value: query.replace });
  replace.setAttribute('aria-label', 'Replace');
  needs.push(
    button(replaceRow, 'find-btn filled', 'Replace', 'Replace this match', () => replaceNext(view)),
    button(replaceRow, 'find-btn filled', 'Replace all', 'Replace every match in this file', () => replaceAll(view)),
  );

  function showReplace(on) {
    replaceRow.hidden = !on;
    chevron.textContent = on ? '⌄' : '›';
    chevron.setAttribute('aria-expanded', String(on));
  }

  function commit(change) {
    const { search: text, caseSensitive, regexp, wholeWord, replace: by } = query;
    const next = new SearchQuery({ search: text, caseSensitive, regexp, wholeWord, replace: by, ...change });
    if (next.eq(query)) return;
    const effects = [setSearchQuery.of(next)];
    let selection;
    if (!('replace' in change) && next.valid) {
      let hit = next.getCursor(view.state, origin).next();
      if (hit.done) hit = next.getCursor(view.state).next();
      if (!hit.done) selection = { anchor: hit.value.from, head: hit.value.to };
    }
    view.dispatch({ effects, selection, scrollIntoView: Boolean(selection), userEvent: selection ? 'select.search' : undefined });
  }

  function scan(state) {
    matches = [];
    if (!query.valid) return;
    const cursor = query.getCursor(state);
    for (let hit = cursor.next(); !hit.done && matches.length < MOST; hit = cursor.next()) matches.push(hit.value);
  }

  function draw() {
    const { from, to } = view.state.selection.main;
    const at = matches.findIndex((m) => m.from === from && m.to === to);
    const total = matches.length === MOST ? `${MOST}+` : matches.length;
    count.textContent = !query.search ? '' : !query.valid ? 'Bad regexp' : !matches.length ? 'No results'
      : at >= 0 ? `${at + 1} of ${total}` : `${total} found`;
    for (const [key, b] of toggles) b.setAttribute('aria-pressed', String(query[key]));
    for (const b of needs) b.disabled = !matches.length;
  }

  input.oninput = () => commit({ search: input.value });
  replace.oninput = () => commit({ replace: replace.value });
  dom.onkeydown = (e) => {
    if (e.isComposing) return;
    if (runScopeHandlers(view, e, 'search-panel')) return e.preventDefault();
    if (e.key !== 'Enter' || e.ctrlKey || e.altKey) return;
    if (e.target === input) { e.preventDefault(); (e.shiftKey ? findPrevious : findNext)(view); }
    else if (e.target === replace) { e.preventDefault(); replaceNext(view); }
  };

  showReplace(false);
  scan(view.state);
  draw();
  panels.set(view, { showReplace, replace });
  return {
    dom,
    top: true,
    mount() { input.focus(); input.select(); },
    update(u) {
      const next = getSearchQuery(u.state);
      const changed = !next.eq(query);
      if (changed) {
        query = next;
        if (input.value !== query.search) input.value = query.search;
        if (replace.value !== query.replace) replace.value = query.replace;
      }
      if (u.docChanged) origin = u.changes.mapPos(origin);
      if (u.selectionSet && u.view.hasFocus) origin = u.state.selection.main.from;
      if (changed || u.docChanged) scan(u.state);
      if (changed || u.docChanged || u.selectionSet) draw();
    },
    destroy() { panels.delete(view); },
  };
}

function openReplace(view) {
  openSearchPanel(view);
  const open = panels.get(view);
  if (!open) return false;
  open.showReplace(true);
  open.replace.focus();
  return true;
}

export const findBar = [
  search({ top: true, createPanel: panel }),
  Prec.high(keymap.of([
    { key: 'Mod-h', run: openReplace, scope: 'editor search-panel' },
    // Before the usual Escape, which would only deselect the match. With several cursors, it still drops those first.
    { key: 'Escape', run: (view) => view.state.selection.ranges.length === 1 && closeSearchPanel(view) },
  ])),
];
