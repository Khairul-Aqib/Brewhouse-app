// All app rules live here, with no Electron code, so they can be tested alone.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { projectChanges } from './changes.js';
import { agentUsage } from './agentUsage.js';
import { readAttachments, saveAttachments, kind } from './images.js';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, unlinkSync, rmSync, writeFileSync, watch } from 'node:fs';
import { folderKey, hashKey, readJson, writeJson } from './files.js';
import { listChats, listProjects, isChatId, chatPath } from './chatList.js';
import { Locks } from './locks.js';
import { cleanDefaults, applyDefaults } from './defaults.js';
import { addressed, capitalNames, addressedAll } from './addressed.js';
import { cleanSettings } from './preferences.js';
import { cleanSaved, expandSaved } from './saved.js';
import { cleanRail } from './rail.js';
import { AGENTS, NOTES_LIMIT, loadChat, buildPrompt, unsentImages, markUnknown, accountOf, sessionFor } from './chat.js';
import { Profiles } from './profiles.js';
import { searchChats } from './search.js';
import { isLimitError, usedUp, usageLimits } from './limits.js';
import { boardPrompt, boardStamp, takeBoardBlocks } from './boardNotes.js';
import { cleanCheckin } from './checkin.js';
import { tmpdir } from 'node:os';
import { withVideos } from './videos.js';
import { openClaude, claudeLogin, CLAUDE_MODELS, CLAUDE_EFFORTS, CLAUDE_STEER_LIMIT } from './claude.js';
import { startCodex } from './codex.js';
import { startAgy, AGY_SETTINGS } from './agy.js';

import { boardMethods } from './controllerBoard.js';
import { settingsMethods } from './controllerSettings.js';
import { accountMethods } from './controllerAccounts.js';

// A cache lasts about an hour after the last request. The ping goes out with ten minutes to spare.
export const CACHE_LIFE = 60 * 60 * 1000;
const PING_AFTER = 50 * 60 * 1000;
const PING = 'Brewhouse keep-warm message. Reply with the single word: warm. Do not use any tools.';

// The same for every project that is open at once, so they share one copy.
const SHARED = ['yourName', 'prefs', 'saved', 'limits', 'names', 'hidden', 'pictures', 'lastUsed', 'boards', 'plugins', 'found', 'guard',
  'signingIn', 'checks', 'codexLists', 'agyLists', 'rail', 'locks', 'profiles', 'chats', 'queued', 'later', 'checkins', 'defaults', 'projectSettings'];
const AI = { claude: 'Claude', codex: 'Codex', agy: 'Gemini' };

// The messages that were still waiting when Brewhouse closed. A damaged file is the same as none.
function readQueued(path) {
  let saved = null;
  try { saved = readJson(path, null); } catch { /* nothing to restore */ }
  const queued = new Map(Object.entries(saved ?? {})
    .filter(([, q]) => AGENTS.includes(q?.agent) && typeof q.text === 'string' && q.text.trim())
    .map(([id, q]) => [id, { agent: q.agent, text: q.text.slice(0, 100000), now: false, sending: false, held: true }]));
  return queued;
}
const CHARACTER = { claude: 'Latte', codex: 'Mocha', agy: 'Matcha' };
const CONTINUE = 'Continue where you left off.';

// Messages scheduled for when a limit resets. One whose time passed while Brewhouse was closed waits for you.
function readLater(path) {
  let saved = null;
  try { saved = readJson(path, null); } catch { /* nothing to restore */ }
  return new Map(Object.entries(saved ?? {})
    .filter(([, l]) => AGENTS.includes(l?.agent) && typeof l.text === 'string' && l.text.trim())
    .map(([id, l]) => [id, { agent: l.agent, text: l.text.slice(0, 100000), at: l.at * 1000 > Date.now() ? l.at : null }]));
}

export class Controller {
  constructor({ dataDir, launch, launchTerminal, claudeWait, nodePath, nodeEnv = {}, openSignIn, notify = () => {}, onScreen = () => {}, shared = {}, browserPages = null }) {
    const first = !shared.profiles; // the others use what the first one loaded
    for (const name of SHARED) Object.defineProperty(this, name, { get: () => shared[name], set: (value) => { shared[name] = value; } });
    Object.assign(this, { launch, launchTerminal, claudeWait, nodePath, nodeEnv, openSignIn, notify, onScreen, browserPages });
    this.closes = 0; // goes up each time Claude is closed, so a send that was still starting it can tell
    this.attention = 0; // goes up each time Claude's terminal should be shown
    this.usage = null; // figures for the open Claude session
    this.helpers = []; // helper agents of the open Claude session
    this.tasks = []; // what Latte and Mocha have worked on in this chat since Brewhouse started
    if (first) this.signingIn = new Set();
    this.chatDir = join(dataDir, 'chats');
    this.youPath = join(dataDir, 'you.json'); // what you are called in Brewhouse
    if (first) this.yourName = readJson(this.youPath, null)?.name ?? '';
    // Your instructions for every AI, in every project.
    this.prefsPath = join(dataDir, 'preferences.json');
    if (first) this.prefs = readJson(this.prefsPath, null);
    this.savedPath = join(dataDir, 'saved.json'); // messages you send often
    if (first) { try { this.saved = cleanSaved(readJson(this.savedPath, null)); } catch { this.saved = []; } }
    // What new chats start with.
    this.defaultsPath = join(dataDir, 'defaults.json');
    if (first) this.defaults = cleanDefaults(readJson(this.defaultsPath, null));
    this.projectSettingsPath = join(dataDir, 'project-settings.json'); // what one project's new chats start with
    if (first) this.projectSettings = readJson(this.projectSettingsPath, null) ?? {};
    // Claude's limits as last reported, kept so they show after a restart.
    this.limitsPath = join(dataDir, 'limits.json');
    if (first) this.limits = readJson(this.limitsPath, null) ?? {};
    // Names you gave projects. Only what Brewhouse shows changes; the folder is not touched.
    this.namesPath = join(dataDir, 'names.json');
    if (first) this.names = readJson(this.namesPath, null) ?? {};
    // Projects you removed from Brewhouse but kept the chats of. Opening the folder again brings one back.
    this.hiddenPath = join(dataDir, 'hidden-projects.json');
    if (first) { const ids = readJson(this.hiddenPath, null); this.hidden = new Set(Array.isArray(ids) ? ids : []); }
    // How you arranged and grouped the projects down the left.
    this.railPath = join(dataDir, 'rail.json');
    if (first) this.rail = cleanRail(readJson(this.railPath, null) ?? []);
    // Pictures you chose for projects, shown instead of the letter tile.
    this.pictureDir = join(dataDir, 'project-pictures');
    this.picturesPath = join(dataDir, 'pictures.json');
    if (first) this.pictures = readJson(this.picturesPath, null) ?? {};
    // What each AI last reported for an account and choice, so a new chat can name "Default" too.
    this.usedPath = join(dataDir, 'used.json');
    if (first) this.lastUsed = readJson(this.usedPath, null) ?? {};
    this.checkinDir = join(dataDir, 'checkins'); // one "last time" note per project
    if (first) this.checkins = new Map();
    this.boardDir = join(dataDir, 'boards'); // one board per project, kept outside the project folder
    if (first) this.boards = new Map();
    // A card added from outside the window, for example by Latte, shows without a restart.
    mkdirSync(this.boardDir, { recursive: true });
    if (first) watch(this.boardDir, () => { this.boards.clear(); this.changed(); }).on('error', () => {}).unref();
    // Plugins you turned on for Latte, and what was found installed.
    this.pluginsPath = join(dataDir, 'plugins.json');
    if (first) this.plugins = readJson(this.pluginsPath, null) ?? [];
    if (first) this.found = null;
    // Whether a message to a cold cache asks first.
    this.cachePath = join(dataDir, 'cache.json');
    if (first) this.guard = readJson(this.cachePath, null)?.guard === 'show' ? 'show' : 'ask';
    this.warm = null; // keep-warm for the open chat: { until }
    this.pinging = null;
    this.edits = []; // file edits in Latte's last reply
    this.timer = setInterval(() => this.tick(), 30000);
    this.timer.unref();
    if (first) this.locks = new Locks(join(dataDir, 'locks'));
    if (first) this.profiles = new Profiles(dataDir);
    this.switching = null; // an account switch waiting for confirmation
    if (first) this.checks = {}; // sign-in check results, kept in memory only
    if (first) this.codexLists = {}; // per account: { loading, models, error }, kept in memory only
    if (first) this.agyLists = {};
    this.agySettings = join(dataDir, 'agy-readonly.json');
    this.project = null;
    if (first) this.chats = listChats(this.chatDir);
    this.run = null;
    this.unseen = null; // how a reply ended that you have not looked at: 'done' or 'failed'
    this.claude = null; // the open Claude window
    this.background = null; // what Claude is still waiting on after its reply: { since, labels, step }
    this.late = 0; // replies that arrived on their own, so they can be announced
    this.lateWaiting = []; // ones that arrived during another reply
    this.activity = []; this.activityDropped = 0;
    this.approvals = [];
    this.error = null;
    this.draft = null; // text of a message that was not sent, to put back in the box
    // Per chat: { agent, text, now, sending, held }. Saved, so closing Brewhouse does not lose one. After a
    // restart it waits for you rather than sending by itself.
    this.queuedPath = join(dataDir, 'queued.json');
    if (first) this.queued = readQueued(this.queuedPath);
    // Per chat: { agent, text, at }. Apart from the queue, so that other messages neither change nor set it off.
    this.laterPath = join(dataDir, 'later.json');
    if (first) this.later = readLater(this.laterPath);
  }

