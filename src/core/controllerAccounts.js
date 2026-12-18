// @ts-check
// Model and effort choices, sign-in, and switching a chat to another account. Mixed into Controller.
import { tmpdir } from 'node:os';
import { writeJson } from './files.js';
import { AGENTS, CATCH_UP_LIMIT, buildPrompt, accountOf, sessionFor } from './chat.js';
import { claudeAccount, claudeUsage, CLAUDE_MODELS, CLAUDE_EFFORTS } from './claude.js';
import { codexAccount, codexModels } from './codex.js';
import { agyAccount, agyModels } from './agy.js';

const AI = { claude: 'Claude', codex: 'Codex', agy: 'Gemini' };

/** @type {Record<string, Function> & ThisType<import('./controller.js').Controller & Record<string, any>>} */
export const accountMethods = {
  // The Codex list comes from Codex itself, because it differs between accounts.
  async loadModels(agent = 'codex') {
    if (this.run || !this.project || (agent !== 'codex' && agent !== 'agy')) return;
    const [lists, load] = agent === 'agy' ? ['agyLists', agyModels] : ['codexLists', codexModels];
    const account = accountOf(this.project.chat, agent);
    if (this[lists][account]?.loading) return;
    const env = this.profiles.env(agent, account);
    this[lists] = { ...this[lists], [account]: { loading: true } };
    this.changed();
    let result;
    try { result = { models: await load((c, d) => this.launch(c, d, env), tmpdir()) }; }
    catch (e) { result = { error: e.message }; }
    this[lists] = { ...this[lists], [account]: result };
    this.changed();
  },

  // An empty id means Default.
  chooseModel(agent, id) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!this.project || !AGENTS.includes(agent)) return;
    const lists = agent === 'agy' ? this.agyLists : this.codexLists;
    const list = agent === 'claude' ? CLAUDE_MODELS : lists[accountOf(this.project.chat, agent)]?.models ?? [];
    if (id && !list.some((m) => m.id === id)) throw new Error('That model is not on the list.');
    const state = this.project.chat.agents[agent];
    // A resumed session remembers its last model, so going back to Default must say so.
    const before = state.model;
    state.model = id || (state.model && state.sessionId ? 'default' : null);
    state.used = null; // not known again until the next reply
    // Codex levels differ between models, so a new Codex model starts at its default effort.
    if (agent === 'codex' && before !== state.model) this.setEffort(state, agent, '');
    this.project.save();
    this.error = null;
    this.changed();
  },

  // The levels Codex lists for the chosen model, or for its default model.
  codexEfforts() {
    const chat = this.project.chat;
    const list = this.codexLists[accountOf(chat, 'codex')]?.models ?? [];
    const picked = chat.agents.codex.model;
    return list.find((m) => (picked && picked !== 'default' ? m.id === picked : m.isDefault))?.efforts ?? [];
  },

  setEffort(state, agent, level) {
    state.effort = level || (agent === 'codex' && state.effort && state.sessionId ? 'default' : null);
  },

  chooseEffort(agent, level) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!this.project || !AGENTS.includes(agent)) return;
    const list = agent === 'claude' ? CLAUDE_EFFORTS : agent === 'codex' ? this.codexEfforts() : [];
    if (level && !list.includes(level)) throw new Error('That effort level is not on the list.');
    this.setEffort(this.project.chat.agents[agent], agent, level);
    this.project.chat.agents[agent].used = null;
    this.project.save();
    this.error = null;
    this.changed();
  },

  addAccount(agent, name, label) {
    this.profiles.add(agent, name, label);
    this.error = null;
    this.changed();
  },

  renameAccount(agent, id, name) {
    if (this.run) throw new Error('Stop the current run first.');
    this.profiles.rename(agent, id, name);
    this.changed();
  },

  labelAccount(agent, id, label) {
    if (this.run) throw new Error('Stop the current run first.');
    this.profiles.setLabel(agent, id, label);
    this.switching = null;
    this.changed();
  },

  // Opens the sign-in window, then checks the account once that window closes.
  async signIn(agent, id) {
    if (!AGENTS.includes(agent)) return;
    if (this.run) throw new Error('Stop the current run first.');
    const env = this.profiles.env(agent, id);
    const slot = `${agent}:${id}`;
    if (this.signingIn.has(slot)) return;
    this.signingIn.add(slot);
    this.checks = { ...this.checks, [slot]: 'Finish signing in with your browser, then press any key in the sign-in window to close it.' };
    this.changed();
    try {
      await this.openSignIn(agent, env);
    } catch (e) {
      this.checks = { ...this.checks, [slot]: 'Could not open the sign-in window: ' + e.message };
      this.changed();
      return;
    } finally {
      this.signingIn.delete(slot);
    }
    await this.checkAccount(agent, id);
  },

  // Runs outside the project folder, so project settings are not loaded.
  async checkAccount(agent, id) {
    if (!AGENTS.includes(agent)) return;
    const env = this.profiles.env(agent, id);
    const slot = `${agent}:${id}`;
    this.checks = { ...this.checks, [slot]: 'Checking...' };
    this.changed();
    let result;
    try {
      const check = { claude: claudeAccount, codex: codexAccount, agy: agyAccount }[agent];
      result = await check((c, d) => this.launch(c, d, env), tmpdir());
    } catch (e) { result = 'Could not check: ' + e.message; }
    this.checks = { ...this.checks, [slot]: result };
    this.changed();
    // Codex reports its limits with the sign-in. Claude's are asked for separately.
    if (agent === 'claude' && result.startsWith('Signed in:')) await this.readClaudeUsage(id, env);
  },

  async readClaudeUsage(account, env) {
    let used = null;
    try { used = await claudeUsage((c, d) => this.launch(c, d, env), tmpdir()); } catch { /* the old figures stay */ }
    if (!used) return;
    // A reset time the answer leaves out is kept while it is still ahead.
    const limit = (now, old) => (now ? { percent: now.percent, resets: now.resets ?? (old?.resets * 1000 > Date.now() ? old.resets : null) } : old ?? null);
    this.limits[account] = { five: limit(used.five, this.limits[account]?.five), seven: limit(used.seven, this.limits[account]?.seven) };
    writeJson(this.limitsPath, this.limits);
    this.changed();
  },

  // What the next message on a new account would carry from this chat.
  handoff(agent) {
    const chat = this.project.chat;
    const trial = { agents: { ...chat.agents, [agent]: sessionFor(chat, agent, null) },
      messages: [...chat.messages, { from: 'user', text: '(your next message goes here)' }] };
    return buildPrompt(trial, agent, this.imageDir(this.project.id), this.sentPreferences());
  },

  // A chat with no messages has nothing to hand over, so it changes at once. Otherwise a preview comes first.
  chooseAccount(agent, id) {
    if (this.run) throw new Error('Stop the current run first.');
    if (!this.project || !AGENTS.includes(agent)) return;
    const profile = this.profiles.get(agent, id);
    this.switching = null;
    if (id !== accountOf(this.project.chat, agent)) {
      if (this.project.chat.messages.length === 0 && !this.project.chat.notes?.text) this.applyAccount(agent, id);
      else this.switching = { agent, id, name: profile.name, label: profile.label, text: this.handoff(agent), limit: CATCH_UP_LIMIT };
    }
    this.changed();
  },

  confirmSwitch() {
    const pending = this.switching;
    if (this.run || !this.project || !pending) return;
    // If the chat changed since the preview, show the new text and ask again.
    const text = this.handoff(pending.agent);
    if (text !== pending.text) this.switching = { ...pending, text };
    else {
      this.applyAccount(pending.agent, pending.id);
      this.switching = null;
    }
    this.changed();
  },

  cancelSwitch() {
    this.switching = null;
    this.changed();
  },

  applyAccount(agent, id) {
    const { chat, save } = this.project;
    const profile = this.profiles.get(agent, id);
    chat.agents[agent] = sessionFor(chat, agent, id);
    // Not shared with the AI: account names stay in this app.
    if (chat.messages.length) this.add('app', `${AI[agent]} account for this chat: ${profile.name} (${profile.label}). It starts a new session.`);
    save();
    this.refreshChats();
  },
};
