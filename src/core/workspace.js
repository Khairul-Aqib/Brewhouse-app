import { mkdirSync } from 'node:fs';
// Several projects at once. Each open project has its own Controller, so a run carries on after you switch
// away. One of them is "active": the project the window shows. Settings and folder locks are shared by all.
import { Controller } from './controller.js';
import { IMAGE_LIMIT } from './attachLimit.js';
import { basename, join } from 'node:path';
import { folderKey, hashKey, readJson } from './files.js';
import { listChats, listProjects, chatPath, isChatId } from './chatList.js';
import { AGENTS, accountOf } from './chat.js';
import { readAttachments } from './images.js';
import { stepWords } from './stepWords.js';
import { checkinDue } from './checkin.js';
import { arrange } from './rail.js';
import { videosIn } from './videos.js';
import { usageLimits, resetText } from './limits.js';
import { gitInfo, gitSet } from './github.js';

// A picture on a line of its own with a drive letter path, as the window on the PC shows them.
const LOCAL_PICTURE = /^\s*(?:!\[[^\]\n]*\]\((?:<([A-Za-z]:[\\/][^<>:\n]+\.(?:png|jpe?g|gif|webp))>|([A-Za-z]:[\\/][^():\n]+\.(?:png|jpe?g|gif|webp)))\)|<img\s+src="([A-Za-z]:[\\/][^"<>:\n]+\.(?:png|jpe?g|gif|webp))"[^<>\n]*>)\s*$/i;
export function replyPictures(text) {
  const found = [];
  let code = false;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*```/.test(line)) code = !code;
    const m = !code && LOCAL_PICTURE.exec(line);
    if (m) found.push(m[1] ?? m[2] ?? m[3]);
  }
  return found;
}
const fileName = (saved) => saved.replace(/^[0-9a-f]{8}-/, ''); // without its random start
const SHOWN = 20000; // the longest request a phone is shown
const LATE = 10 * 60 * 1000; // a scheduled message this overdue, as after sleep, waits for you instead
const hidePaths = (text) => text.replace(/[A-Za-z]:\\[^\n]*/g, 'a folder on your PC');
const idOf = (c) => (c.project ? hashKey(c.project.key) : null);
// A project that must be kept alive when you leave it.
const busy = (c) => Boolean(c.run || c.pinging || c.warm || c.background || c.queued.size);
const statusOf = (c) => (c.approvals.length || c.run?.asking ? 'needs' : c.run || c.background ? 'working' : c.unseen);

export class Workspace {
  constructor({ notify = () => {}, onScreen = () => {}, onAlert = () => {}, phone = null, ...options }) {
    Object.assign(this, { options, notify, onScreen, onAlert, phone });
    this.before = new WeakMap(); // each project as it was at the last change
    this.shared = {};
    this.others = []; // projects you are not looking at
    this.active = this.make();
    this.clock = setInterval(() => this.sendDue(), 15000);
    this.clock.unref();
  }

  // Sends the messages scheduled for a limit's reset.
  sendDue(now = Date.now()) {
    for (const [chatId, l] of [...(this.shared.later ?? [])]) {
      if (!l.at || l.at * 1000 > now) continue;
      const wait = (why) => {
        this.shared.later.set(chatId, { agent: l.agent, text: l.text, at: null });
        if (why) this.active.error = why;
        this.active.changed();
      };
      const entry = this.phoneChats().find((c) => c.id === chatId);
      if (!entry || (!l.busy && now - l.at * 1000 > LATE)) { wait(); continue; }
      const held = this.all().find((c) => idOf(c) === entry.projectId);
      if (held?.run) { l.busy = true; continue; } // tried again once that reply is over
      // The chat on screen is not changed under you.
      if (held && held === this.active && held.project.id !== chatId) { wait(); continue; }
      try {
        const target = this.phoneController(entry.projectId, chatId);
        target.sendLaterNow().catch((e) => { target.error = e.message; target.changed(); });
      } catch (e) { wait(e.message); }
    }
  }

  make() {
    const controller = new Controller({
      ...this.options, shared: this.shared,
      notify: () => this.changed(),
      onScreen: (data) => { if (controller === this.active) this.onScreen(data); },
    });
    return controller;
  }

  all() { return [this.active, ...this.others]; }
  get running() { return this.all().some((c) => c.run); }

  state() {
    this.active.unseen = null; // you are looking at it
    const state = this.active.state();
    const status = new Map(this.all().filter((c) => c.project).map((c) => [idOf(c), statusOf(c)]));
    return { ...state, phone: this.phone?.status() ?? null, projects: state.projects.map((p) => ({ ...p, status: status.get(p.id) ?? null })) };
  }

  // What follows is all a paired phone can do. Ids only: no folder path is sent to it, and it cannot
  // trust a folder, turn on Auto or unlock anything.
  phoneChats() { return listChats(this.active.chatDir).filter((c) => !c.empty && !c.archived && !this.active.hidden.has(c.projectId)); }
  heldChat(chatId) { return this.all().find((c) => c.project?.id === chatId); }

  // Every project, also one nothing was sent in yet. One whose folder is gone is left out.
  phoneFolders() { return listChats(this.active.chatDir).filter((c) => !c.missing && !this.active.hidden.has(c.projectId)); }
  // The picture you gave a project, as its file.
  // A picture attached to a chat, for a browser showing the whole window. The name is checked here, and what is
  // found is only sent if it really is a picture.
  imageFile(chatId, name) {
    if (!/^[\w.-]{1,160}$/.test(name) || name.startsWith('.')) return null;
    return join(this.active.imageDir(chatId), name);
  }

  logo(id) {
    const file = this.active.pictures[id];
    return file ? join(this.active.pictureDir, file) : null;
  }

  // Each project's repository. A folder that was never trusted is named but not looked into.
  gitProjects() {
    const folders = this.phoneFolders();
    return Promise.all(this.home().projects.map(async ({ id, name }) => {
      const all = folders.filter((c) => c.projectId === id);
      return { id, name, info: all.some((c) => c.trusted) ? await gitInfo(all[0].folder) : null };
    }));
  }

  async gitChange(id, fields, accounts) {
    const all = this.phoneFolders().filter((c) => c.projectId === id);
    if (!all.some((c) => c.trusted)) throw new Error('Trust that folder first.');
    await gitSet(all[0].folder, fields, accounts);
    this.repos?.delete(id);
  }

  // The same for the phone's project screen: names and counts only. Kept for a moment, as the phone asks often.
  async repoLine(id) {
    this.repos ??= new Map();
    const kept = this.repos.get(id);
    if (kept && Date.now() - kept.at < 15000) return kept.line;
    const all = this.phoneFolders().filter((c) => c.projectId === id);
    const info = all.some((c) => c.trusted) ? await gitInfo(all[0].folder) : null;
    const line = info?.git ? { repo: info.repo, branch: info.branch, changes: info.changes, ahead: info.ahead, account: info.account } : null;
    this.repos.set(id, { at: Date.now(), line });
    return line;
  }

  // In the order of the rail on the PC: what you arranged first, then the rest by name.
  home() {
    const held = new Map(this.all().filter((c) => c.project).map((c) => [idOf(c), c]));
    const written = new Map(listProjects(this.phoneChats()).map((p) => [p.id, p]));
    const all = listProjects(this.phoneFolders()).map((p) => ({ ...p, name: this.active.names[p.id] ?? p.name })).sort((a, b) => a.name.localeCompare(b.name));
    const found = new Map(all.map((p) => [p.id, p]));
    const items = arrange(this.active.rail, [...found.keys()]);
    const order = items.flatMap((item) => (typeof item === 'string' ? [item] : item.projects));
    const groups = new Map(items.filter((item) => typeof item !== 'string').flatMap((item) => item.projects.map((id) => [id, item.name || 'Group'])));
    return {
      // How much each AI has used, on the accounts of the chat open on the PC.
      usage: this.usageOf(this.active.project?.chat ?? { agents: Object.fromEntries(AGENTS.map((agent) => [agent, {}])) }),
      projects: order.map((id) => {
        const c = held.get(id);
        const last = written.get(id);
        // The version changes with the picture, so the phone does not keep showing an old one.
        const logo = this.active.pictures[id]?.slice(-12) ?? null;
        const status = (c && statusOf(c)) || null;
        // With something to see, the chat it is in, so the phone can go straight there.
        return { id, name: found.get(id).name, logo, status, chat: status ? c.project?.id ?? null : null, group: groups.get(id) ?? null, agent: c?.run?.agent ?? last?.lastAgent ?? null, updatedAt: last?.updatedAt ?? '' };
      }),
    };
  }

  project(id) {
    const all = this.phoneFolders().filter((c) => c.projectId === id);
    if (!all.length) return null;
    const chats = this.phoneChats().filter((c) => c.projectId === id);
    return { name: this.active.names[id] ?? basename(all[0].folder), first: this.active.defaults.agent, trusted: all.some((c) => c.trusted), saved: this.active.saved, chats: chats.map((c) => ({ id: c.id, title: c.title, lastAgent: c.lastAgent, updatedAt: c.updatedAt })), board: this.phoneCards(all[0].folder) };
  }

  // The project's board, with only the newest completed cards.
  phoneCards(folder) {
    let cards = [];
    try { cards = this.active.boardOf(folderKey(folder)); } catch { /* the folder is not there now */ }
    const done = cards.filter((c) => c.stage === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 30);
    return [...cards.filter((c) => c.stage !== 'done'), ...done].map(({ id, title, note, stage }) => ({ id, title, note, stage }));
  }

  // The "last time" note, only when it is due.
  phoneCheckin(key, folder) {
    let note = null;
    try { note = this.active.checkinOf(key ?? folderKey(folder)); } catch { /* the folder is not there now */ }
    return checkinDue(note) ? { left: note.left, next: note.next, question: note.question, at: note.at } : null;
  }

  phoneDismiss({ project }) {
    const chat = this.phoneFolders().find((c) => c.projectId === project);
    if (!chat) throw new Error('That project is no longer there.');
    const key = folderKey(chat.folder);
    const note = this.active.checkinOf(key);
    if (note) this.active.writeCheckin(key, { ...note, dismissed: true });
    this.active.changed();
    return {};
  }

  // The phone adds a card or moves one. It cannot remove or rewrite one.
  phoneBoard({ project, add, move, stage }) {
    const chat = this.phoneFolders().find((c) => c.projectId === project);
    if (!chat) throw new Error('That project is no longer there.');
    const change = typeof add === 'string' ? { add, stage: 'todo' } : { move: String(move), stage: String(stage) };
    if (!this.active.changeBoard(folderKey(chat.folder), [change]).length) throw new Error('add' in change ? 'That card is already on the board.' : 'That card could not be moved.');
    this.active.changed();
    return {};
  }

  chat(id) {
    if (!isChatId(id)) return null;
    const c = this.heldChat(id); // a new chat has nothing listed yet
    const entry = this.phoneChats().find((x) => x.id === id);
    if (!entry && !c) return null;
    const saved = c ? c.project.chat : readJson(chatPath(this.active.chatDir, id), null);
    const projectId = entry?.projectId ?? idOf(c);
    const asked = c?.approvals[0];
    const queued = c?.queued.get(id);
    const other = this.all().find((x) => x.run && idOf(x) === projectId && x.project.id !== id);
    // A message is saved only once the sign-in is checked, which takes a few seconds. Until then it is shown as sending.
    const sending = c?.run && !c.run.shown ? [{ index: saved.messages.length, from: 'user', text: c.run.text, at: '', pictures: 0, files: [], sending: true }] : [];
    const later = this.active.later.get(id);
    // A limit card's buttons apply while nothing but Brewhouse's own records came after it.
    const live = (n) => !c?.run && !later && saved.messages.slice(n + 1).every((x) => x.from === 'app');
    return {
      later: later ? { agent: later.agent, text: later.text, at: later.at } : null,
      project: this.active.names[projectId] ?? basename(entry?.folder ?? c.project.folder), title: entry?.title ?? 'New chat',
      messages: saved.messages.slice(-200).map((m, i) => ({ index: Math.max(0, saved.messages.length - 200) + i, from: m.from, text: m.text, at: m.at ?? '', pictures: m.images?.length ?? 0, files: (m.files ?? []).map(fileName),
        ...(m.limit && { limit: { agent: m.limit.agent, label: m.limit.label, resets: m.limit.resets, live: live(Math.max(0, saved.messages.length - 200) + i) } }),
        ...(AGENTS.includes(m.from) && { videos: videosIn(m.text, c ? c.project.folder : saved.folder).map(({ name, size }) => ({ name, size })) }) })).concat(sending),
      running: c?.run ? { agent: c.run.agent, startedAt: c.run.startedAt, waiting: statusOf(c) === 'needs', stopping: c.run.stopping } : null,
      // The steps of the reply being written, or of the last one. Paths inside the project are shortened.
      stepsDropped: c?.activityDropped ?? 0, // steps that scrolled off the end of that list
      steps: (c?.activity ?? []).map((a) => ({ words: stepWords(a), text: a.text.split(c.project.folder).join('.'), status: a.status ?? null })),
      // A request too long to show whole can only be answered on the PC.
      approval: asked ? { id: asked.id, title: asked.title, detail: asked.detail.slice(0, SHOWN), cut: asked.detail.length > SHOWN } : null,
      queued: queued ? { text: queued.text, held: queued.held === true } : null,
      trusted: saved.trusted === true, auto: saved.auto === true, busy: Boolean(other), error: c?.error ? hidePaths(c.error) : null,
      lastAgent: saved.messages.findLast((m) => AGENTS.includes(m.from))?.from ?? null,
      usage: this.usageOf(saved),
      checkin: this.phoneCheckin(c?.project.key, entry?.folder),
      saved: this.active.saved,
    };
  }

  // Each AI's usage for the account this chat uses. The accounts are asked when the phone looks and the
  // figures are over ten minutes old; no message is sent. The last figures stay while it asks.
  usageOf(chat) {
    this.asked ??= new Map(); // when each account was last asked
    this.figures ??= new Map();
    return Object.fromEntries(AGENTS.map((agent) => {
      const account = accountOf(chat, agent);
      const slot = `${agent}:${account}`;
      if (Date.now() - (this.asked.get(slot) ?? 0) > 10 * 60 * 1000) {
        this.asked.set(slot, Date.now());
        this.active.checkAccount(agent, account).catch(() => {});
      }
      const now = usageLimits(agent, this.active.limits[account], this.active.checks[slot]);
      if (now.length) this.figures.set(slot, now);
      return [agent, (this.figures.get(slot) ?? []).map(([label, percent, resets]) => [label, percent, resetText(resets)])];
    }));
  }

  // The file behind a picture in a chat: one you attached ("a") or one a reply shows ("r"). The phone names
  // the message and a number, never a path.
  picture(id, index, type, n) {
    if (!isChatId(id)) return null;
    const c = this.heldChat(id);
    if (!c && !this.phoneChats().some((x) => x.id === id)) return null;
    const m = (c ? c.project.chat : readJson(chatPath(this.active.chatDir, id), null)).messages[index];
    if (!m) return null;
    if (type === 'a') return m.images?.[n] ? join(this.active.imageDir(id), m.images[n]) : null;
    return AGENTS.includes(m.from) ? replyPictures(m.text)[n] ?? null : null;
  }

  // The n-th video a reply names, for a paired device to watch.
  video(id, index, n) {
    if (!isChatId(id)) return null;
    const c = this.heldChat(id);
    if (!c && !this.phoneChats().some((x) => x.id === id)) return null;
    const chat = c ? c.project.chat : readJson(chatPath(this.active.chatDir, id), null);
    const m = chat?.messages[index];
    if (!m || !AGENTS.includes(m.from)) return null;
    return videosIn(m.text, c ? c.project.folder : chat.folder)[n]?.path ?? null;
  }

  // The controller for a chat the phone writes to; with no chat, a new one. A project that is not open is
  // opened out of sight. One that is open moves to that chat, unless it is working on another.
  phoneController(projectId, chatId) {
    const chats = this.phoneChats().filter((c) => c.projectId === projectId);
    // A project with no messages yet has no listed chat, but a new task can still be started in it.
    const entry = chatId ? chats.find((c) => c.id === chatId) : chats[0] ?? this.phoneFolders().find((c) => c.projectId === projectId);
    let c = this.all().find((x) => idOf(x) === projectId);
    if (!entry && !(c && c.project.id === chatId)) throw new Error('That chat was not found on your PC.');
    if (!c) {
      c = this.active.project ? this.make() : this.active;
      try { c.openFolder(entry.folder); }
      catch (e) {
        if (c !== this.active) c.dispose();
        throw e;
      }
      if (c !== this.active) this.others.push(c);
    }
    if (c.project.id !== chatId) {
      if (c.run) throw new Error('Another chat in this project is working. Wait for it, or stop it first.');
      if (chatId) { c.refreshChats(); c.openChat(chatId); } else c.newChat();
    }
    return c;
  }

  // Sends, or queues behind the reply that is running. Resolves once the message is accepted, not answered.
  async phoneSend({ project, chat, agent, text, files = [] }) {
    if (!Array.isArray(files) || files.length > IMAGE_LIMIT) throw new Error(`A message can have up to ${IMAGE_LIMIT} attachments.`);
    const attached = files.map((f) => ({ name: String(f?.name ?? ''), data: Buffer.from(String(f?.data ?? ''), 'base64') }));
    readAttachments(attached); // refused before any chat is opened
    if (typeof text !== 'string' || (!text.trim() && !attached.length) || text.length > 20000) throw new Error('Write a message first, up to 20,000 characters.');
    if (!AGENTS.includes(agent)) throw new Error('Pick who to ask.');
    const c = this.phoneController(String(project), chat ? String(chat) : null);
    const id = c.project.id;
    if (!c.project.chat.trusted) throw new Error('Trust this folder on your PC first.');
    if (c.run && attached.length) throw new Error("Attachments can't be queued. Send them when the reply finishes.");
    if (c.run) await c.queue(c.run.agent, text);
    else {
      const sending = c.send(agent, text, attached);
      await Promise.race([sending, new Promise((r) => setImmediate(r))]); // a refusal arrives at once
      sending.catch((e) => { c.error = e.message; c.changed(); });
    }
    this.changed();
    return { chat: id };
  }

  phoneAnswer({ chat, id, allow }) {
    const c = this.heldChat(chat);
    const asked = c?.approvals[0];
    if (!asked || asked.id !== id) throw new Error('That request is no longer waiting.');
    if (allow === true && asked.detail.length > SHOWN) throw new Error('This request is too long to check here. Answer it on your PC.');
    c.answer(id, allow === true, ' from your phone');
    this.changed();
    return {};
  }

  // The buttons on a usage limit card, and on the message waiting for the reset.
  async phoneLater({ project, chat, action, index, text }) {
    if (!['set', 'edit', 'cancel', 'now'].includes(action)) throw new Error('That is not something the phone can do.');
    const c = this.phoneController(String(project), String(chat));
    if (action === 'set') c.sendLater(Number(index));
    else if (action === 'edit') c.editLater(String(text).slice(0, 20000));
    else if (action === 'cancel') c.cancelLater();
    else {
      if (!c.project.chat.trusted) throw new Error('Trust this folder on your PC first.');
      if (c.run) throw new Error('Wait for this reply to finish first.');
      const sending = c.sendLaterNow();
      await Promise.race([sending, new Promise((r) => setImmediate(r))]); // a refusal arrives at once
      sending.catch((e) => { c.error = e.message; c.changed(); });
    }
    this.changed();
    return {};
  }

  phoneStop({ chat }) {
    this.heldChat(chat)?.stop();
    return {};
  }

  changed() {
    if (this.holding) return; // go() sends one when it is done
    this.watch(); // before state(), which counts the project on screen as looked at
    this.notify(this.state());
  }

  // Says when a project starts waiting for you, or a reply ends. Not after you stopped it yourself, and not
  // when a queued message carries straight on.
  watch() {
    for (const c of this.all()) {
      if (!c.project) continue;
      const was = this.before.get(c) ?? {};
      const needs = Boolean(c.run && (c.approvals.length || c.run.asking));
      this.before.set(c, { running: Boolean(c.run), needs, agent: c.run?.agent, stopped: Boolean(c.run?.stopping), late: c.late });
      const next = c.queued.get(c.project.id);
      const ended = was.running && !c.run && !was.stopped && !(next && !next.held);
      const late = was.late !== undefined && c.late > was.late; // a reply that arrived on its own
      const kind = needs && !was.needs ? 'needs' : ended ? c.unseen : late ? 'done' : null;
      if (!kind) continue;
      const id = idOf(c);
      this.onAlert({ kind, agent: c.run?.agent ?? (late ? 'claude' : was.agent), project: c.names[id] ?? basename(c.project.folder), folder: c.project.folder, active: c === this.active, projectId: id, chatId: c.project.id });
    }
  }

  // Opens the chat a search found.
  openHit(chatId) {
    const entry = this.active.chats.find((c) => c.id === chatId);
    if (!entry || entry.missing) return;
    this.openFolder(entry.folder);
    if (this.active.project?.id !== chatId) this.active.openChat(chatId);
  }

  activate(next) {
    const left = this.active;
    if (next === left) return;
    this.others = this.others.filter((c) => c !== next);
    this.active = next;
    next.unseen = null;
    if (busy(left)) this.others.push(left);
    else left.dispose();
  }

  // Goes to the folder's project, opening it if no controller holds it yet. Returns true if it was already held.
  go(folder, open) {
    const id = folder.startsWith('\\\\') ? null : hashKey(folderKey(folder));
    const there = id && this.all().find((c) => idOf(c) === id);
    if (there) {
      this.activate(there);
      this.changed();
      return true;
    }
    const next = busy(this.active) ? this.make() : this.active;
    // The project announces itself as it opens. One message after the switch says it all, and every message
    // is a full state for the window and the phone to draw.
    this.holding = true;
    try {
      try { open(next); }
      catch (e) {
        if (next !== this.active) next.dispose();
        throw e;
      }
      this.activate(next);
    } finally {
      this.holding = false;
      this.changed();
    }
    return false;
  }

  openFolder(folder) { this.go(folder, (c) => c.openFolder(folder)); }

  openProject(projectId) {
    const entry = this.active.chats.find((c) => c.projectId === projectId);
    if (!entry) return;
    if (entry.missing) throw new Error(`This project's folder was not found: ${entry.folder}`);
    this.openFolder(entry.folder);
  }

  // The project you used last, for when Brewhouse starts.
  openRecent() {
    const entry = this.active.chats.find((c) => !c.missing && !c.empty && !c.archived && !this.active.hidden.has(c.projectId));
    if (entry) this.openFolder(entry.folder);
  }

  async removeProject(id, withChats) {
    const held = this.all().filter((c) => idOf(c) === id);
    if (held.some((c) => c.run || c.background || c.pinging)) throw new Error('An AI is still working in that project. Wait for it, or stop it first.');
    // Closed before anything is deleted, so nothing writes a chat back afterwards.
    const others = held.filter((c) => c !== this.active);
    this.others = this.others.filter((c) => !others.includes(c));
    await Promise.all(others.map((c) => c.dispose()));
    const shown = held.includes(this.active) ? this.active : null;
    if (shown) {
      await shown.closeClaude();
      if (idOf(shown) === id) shown.closeProject();
    }
    this.active.forgetProject(id, withChats);
    if (shown && !this.active.project) this.openRecent();
    this.changed();
  }

  quickChat(folder) {
    mkdirSync(folder, { recursive: true }); // before go(), which needs the folder to exist
    // Already open: start another quick chat there, unless one is still being answered.
    if (this.go(folder, (c) => c.quickChat(folder)) && !this.active.run) this.active.newChat();
  }

  // Plugins load when a Claude session starts, so idle sessions elsewhere are closed too.
  setPlugin(id, on) {
    this.active.setPlugin(id, on);
    for (const c of this.others) if (!c.run) c.closeClaude();
  }

  stop() { for (const c of this.all()) c.stop(); }
}