  saveLater() {
    const text = JSON.stringify(Object.fromEntries([...this.later].map(([id, l]) => [id, { agent: l.agent, text: l.text, at: l.at }])));
    if (text === this.later.written) return;
    try { writeJson(this.laterPath, JSON.parse(text)); this.later.written = text; }
    catch { /* kept in memory, and tried again at the next change */ }
  }

  saveQueued() {
    const text = JSON.stringify(Object.fromEntries([...this.queued].map(([id, q]) => [id, { agent: q.agent, text: q.text }])));
    if (text === this.queued.written) return;
    try { writeJson(this.queuedPath, JSON.parse(text)); this.queued.written = text; }
    catch { /* kept in memory, and tried again at the next change */ }
  }

  state() {
    const p = this.project;
    const lock = p ? this.locks.find(p.key) : null;
    return {
      projects: listProjects(this.chats).filter((x) => !this.hidden.has(x.id)).map((x) => ({ ...x, name: this.names[x.id] ?? x.name, picture: this.pictureOf(x.id),
        chatCount: this.chats.filter((c) => c.projectId === x.id && !c.empty).length })),
      // Only the open project's chats. An empty one shows only while it is open.
      chats: p ? this.chats.filter((c) => c.projectId === hashKey(p.key) && (!c.empty || c.id === p.id))
        .sort((a, b) => Number(b.empty) - Number(a.empty)) : [], // a new chat goes on top
      chatId: p?.id ?? null,
      rail: this.rail,
      board: p ? this.boardOf(p.key) : [],
      checkin: p ? this.checkinOf(p.key) : null,
      cache: p?.chat.agents.claude.cache ?? null,
      warm: this.warm,
      guard: this.guard,
      edits: this.edits.length,
      plugins: { on: this.plugins, found: this.found },
      accounts: this.profiles.list(),
      claudeLimits: this.limits, // per account, as Claude last reported
      preferences: this.prefs?.text ?? '',
      prefs: cleanSettings(this.prefs),
      saved: this.saved,
      defaults: this.defaults,
      projectSettings: p ? this.projectSettings[hashKey(p.key)] ?? null : null,
      yourName: this.yourName,
      chosen: p ? Object.fromEntries(AGENTS.map((a) => [a, accountOf(p.chat, a)])) : {},
      switching: this.switching,
      notes: p?.chat.notes?.text ?? '',
      notesLimit: NOTES_LIMIT,
      checks: this.checks,
      // "default" is how Brewhouse clears an earlier pick; the window shows it as Default.
      models: p ? { claude: { models: CLAUDE_MODELS }, codex: this.codexLists[accountOf(p.chat, 'codex')] ?? null, agy: this.agyLists.default ?? null } : {},
      efforts: p ? { claude: CLAUDE_EFFORTS, codex: this.codexEfforts(), agy: [] } : {}, // Gemini's effort is part of its model name
      effort: p ? Object.fromEntries(AGENTS.map((a) => [a, p.chat.agents[a].effort === 'default' ? '' : p.chat.agents[a].effort ?? ''])) : {},
      used: p ? Object.fromEntries(AGENTS.map((a) => [a, p.chat.agents[a].used ?? this.lastUsed[this.usedKey(a)] ?? null])) : {}, // as the AI last reported
      model: p ? Object.fromEntries(AGENTS.map((a) => [a, p.chat.agents[a].model === 'default' ? '' : p.chat.agents[a].model ?? ''])) : {},
      folder: p?.folder ?? null,
      trusted: p?.chat.trusted ?? false,
      messages: withVideos(p?.chat.messages ?? [], p?.folder, AGENTS),
      imageBase: p ? pathToFileURL(this.imageDir(p.id)).href + '/' : null,
      sessions: p ? Object.fromEntries(AGENTS.map((a) => [a, Boolean(p.chat.agents[a].sessionId)])) : {},
      running: this.run ? { agent: this.run.agent, stopping: this.run.stopping, startedAt: this.run.startedAt, shown: this.run.shown === true } : null,
      lock: lock ? { state: lock.state, agent: lock.agent, folder: lock.folder } : null,
      damagedLocks: this.locks.damaged ?? null,
      activity: this.activity,
      activityDropped: this.activityDropped,
      background: this.background,
      approval: this.approvals[0] ? { id: this.approvals[0].id, title: this.approvals[0].title, detail: this.approvals[0].detail } : null,
      error: this.error,
      draft: this.draft,
      queued: this.queuedState(),
      later: (p && this.later.get(p.id)) ?? null,
      terminal: Boolean(this.claude?.session.alive),
      attention: this.attention,
      limits: p ? this.limits[accountOf(p.chat, 'claude')] ?? null : null,
      usage: this.usage,
      helpers: this.helpers,
      helpersAllowed: p?.chat.helpers === true,
      browserAllowed: p?.chat.browser === true,
      browserAvailable: Boolean(this.browserPages),
      auto: p?.chat.auto === true,
      tasks: this.tasks,
    };
  }
  changed() { this.saveQueued(); this.saveLater(); this.notify(this.state()); }
  // This project is no longer held open.
  dispose() {
    clearInterval(this.timer);
    return this.closeClaude();
  }
  imageDir(chatId) { return join(this.chatDir, '..', 'images', chatId); }

