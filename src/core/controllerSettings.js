// @ts-check
// Preferences, saved messages, defaults and per-project settings. Mixed into Controller.
import { hashKey, writeJson } from './files.js';
import { cleanDefaults, applyDefaults, cleanProject, emptyProject, applyProject } from './defaults.js';
import { cleanSettings, composePreferences } from './preferences.js';
import { cleanSaved } from './saved.js';
import { cleanRail } from './rail.js';
import { AGENTS, NOTES_LIMIT } from './chat.js';
import { CLAUDE_MODELS, CLAUDE_EFFORTS } from './claude.js';

/** @type {Record<string, Function> & ThisType<import('./controller.js').Controller & Record<string, any>>} */
export const settingsMethods = {
  // An empty name goes back to "You".
  saveRail(items) {
    this.rail = cleanRail(items);
    writeJson(this.railPath, this.rail);
    this.changed();
  },

  setYourName(name) {
    this.yourName = String(name ?? '').trim().slice(0, 30);
    writeJson(this.youPath, { name: this.yourName });
    this.changed();
  },

  savePreferences(text) {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (clean.length > NOTES_LIMIT) throw new Error(`Preferences can be at most ${NOTES_LIMIT} characters.`);
    if (clean === (this.prefs?.text ?? '')) return;
    this.keepPreferences({ ...this.prefs, text: clean });
  },

  // The answer styles, rules and routines picked beside your writing.
  savePreferenceCards(fields) {
    this.keepPreferences({ ...this.prefs, ...cleanSettings(fields), text: this.prefs?.text ?? '' });
  },

  saveSaved(list) {
    this.saved = cleanSaved(list);
    writeJson(this.savedPath, this.saved);
    this.changed();
  },

  // The version moves only when what the AIs would be sent changes, so editing a switched-off card costs nothing.
  keepPreferences(next) {
    const changed = composePreferences(next) !== composePreferences(this.prefs);
    this.prefs = { ...next, version: (this.prefs?.version ?? 0) + (changed ? 1 : 0) };
    writeJson(this.prefsPath, this.prefs);
    this.changed();
  },

  sentPreferences() {
    return this.prefs && { version: this.prefs.version, text: composePreferences(this.prefs) };
  },

  applyProjectSettings(chat, key) {
    applyProject(chat, this.projectSettings[hashKey(key)], (agent, id) => this.profiles.list()[agent].some((a) => a.id === id));
  },

  saveProjectSettings(fields) {
    const p = this.project;
    if (!p) return;
    const next = cleanProject(fields);
    const id = hashKey(p.key);
    this.checkChoices(next, this.projectSettings[id]);
    if (emptyProject(next)) delete this.projectSettings[id];
    else this.projectSettings[id] = next;
    writeJson(this.projectSettingsPath, this.projectSettings);
    // A new chat that is already open, with nothing in it, takes them too.
    if (!this.run && !p.chat.messages.length) {
      this.closeClaude();
      applyDefaults(p.chat, this.defaults);
      this.applyProjectSettings(p.chat, p.key);
      p.save();
    }
    this.error = null;
    this.changed();
  },

  // The models go to the AI apps as they are, so only ones from their lists are kept.
  checkChoices(next, before) {
    const known = (agent) => (agent === 'claude' ? CLAUDE_MODELS
      : Object.values(agent === 'agy' ? this.agyLists ?? {} : this.codexLists ?? {}).flatMap((list) => list.models ?? []));
    const levels = (agent) => (agent === 'claude' ? CLAUDE_EFFORTS : agent === 'codex' ? known('codex').flatMap((m) => m.efforts ?? []) : []);
    for (const agent of AGENTS) {
      for (const [field, list] of /** @type {[string, string[]][]} */ ([['models', known(agent).map((m) => m.id)], ['efforts', levels(agent)]])) {
        const value = next[field][agent];
        if (value && value !== 'default' && value !== before?.[field][agent] && !list.includes(value)) throw new Error('That choice is not on the list.');
      }
    }
  },

  saveDefaults(fields) {
    const next = cleanDefaults(fields);
    this.checkChoices(next, this.defaults);
    const autoChanged = next.auto !== this.defaults.auto;
    this.defaults = next;
    writeJson(this.defaultsPath, next);
    // A new chat that is already open, with nothing in it, takes them too.
    const p = this.project;
    if (p && !this.run && !p.chat.messages.length) {
      const { auto } = p.chat;
      this.closeClaude();
      applyDefaults(p.chat, next);
      this.applyProjectSettings(p.chat, p.key);
      if (!autoChanged) p.chat.auto = auto; // another setting must not undo the Manual or Auto you chose in this chat
      p.save();
    }
    this.error = null;
    this.changed();
  },
};