  // Opens a project at its most recent chat, or at a new one.
  // A chat with no project to pick. It uses a folder of Brewhouse's own for general questions.
  quickChat(folder) {
    mkdirSync(folder, { recursive: true });
    this.openFolder(folder);
    this.newChat();
    const id = hashKey(folderKey(folder));
    if (!this.names[id]) this.renameProject(id, 'Quick chat');
    // Trusted without asking only while it holds no settings that could run things by themselves.
    if (!this.project.chat.trusted && !['.claude', '.codex', '.mcp.json', '.agents', '.gemini'].some((x) => existsSync(join(folder, x)))) this.trust();
  }

  openFolder(folder) {
    if (this.run) throw new Error('Stop the current run first.');
    if (folder.startsWith('\\\\')) throw new Error('Network folders are not supported.');
    const key = folderKey(folder);
    if (this.hidden.delete(hashKey(key))) writeJson(this.hiddenPath, [...this.hidden]);
    this.refreshChats();
    const mine = this.chats.filter((c) => c.projectId === hashKey(key));
    const latest = mine.find((c) => !c.archived);
    // With every chat archived, a new one is started instead of reopening one.
    this.show(folder, key, latest?.id ?? (mine.length ? randomUUID().replaceAll('-', '') : hashKey(key)));
    if (!latest && mine.some((c) => c.trusted)) this.project.chat.trusted = true;
    this.project.save(); // so the project is listed next time
    this.refreshChats();
    this.changed();
  }

  // Figures Claude Code reports for its status line. Anything missing stays empty.
  usedKey(agent) {
    const { model, effort } = this.project.chat.agents[agent];
    const choice = (v) => (v && v !== 'default' ? v : '-');
    return [agent, accountOf(this.project.chat, agent), choice(model), choice(effort)].join(':');
  }

  // The model and effort an AI says it is using, so "Default" can be shown by its real name.
  noteUsed(agent, { model, effort }) {
    const state = this.project?.chat.agents[agent];
    if (!state) return;
    const text = (v) => (typeof v === 'string' && v ? v.slice(0, 60) : null);
    const used = { model: text(model) ?? state.used?.model ?? null, effort: text(effort) ?? state.used?.effort ?? null };
    const key = this.usedKey(agent);
    const known = this.lastUsed[key];
    if (known?.model !== used.model || known?.effort !== used.effort) {
      this.lastUsed[key] = used;
      writeJson(this.usedPath, this.lastUsed);
    }
    if (used.model === (state.used?.model ?? null) && used.effort === (state.used?.effort ?? null)) return;
    state.used = used;
    this.project.save();
    this.changed();
  }

  claudeStatus(account, data) {
    this.noteUsed('claude', { model: data.model?.display_name, effort: data.effort?.level });
    const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const limit = (v) => (number(v?.used_percentage) === null ? null : { percent: v.used_percentage, resets: number(v.resets_at) });
    const five = limit(data.rate_limits?.five_hour);
    const seven = limit(data.rate_limits?.seven_day);
    if (five || seven) {
      const changed = JSON.stringify(this.limits[account]) !== JSON.stringify({ five, seven });
      this.limits[account] = { five, seven };
      if (changed) writeJson(this.limitsPath, this.limits);
    }
    const context = data.context_window;
    const full = number(context?.context_window_size);
    this.usage = {
      context: number(context?.used_percentage),
      contextTokens: full && number(context?.used_percentage) !== null ? Math.round(full * context.used_percentage / 100) : null,
      tokens: (number(context?.total_input_tokens) ?? 0) + (number(context?.total_output_tokens) ?? 0),
      cost: number(data.cost?.total_cost_usd),
      model: typeof data.model?.display_name === 'string' ? data.model.display_name.slice(0, 40) : null,
    };
    this.changed();
  }

  claudeHelper({ id, type, done, transcript }) {
    // Claude Code also runs small unnamed helpers of its own. They are not yours to track.
    if (!type && !this.helpers.some((h) => h.id === id)) return;
    const known = this.helpers.find((h) => h.id === id);
    if (known) this.updateTask(id, done ? { status: 'done', endedAt: Date.now() } : { status: 'working', endedAt: null });
    else this.addTask('claude', String(type), { id, from: 'helper agent', ...(done ? { status: 'done', endedAt: Date.now() } : {}) });
    if (known) this.helpers = this.helpers.map((h) => (h === known ? { ...h, endedAt: done ? Date.now() : null } : h));
    else this.helpers = [...this.helpers, { id, type: String(type).slice(0, 60), startedAt: Date.now(), endedAt: done ? Date.now() : null }].slice(-20);
    const used = done && typeof transcript === 'string' ? agentUsage(transcript) : null;
    if (used) this.updateTask(id, { used });
    this.changed();
  }

  addTask(who, title, more = {}) {
    const n = this.tasks.filter((t) => t.who === who).reduce((top, t) => Math.max(top, t.n), 0) + 1;
    const task = { id: randomUUID(), who, n, title: title.trim().split('\n')[0].slice(0, 60), status: 'working', steps: 0, now: '', startedAt: Date.now(), endedAt: null, ...more };
    this.tasks = [...this.tasks, task].slice(-20);
    return task.id;
  }

  updateTask(id, change) {
    this.tasks = this.tasks.map((t) => (t.id === id ? { ...t, ...(typeof change === 'function' ? change(t) : change) } : t));
  }

  // Auto lets Claude Code decide which actions are safe to run without asking. A new chat starts as the Defaults page says.
  setAuto(on) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!this.project) return;
    this.project.chat.auto = on === true;
    this.project.save();
    this.closeClaude(); // the mode is set when the session starts
    this.changed();
  }

  // Helper agents can use much more of your limit, so they are off unless you turn them on.
  setHelpers(on) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!this.project) return;
    this.project.chat.helpers = on === true;
    this.project.save();
    this.closeClaude(); // takes effect in the next session
    this.changed();
  }

  // Claude's browser adds tools to every message, so it is off unless you turn it on for this project.
  setBrowser(on) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!this.project || !this.browserPages) return;
    this.project.chat.browser = on === true;
    this.project.save();
    if (!on) this.browserPages.end(this.project.id); // its page and logins go now, also if no session had it
    this.closeClaude(); // takes effect in the next session, and ends the page of this one
    this.changed();
  }

  // Installed plugins that bring skills. The official command lists them; nothing is changed.
  async findPlugins(accountEnv, cwd) {
    const run = this.launch('claude plugin list --json', cwd, accountEnv);
    let out = '';
    run.child.stdout.on('data', (d) => { out += d; });
    run.child.stdin.end();
    const timer = setTimeout(() => run.stop(), 30000);
    await run.closed;
    clearTimeout(timer);
    let list;
    try { list = JSON.parse(out); } catch { throw new Error('Could not list your Claude plugins.'); }
    return list.map((p) => ({ id: String(p.id), path: p.installPath ?? p.path }))
      .filter((p) => typeof p.path === 'string' && existsSync(join(p.path, 'skills')));
  }

  async loadPlugins() {
    const p = this.project;
    const account = p ? accountOf(p.chat, 'claude') : 'default';
    const found = await this.findPlugins(this.profiles.env('claude', account), p?.folder ?? tmpdir());
    // What the plugin says it is for. A missing or damaged description just shows nothing.
    const about = (path) => {
      try { return String(readJson(join(path, '.claude-plugin', 'plugin.json'), null)?.description ?? '').slice(0, 200); } catch { return ''; }
    };
    this.found = found.map(({ id, path }) => ({ id, hooks: existsSync(join(path, 'hooks')), about: about(path) }));
    this.changed();
  }

  setPlugin(id, on) {
    if (this.run) throw new Error('Stop the current run first.');
    if (on && !this.found?.some((p) => p.id === id)) return;
    this.plugins = on ? [...new Set([...this.plugins, id])] : this.plugins.filter((x) => x !== id);
    writeJson(this.pluginsPath, this.plugins);
    this.closeClaude(); // plugins are loaded when a session starts
    this.changed();
  }

  setGuard(guard) {
    this.guard = guard === 'show' ? 'show' : 'ask';
    writeJson(this.cachePath, { guard: this.guard });
    this.changed();
  }

  // Zero turns it off. It lasts only while this chat stays open.
  setKeepWarm(hours) {
    this.warm = this.project && (hours === 1 || hours === 6) ? { until: Date.now() + hours * 3600000 } : null;
    this.changed();
  }

  // Sends the small request that keeps the cache from expiring, when one is due.
  tick(now = Date.now()) {
    if (!this.warm) return;
    if (now > this.warm.until) { this.warm = null; this.changed(); return; }
    const p = this.project;
    const state = p?.chat.agents.claude;
    const idle = state?.cache ? now - state.cache.at : null;
    // A cache that is already cold is left alone: warming it would cost the full rewrite.
    if (this.run || this.pinging || !this.claude?.session.alive || idle === null || idle < PING_AFTER || idle >= CACHE_LIFE) return;
    const quiet = () => {};
    const { done } = this.claude.session.send(PING, { noTools: true, session: quiet, text: quiet, activity: quiet, outcome: quiet, attention: quiet, approval: async () => false });
    this.pinging = done.then((result) => {
      if (result.ok) { state.cache = { ...state.cache, at: Date.now() }; p.save(); } else this.warm = null;
      this.pinging = null;
      this.changed();
    });
  }


  search(query) {
    this.refreshChats();
    const names = new Map(listProjects(this.chats).map((x) => [x.id, this.names[x.id] ?? x.name]));
    return searchChats(this.chatDir, this.chats.filter((c) => !this.hidden.has(c.projectId)), query).map(({ folder, ...hit }) => ({ ...hit, project: names.get(hit.projectId) ?? '' }));
  }

  screen() { return this.claude?.session.screen ?? ''; }
  typeInTerminal(data) { this.claude?.session.write(data); }
  resizeTerminal(cols, rows) { this.claude?.session.resize(cols, rows); }

  claudeBackground(mine, running) {
    if (this.claude?.mine !== mine) return;
    if (running === null) return this.dropBackground();
    if (running.length) this.background = { since: this.background?.since ?? Date.now(), labels: running.slice(0, 5), step: null };
    else {
      if (!this.background) return;
      this.background = null;
      this.tasks = this.tasks.map((t) => (t.status === 'background' ? { ...t, status: 'done', endedAt: Date.now() } : t));
    }
    this.changed();
  }

  // A reply Claude sent by itself. During another reply it waits, so that one is not marked as having seen it.
  claudeLate(mine, account, text) {
    if (this.claude?.mine !== mine) return;
    const p = this.project;
    const post = () => {
      if (this.project !== p) return;
      this.say(p, 'claude', text, { account });
      this.late += 1;
      this.unseen = 'done';
      p.save();
      this.changed();
    };
    if (this.run) this.lateWaiting.push(post); else post();
  }

  claudeLateStep(mine, step) {
    if (this.claude?.mine !== mine || !this.background) return;
    this.background = { ...this.background, step: String(step).slice(0, 80) };
    this.changed();
  }

  claudeLateAttention(mine) {
    if (this.claude?.mine !== mine) return;
    this.attention += 1; // shows the terminal
    this.changed();
  }

  // The jobs belong to Claude's window, so closing it ends them. Say so rather than let them vanish.
  dropBackground() {
    if (!this.background) return;
    this.background = null;
    if (!this.project) return;
    this.add('app', 'Latte’s background work was stopped, because Latte’s window closed.', { share: 'Claude’s background work was stopped before it reported back.' });
    this.project.save();
    this.changed();
  }

  stopBackground() {
    if (this.run) throw new Error('Stop the current run first.');
    return this.closeClaude();
  }

  // Adds what an AI said, after taking out any board changes it asked for.
  say(p, agent, t, extra) {
    const { text: said, changes: asked } = takeBoardBlocks(t);
    const note = cleanCheckin(asked.findLast((c) => c?.checkin)?.checkin);
    if (note) this.writeCheckin(p.key, { ...note, at: Date.now() });
    const changes = asked.filter((c) => !c?.checkin);
    if (said) this.add(agent, said, extra);
    if (changes.length) {
      const name = CHARACTER[agent];
      const lines = this.changeBoard(p.key, changes);
      this.add('app', lines.length ? `${name} updated the board.\n${lines.join('\n')}` : `${name} asked for board changes that were already there.`);
    }
  }

  closeClaude() {
    this.closes += 1;
    this.dropBackground();
    const open = this.claude;
    this.claude = null;
    this.usage = null;
    this.helpers = [];
    // A helper still running goes away with its session.
    this.tasks = this.tasks.map((t) => (t.from === 'helper agent' && t.status === 'working' ? { ...t, status: 'unknown', endedAt: Date.now() } : t));
    return open?.session.close();
  }

  show(folder, key, id) {
    this.closeClaude();
    this.warm = null;
    this.edits = [];
    this.tasks = [];
    const fresh = !existsSync(chatPath(this.chatDir, id));
    const { chat, save } = loadChat(this.chatDir, id, folder);
    if (fresh) { applyDefaults(chat, this.defaults); this.applyProjectSettings(chat, key); }
    this.project = { folder, key, id, chat, save };
    this.switching = null;
    this.activity = []; this.activityDropped = 0;
    this.error = null;
    this.draft = null;
  }

  refreshChats() { this.chats = listChats(this.chatDir); }

  // Takes a project out of Brewhouse. Its folder is never touched. Its chats are kept unless you asked for them
  // to go too, and its board is always kept. The workspace closes the project first.
  forgetProject(id, withChats) {
    this.refreshChats();
    const mine = this.chats.filter((c) => c.projectId === id);
    if (withChats) {
      for (const chat of mine) {
        unlinkSync(chatPath(this.chatDir, chat.id));
        rmSync(this.imageDir(chat.id), { recursive: true, force: true });
        this.queued.delete(chat.id);
        this.later.delete(chat.id);
      }
      this.hidden.delete(id);
    } else if (mine.length) this.hidden.add(id);
    writeJson(this.hiddenPath, [...this.hidden]);
    this.refreshChats();
    this.changed();
  }

  openProject(projectId) {
    const entry = this.chats.find((c) => c.projectId === projectId);
    if (!entry) return;
    if (entry.missing) throw new Error(`This project's folder was not found: ${entry.folder}`);
    this.openFolder(entry.folder);
  }

  closeProject() {
    if (this.run) throw new Error('Stop the current run first.');
    this.closeClaude();
    this.warm = null;
    this.edits = [];
    this.project = null;
    this.switching = null;
    this.activity = []; this.activityDropped = 0;
    this.error = null;
    this.draft = null;
    this.refreshChats();
    this.changed();
  }

  openChat(id) {
    if (this.run) throw new Error('Stop the current run first.');
    const entry = this.chats.find((c) => c.id === id);
    if (!isChatId(id) || !entry || !this.project || entry.projectId !== hashKey(this.project.key)) return;
    this.show(this.project.folder, this.project.key, id);
    this.refreshChats();
    this.changed();
  }

  // Another chat in the open project: its own history and AI sessions, the same files and trust.
  newChat() {
    if (this.run) throw new Error('Stop the current run first.');
    const p = this.project;
    if (!p || (p.chat.messages.length === 0 && !p.chat.notes?.text)) return;
    const accounts = AGENTS.map((a) => [a, accountOf(p.chat, a)]);
    const picked = AGENTS.map((a) => [a, p.chat.agents[a].model, p.chat.agents[a].effort]);
    this.show(p.folder, p.key, randomUUID().replaceAll('-', ''));
    for (const [a, id] of accounts) this.project.chat.agents[a].profile = id;
    for (const [a, model, effort] of picked) {
      if (model && model !== 'default') this.project.chat.agents[a].model = model;
      if (effort && effort !== 'default') this.project.chat.agents[a].effort = effort;
    }
    applyDefaults(this.project.chat, this.defaults); // what you chose wins over the last chat
    this.applyProjectSettings(this.project.chat, p.key); // and what you chose for this project over that
    this.project.chat.trusted = p.chat.trusted;
    this.project.save();
    this.refreshChats();
    this.changed();
  }

  // Changes only the sidebar details of a chat. The open chat is changed in memory too, so a later save keeps it.
  editChat(id, change) {
    if (!isChatId(id) || !this.chats.some((c) => c.id === id)) return;
    if (this.project?.id === id) {
      change(this.project.chat);
      this.project.save();
    } else {
      const chat = readJson(chatPath(this.chatDir, id), null);
      change(chat);
      writeJson(chatPath(this.chatDir, id), chat);
    }
    this.refreshChats();
    this.changed();
  }
  // Hidden from the list, nothing removed.
  archiveChat(id, archived) {
    if (this.run) throw new Error('Stop the current run first.');
    this.editChat(id, (chat) => { chat.archived = archived === true; });
    if (archived === true && this.project?.id === id) this.leaveChat();
  }

  // Removes the chat and its pictures for good. The AI apps keep their own session records.
  deleteChat(id) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!isChatId(id) || !this.chats.some((c) => c.id === id)) return;
    const trusted = this.project?.chat.trusted;
    const open = this.project?.id === id;
    unlinkSync(chatPath(this.chatDir, id));
    rmSync(this.imageDir(id), { recursive: true, force: true });
    this.queued.delete(id);
    this.later.delete(id);
    this.refreshChats();
    if (open) this.leaveChat(trusted);
    else this.changed();
  }

  // The open chat went away: show the next one in this project, or a new one.
  leaveChat(trusted = this.project.chat.trusted) {
    const { folder, key, id } = this.project;
    const next = this.chats.find((c) => c.projectId === hashKey(key) && c.id !== id && !c.archived);
    this.show(folder, key, next?.id ?? randomUUID().replaceAll('-', ''));
    if (!next) {
      this.project.chat.trusted = trusted === true;
      this.project.save();
    }
    this.refreshChats();
    this.changed();
  }

  pinChat(id, pinned) { this.editChat(id, (chat) => { chat.pinned = pinned === true; }); }
  // An empty name goes back to the automatic one.
  // An empty name goes back to the folder's own name.
  renameProject(id, name) {
    if (typeof id !== 'string' || !listProjects(this.chats).some((x) => x.id === id)) return;
    const clean = String(name ?? '').trim().slice(0, 60);
    if (clean) this.names[id] = clean;
    else delete this.names[id];
    writeJson(this.namesPath, this.names);
    this.changed();
  }

  pictureOf(id) {
    const file = this.pictures[id];
    return file && existsSync(join(this.pictureDir, file)) ? pathToFileURL(join(this.pictureDir, file)).href : null;
  }

  // Each change gets a new file name, so the window never shows an old copy.
  setProjectPicture(id, data) {
    if (typeof id !== 'string' || !listProjects(this.chats).some((x) => x.id === id)) return;
    const old = this.pictures[id];
    if (data == null) delete this.pictures[id];
    else {
      if (!(data instanceof Uint8Array) || !data.length || data.length > 5 * 1024 * 1024) throw new Error('A project picture can be up to 5 MB.');
      const bytes = Buffer.from(data);
      const ext = kind(bytes);
      if (!ext) throw new Error('Only PNG, JPEG, GIF and WebP pictures can be used.');
      mkdirSync(this.pictureDir, { recursive: true });
      const file = `${id}-${randomUUID().slice(0, 8)}.${ext}`;
      writeFileSync(join(this.pictureDir, file), bytes);
      this.pictures[id] = file;
    }
    writeJson(this.picturesPath, this.pictures);
    if (old && old !== this.pictures[id]) rmSync(join(this.pictureDir, old), { force: true });
    this.changed();
  }

  renameChat(id, title) {
    if (typeof title !== 'string') return;
    this.editChat(id, (chat) => { chat.title = title.trim().slice(0, 80); });
  }

  trust() {
    const p = this.project;
    p.chat.trusted = true;
    p.save();
    this.refreshChats();
    for (const c of this.chats.filter((x) => x.projectId === hashKey(p.key) && x.id !== p.id && !x.trusted)) {
      const chat = readJson(chatPath(this.chatDir, c.id), null);
      chat.trusted = true;
      writeJson(chatPath(this.chatDir, c.id), chat);
    }
    this.refreshChats();
    this.changed();
  }

  freshSession(agent) {
    if (this.run || !this.project || !AGENTS.includes(agent)) return;
    if (agent === 'claude') this.closeClaude();
    const { model: picked, effort } = this.project.chat.agents[agent];
    this.project.chat.agents[agent] = sessionFor(this.project.chat, agent, accountOf(this.project.chat, agent));
    if (picked && picked !== 'default') this.project.chat.agents[agent].model = picked;
    if (effort && effort !== 'default') this.project.chat.agents[agent].effort = effort;
    this.add('app', `Started a fresh ${agent} session. It will be sent recent chat messages with your next message.`);
    this.project.save();
    this.changed();
  }


  // Read only for a trusted folder, because Git follows the folder's own settings.
  async changes() {
    const p = this.project;
    if (!p) return { error: 'No folder is open.' };
    if (!p.chat.trusted) return { error: 'Trust this folder first.' };
    return projectChanges(p.folder);
  }

  saveNotes(chatId, text) {
    if (this.run) throw new Error('Stop the current run first.');
    const p = this.project;
    if (!p || p.id !== chatId || typeof text !== 'string') return;
    const clean = text.replace(/\r\n/g, '\n').trim();
    if (clean.length > NOTES_LIMIT) throw new Error(`Notes can be up to ${NOTES_LIMIT} characters.`);
    this.error = null; // the Notes window stays open only if saving fails
    if (clean === (p.chat.notes?.text ?? '')) return;
    p.chat.notes = { text: clean, version: (p.chat.notes?.version ?? 0) + 1, at: new Date().toISOString() };
    p.save();
    this.switching = null;
    this.refreshChats();
    this.changed();
  }


  // Only for locks with no run in this app. The window must get two confirmations first.
  manualUnlock() {
    if (this.run || !this.project) throw new Error('A run is active.');
    const lock = this.locks.find(this.project.key);
    if (!lock) return;
    this.locks.release(lock.key);
    this.add('app', 'Folder unlocked by you. Check for leftover processes and changed files.',
      { share: 'The user manually unlocked this folder. This does not show that old processes stopped.' });
    this.project.save();
    this.changed();
  }

  add(from, text, extra = {}) {
    this.project.chat.messages.push({ from, text, at: new Date().toISOString(), ...extra });
  }

  answer(id, allow, where = '') {
    const i = this.approvals.findIndex((a) => a.id === id);
    if (i < 0) return;
    const [a] = this.approvals.splice(i, 1);
    // RelayDesk keeps its own record of decisions; the AI's account of them is not relied on.
    const request = a.detail.length > 400 ? a.detail.slice(0, 400) + ' [cut short]' : a.detail;
    this.add('app', `${allow ? 'You approved' : 'You denied'}${where}: ${a.title}\n${a.detail.slice(0, 1500)}`, {
      share: `The user ${allow ? 'approved' : 'denied'} this request (${a.title}): ${JSON.stringify(request)}.` +
        (allow ? ' Approval does not show that it ran or finished.' : ''),
    });
    this.project.save();
    a.resolve(allow);
    this.flush(); // a message held back during the question can go now
    this.changed();
  }

  queuedState() {
    const q = this.project && this.queued.get(this.project.id);
    return q ? { agent: q.agent, text: q.text, now: q.now, held: q.held } : null;
  }

  // One message can wait while an AI works. Queuing again adds to it.
  queue(agent, text) {
    if (!this.run) return this.send(agent, text);
    if (typeof text === 'string') text = capitalNames(text);
    if (!this.project || !AGENTS.includes(agent) || typeof text !== 'string' || !text.trim()) return;
    const q = this.queued.get(this.project.id);
    const joined = q ? `${q.text}\n\n${text}` : text;
    if (joined.length > 100000) throw new Error('The queued message is too long.');
    if (q?.sending) this.run.handle?.unsteer?.();
    // It waits for the AI running now, unless it starts by naming another.
    const to = addressed(text) ?? q?.agent ?? this.run.agent;
    this.queued.set(this.project.id, { agent: to, text: joined, now: q?.now ?? false, sending: false, held: false });
    this.flush();
    this.changed();
  }

  // Takes the queued message back. The window puts it in the box if you are editing it.
  unqueue() {
    const q = this.project && this.queued.get(this.project.id);
    if (!q) return;
    if (q.sending) {
      if (!this.run?.handle?.unsteer) throw new Error('That message is already on its way.');
      this.run.handle.unsteer();
    }
    this.queued.delete(this.project.id);
    this.changed();
  }

  sendQueuedNow() {
    const q = this.project && this.queued.get(this.project.id);
    if (!q) return;
    if (!this.run) return this.sendQueued(this.project.id);
    if (q.agent !== this.run.agent) {
      this.error = `${CHARACTER[q.agent]} gets it when this reply finishes.`;
      return this.changed();
    }
    if (this.run.handle && !this.run.handle.steer) {
      this.error = "Gemini can't take a message in the middle of a reply. It will send after this one.";
      return this.changed();
    }
    q.now = true;
    this.flush();
    this.changed();
  }

  // Sends a waiting message as a normal one. It is kept if it cannot be sent.
  async sendQueued(chatId) {
    const q = this.queued.get(chatId);
    if (!q || this.run || this.project?.id !== chatId) return;
    this.queued.delete(chatId);
    try { await this.send(q.agent, q.text); }
    catch (e) {
      this.queued.set(chatId, { ...q, now: false, held: true });
      throw e;
    }
  }

  // Schedules "continue" for when the limit in that record resets.
  sendLater(index) {
    const limit = this.project?.chat.messages[index]?.limit;
    if (!limit) return;
    if (!(limit.resets * 1000 > Date.now())) throw new Error('That limit has already reset. Send a message to continue.');
    // Half a minute after, so that the two clocks need not agree exactly.
    this.later.set(this.project.id, { agent: limit.agent, text: CONTINUE, at: limit.resets + 30 });
    this.changed();
  }

  editLater(text) {
    const l = this.project && this.later.get(this.project.id);
    if (!l || typeof text !== 'string' || !text.trim() || text.length > 100000) return;
    this.later.set(this.project.id, { ...l, text: capitalNames(text) });
    this.changed();
  }

  cancelLater() {
    if (this.project && this.later.delete(this.project.id)) this.changed();
  }

  // It is kept, to wait for you, if it cannot be sent.
  async sendLaterNow() {
    const id = this.project?.id;
    const l = id && this.later.get(id);
    if (!l) return;
    if (this.run) throw new Error('Wait for this reply to finish first.');
    this.later.delete(id);
    try { await this.send(l.agent, l.text); }
    catch (e) {
      this.later.set(id, { agent: l.agent, text: l.text, at: null });
      this.changed();
      throw e;
    }
  }

  // Which limit stopped a run and when it resets, as far as the app says. The account is asked if the last figures
  // do not show one used up, and what is not known by then stays unknown.
  async limitOf(agent, account) {
    const known = () => usedUp(usageLimits(agent, this.limits[account], this.checks[`${agent}:${account}`]));
    if (!known()) {
      let timer = null;
      await Promise.race([this.checkAccount(agent, account).catch(() => {}), new Promise((r) => { timer = setTimeout(r, 20000); })]);
      clearTimeout(timer);
    }
    return { agent, label: known()?.label ?? null, resets: known()?.resets ?? null };
  }

  // Slips the queued message into the running reply, once nothing is waiting for your answer.
  flush() {
    const run = this.run;
    const p = this.project;
    const q = p && this.queued.get(p.id);
    if (!q?.now || q.sending || q.agent !== run?.agent || !run.handle?.steer || run.stopping || this.approvals.length) return;
    const full = expandSaved(this.saved, q.text);
    if (run.agent === 'claude' && full.length > CLAUDE_STEER_LIMIT) {
      q.now = false;
      this.error = 'That message is too long to slip in. It will send after the reply.';
      return;
    }
    q.sending = true;
    run.handle.steer(full, (delivered) => {
      if (this.queued.get(p.id) !== q) return;
      q.sending = false;
      if (delivered) {
        this.queued.delete(p.id);
        this.add('user', q.text, { to: q.agent, account: run.account, ...(full !== q.text && { full }) });
        p.save();
      } else q.now = false;
      this.changed();
    });
  }

  stop() {
    if (!this.run || this.run.stopping) return;
    this.run.stopping = true;
    for (const a of this.approvals.splice(0)) a.resolve(false);
    this.run.handle?.stop();
    this.changed();
  }

  // Resolves when the run is completely over.
  // relay: this AI was tagged after another, in a message that is already in the chat at relay.at.
  async send(agent, text, images = [], relay = null) {
    const tagged = relay ? [agent, ...relay.rest] : addressedAll(text);
    agent = tagged[0] ?? agent;
    const rest = tagged.slice(1);
    let at = relay?.at ?? null;
    if (typeof text === 'string') text = capitalNames(text);
    const p = this.project;
    if (!p || !p.chat.trusted) throw new Error('Open and trust a folder first.');
    if (this.run) throw new Error('A run is already active.');
    const attached = readAttachments(images);
    if (attached.length && typeof text === 'string' && !text.trim()) text = attached.every((a) => a.picture) ? 'See the attached picture.' : 'See the attached file.';
    if (!AGENTS.includes(agent) || typeof text !== 'string' || !text.trim() || text.length > 100000) throw new Error('Invalid message.');
    const profile = this.profiles.get(agent, accountOf(p.chat, agent));
    const accountEnv = this.profiles.env(agent, profile.id);
    const account = `${profile.name}, ${profile.label}`;
    const launch = (command, cwd) => this.launch(command, cwd, accountEnv);
    this.switching = null;
    const runId = randomUUID();
    this.locks.acquire(p.key, { runId, agent, folder: p.folder }); // saved before any launch
    const run = this.run = { agent, account, stopping: false, handle: null, startedAt: Date.now(), text };
    this.activity = []; this.activityDropped = 0;
    if (agent === 'claude') this.edits = [];
    this.error = null;
    this.draft = null;
    const task = this.addTask(agent, text);
    const jobs = new Map(); // Claude's tool call id to the Mocha task it started
    this.changed();
    const state = p.chat.agents[agent];
    let jobEmpty = true; // stays true only if every launched job reports empty
    let delivered = false;
    let closes = this.closes;
    try {
      if (agent === 'claude') {
        const problem = await claudeLogin((c, d) => {
          const h = launch(c, d);
          run.handle = h;
          h.closed.then((r) => { if (!r.jobEmpty) jobEmpty = false; });
          return h;
        }, p.folder);
        if (!jobEmpty) throw new Error('The login check did not end cleanly. ' + (problem ?? ''));
        if (run.stopping) { this.draft = { id: runId, text }; return; }
        if (problem) throw new Error(problem);
      }
      const imageDir = this.imageDir(p.id);
      const saved = saveAttachments(imageDir, attached); // also makes the folder Claude is given
      const full = expandSaved(this.saved, text); // a /name is sent as the saved message it stands for
      if (!relay) {
        at = p.chat.messages.length;
        this.add('user', text, { to: agent, account, ...(full !== text && { full }), ...(saved.images.length ? { images: saved.images } : {}), ...(saved.files.length ? { files: saved.files } : {}) });
      }
      run.shown = true; // your message is in the chat now
      const note = this.checkinOf(p.key);
      if (note) this.writeCheckin(p.key, { ...note, sent: Date.now() });
      const cards = this.boardOf(p.key);
      const board = { stamp: boardStamp(cards), text: boardPrompt(cards) };
      const prompt = buildPrompt(p.chat, agent, imageDir, this.sentPreferences(), board, at);
      const unsent = unsentImages(p.chat, agent, imageDir);
      const notesVersion = p.chat.notes?.version;
      const prefsVersion = this.prefs?.version;
      const effort = state.effort && state.effort !== 'default' ? state.effort : null;
      // Saved before sending. If the app dies now, delivery is treated as unknown.
      p.chat.pending = { agent, end: p.chat.messages.length };
      p.save();
      this.refreshChats();
      this.changed();
      const on = {
        used: (info) => this.noteUsed(agent, info),
        session: (id) => { if (state.sessionId !== id) { state.sessionId = id; p.save(); } },
        text: (t, model) => {
          run.asking = false;
          this.activity = this.activity.filter((a) => a.text !== 'Starting Claude.'); // it has clearly started
          this.say(p, agent, t, { account, ...(effort ? { effort } : {}), ...(typeof model === 'string' && model ? { model: model.slice(0, 60) } : {}) });
          p.save();
          this.changed();
        },
        // An entry with a key is a requested action; its outcome arrives later.
        activity: (t, key, plain) => {
          run.asking = false;
          // Only the last 30 steps are kept, but the count goes on: activityDropped is how many have scrolled off.
          const all = [...this.activity, { text: t.slice(0, 400), plain: plain?.slice(0, 80), key: key ?? null, status: key ? 'waiting' : null }];
          this.activityDropped += all.slice(0, Math.max(0, all.length - 30)).filter((a) => a.text !== 'Starting Claude.').length; // that one is not a step
          this.activity = all.slice(-30);
          // Codex steps arrive without a plain form; its commands are not shown on the card either.
          if (key) this.updateTask(task, (was) => ({ steps: was.steps + 1, now: plain ?? 'working' }));
          this.changed();
        },
        attention: () => {
          this.attention += 1;
          run.asking = true; // until Claude is heard from again
          this.activity = [...this.activity, { text: 'Claude may be waiting for you. Check its terminal.', key: null, status: null }];
          this.changed();
        },
        edit: (edit) => { this.edits = [...this.edits, edit].slice(-50); this.changed(); },
        tokens: (n) => { this.updateTask(task, { tokens: n }); this.changed(); },
        codexTask: (key, title, background, label) => {
          jobs.set(key, { id: this.addTask(label ? 'claude' : 'codex', title || 'Job from Latte', { from: 'asked by Latte', ...(label ? { label } : {}) }), background });
          this.changed();
        },
        outcome: (key, status) => {
          const job = jobs.get(key);
          // A background command returns at once, so its result is not known here.
          if (job) this.updateTask(job.id, { status: status !== 'finished' ? 'failed' : job.background ? 'background' : 'done', endedAt: Date.now() });
          this.activity = this.activity.map((a) => (key && a.key === key ? { ...a, status } : a));
          this.changed();
        },
        approval: (request) => new Promise((resolve) => {
          if (run.stopping || this.run !== run) return resolve(false);
          this.approvals.push({ id: randomUUID(), resolve, ...request });
          this.changed();
        }),
      };
      jobEmpty = false; // unknown until this job reports back
      let handle;
      if (agent === 'claude') {
        await this.pinging; // a keep-warm request is answered first
        // The window stays open between messages. A different account, model or effort needs a new one.
        const key = JSON.stringify([profile.id, state.model ?? null, state.effort ?? null]);
        let closedEmpty = true;
        if (closes === this.closes && (this.claude?.key !== key || !this.claude.session.alive)) {
          const closing = this.closeClaude();
          closes = this.closes; // this close is our own
          await closing;
          let pluginDirs = [];
          if (this.plugins.length) {
            const found = await this.findPlugins(accountEnv, p.folder);
            pluginDirs = found.filter((x) => this.plugins.includes(x.id)).map((x) => x.path);
          }
          const mine = {}; // so a window that has been replaced is not listened to
          const session = closes !== this.closes ? null : await openClaude({ onBackground: (running) => this.claudeBackground(mine, running), onLate: (t) => this.claudeLate(mine, account, t),
            onLateStep: (step) => this.claudeLateStep(mine, step), onLateAttention: () => this.claudeLateAttention(mine), pluginDirs, browser: p.chat.browser === true ? this.browserPages?.begin(p.id) : null, launchTerminal: this.launchTerminal, cwd: p.folder, accountEnv, sessionId: state.sessionId, model: state.model, effort: state.effort, imageDir, wait: this.claudeWait, onScreen: this.onScreen, helpers: p.chat.helpers === true, auto: p.chat.auto === true,
            onStatus: (data) => this.claudeStatus(profile.id, data), onHelper: (helper) => this.claudeHelper(helper) });
          if (session && closes === this.closes) {
            this.claude = { key, session, mine };
            on.activity('Starting Claude.');
          } else if (session) closedEmpty = (await session.close()).jobEmpty;
        }
        // Closed while this was waiting: nothing would be left to shut a new session down, so nothing is sent.
        handle = closes === this.closes ? this.claude.session.send(prompt, on)
          : { stop() {}, done: Promise.resolve({ ok: false, sent: false, jobEmpty: closedEmpty, error: 'Claude was closed before the message was sent.' }) };
      } else if (agent === 'agy') {
        writeJson(this.agySettings, AGY_SETTINGS); // written fresh, so it is always the read-only one
        handle = startAgy({ launch, cwd: p.folder, prompt, sessionId: state.sessionId, model: state.model, settings: this.agySettings, imageDir: existsSync(imageDir) ? imageDir : null, on });
      } else {
        handle = await startCodex({ launch, cwd: p.folder, prompt, images: unsent, sessionId: state.sessionId, model: state.model, effort: state.effort, on });
      }
      run.handle = handle;
      if (run.stopping) handle.stop();
      this.flush();
      const result = await handle.done;
      jobEmpty = result.jobEmpty;
      // The cache was just used. Its size and model price the next cold send.
      if (agent === 'claude' && result.sent !== false) state.cache = { at: Date.now(), tokens: this.usage?.contextTokens ?? null, model: this.usage?.model ?? null };
      if (result.ok && !run.stopping) {
        delivered = true;
        state.checkpoint = p.chat.messages.length;
        if (notesVersion) state.notesVersion = notesVersion; // only after confirmed delivery
        if (prefsVersion) state.prefsVersion = prefsVersion;
        state.boardSent = board.stamp;
        if (!(p.chat.messages[at].full ?? p.chat.messages[at].text).startsWith('/')) state.introduced = true;
        state.notice = false;
        p.chat.pending = null;
      } else if (result.sent === false) {
        // The prompt was never sent, so the checkpoint does not move.
        p.chat.pending = null;
        if (!relay) {
          p.chat.messages[at].notSent = true;
          this.draft = { id: runId, text };
        }
        this.add('app', run.stopping ? `Stopped before the message was sent${relay ? ` to ${CHARACTER[agent]}` : ''}.` : `Not sent${relay ? ` to ${CHARACTER[agent]}` : ''}: ${result.error}`);
      } else {
        const name = AI[agent];
        const limit = !run.stopping && isLimitError(result.error) ? await this.limitOf(agent, profile.id) : null;
        this.add('app', run.stopping
          ? 'You stopped this run. The result of its last action is unknown.'
          : limit ? `${CHARACTER[agent]} reached a usage limit. The reply stopped partway.` : `The run did not finish: ${result.error}`, {
          ...(limit ? { limit } : {}),
          share: run.stopping
            ? `The user stopped ${name}'s run. The result of its last action is unknown.`
            : `${name}'s run did not finish. The result of its last action is unknown.`,
        });
      }
    } catch (e) {
      this.error = e.message;
      if (!relay && (!p.chat.messages.length || !p.chat.pending)) this.draft = { id: runId, text };
    } finally {
      if (p.chat.pending && !delivered) markUnknown(p.chat);
      for (const a of this.approvals.splice(0)) a.resolve(false);
      // No outcome was reported for these, so none is claimed.
      this.activity = this.activity.map((a) => (a.status === 'waiting' ? { ...a, status: 'unknown' } : a));
      try {
        p.save();
        if (jobEmpty) this.locks.release(p.key);
        else this.locks.update(p.key, { state: 'uncertain' });
      } catch (e) { this.error = 'Could not save: ' + e.message; }
      this.updateTask(task, { status: delivered ? 'done' : run.stopping ? 'stopped' : 'failed', endedAt: Date.now() });
      for (const job of jobs.values()) this.updateTask(job.id, (t) => (t.status === 'working' ? { status: 'unknown', endedAt: Date.now() } : {}));
      this.run = null;
      this.unseen = delivered ? 'done' : 'failed';
      for (const post of this.lateWaiting.splice(0)) post();
      // A queued message follows a finished reply. After a stop or a problem it waits for you.
      const q = this.queued.get(p.id);
      const clean = delivered && jobEmpty;
      const next = q && clean;
      if (q) Object.assign(q, { now: false, sending: false, held: !next });
      // The next AI tagged in the message answers now. After a stop or a problem, it is not asked.
      const handOn = rest.length && clean && !run.stopping && this.project?.id === p.id;
      if (rest.length && !handOn && run.shown) {
        this.add('app', `${rest.map((a) => CHARACTER[a]).join(' and ')} ${rest.length > 1 ? 'were' : 'was'} not asked, because ${CHARACTER[agent]}’s reply did not finish.`);
        try { p.save(); } catch (e) { this.error = 'Could not save: ' + e.message; }
      }
      this.refreshChats();
      this.changed();
      if (handOn) await this.send(rest[0], text, [], { at, rest: rest.slice(1) }).catch((e) => { this.error = e.message; this.changed(); });
      else if (next) await this.sendQueued(p.id).catch((e) => { this.error = e.message; this.changed(); });
    }
  }
}

Object.assign(Controller.prototype, boardMethods, settingsMethods, accountMethods);
