// Account profiles. "default" is the CLI's normal sign-in. Every other account has its own settings folder.
// Brewhouse never reads, copies or stores sign-in files; the official CLI writes them when you sign in.
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { writeJson, readJson } from './files.js';

const KINDS = {
  claude: { variable: 'CLAUDE_CONFIG_DIR', login: 'claude auth login' },
  codex: { variable: 'CODEX_HOME', login: 'codex login' },
  agy: { variable: null, login: 'agy' }, // its own sign-in only; there is no folder to keep a second one in
};
export const LABELS = ['Personal', 'Work'];

export class Profiles {
  constructor(dataDir) {
    this.root = join(dataDir, 'profiles');
    this.file = join(dataDir, 'profiles.json');
    // A damaged file throws, so a chat can never silently move to another account.
    this.data = readJson(this.file, null) ?? Object.fromEntries(
      Object.keys(KINDS).map((agent) => [agent, [{ id: 'default', name: 'Default', label: 'Personal' }]]));
    for (const agent of Object.keys(KINDS)) this.data[agent] ??= [{ id: 'default', name: 'Default', label: 'Personal' }];
  }

  // Never falls back to another account.
  get(agent, id) {
    const found = this.data[agent]?.find((p) => p.id === id);
    if (!found) throw new Error('The account chosen for this chat was not found. Choose another one under "Account".');
    return found;
  }

  folder(agent, id) { return id === 'default' ? null : join(this.root, `${agent}-${this.get(agent, id).id}`); }

  env(agent, id) {
    this.get(agent, id);
    const folder = this.folder(agent, id);
    return folder ? { [KINDS[agent].variable]: folder } : {};
  }

  // The PowerShell line the user runs to sign in.
  signInCommand(agent, id) {
    const folder = this.folder(agent, id);
    const { variable, login } = KINDS[agent];
    return folder ? `$env:${variable}='${folder.replaceAll("'", "''")}'; ${login}; Remove-Item Env:${variable}` : login;
  }

  add(agent, name, label) {
    if (KINDS[agent] && !KINDS[agent].variable) throw new Error('Gemini uses the one account Antigravity is signed in to.');
    const clean = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    if (!KINDS[agent] || !clean || !LABELS.includes(label)) throw new Error('Enter an account name and choose Personal or Work.');
    if (this.data[agent].some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new Error('That account name is already used.');
    const profile = { id: randomUUID().slice(0, 8), name: clean, label };
    const folder = join(this.root, `${agent}-${profile.id}`);
    mkdirSync(folder, { recursive: true });
    if (agent === 'codex') writeFileSync(join(folder, 'config.toml'), 'cli_auth_credentials_store = "file"\n');
    this.data[agent].push(profile);
    writeJson(this.file, this.data);
    return profile;
  }

  setLabel(agent, id, label) {
    if (!LABELS.includes(label)) return;
    this.get(agent, id).label = label;
    writeJson(this.file, this.data);
  }

  // Only the display name changes. The sign-in folder is keyed by the id.
  rename(agent, id, name) {
    const clean = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    if (!clean) throw new Error('Enter an account name.');
    const profile = this.get(agent, id);
    if (this.data[agent].some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) throw new Error('That account name is already used.');
    profile.name = clean;
    writeJson(this.file, this.data);
  }

  list() {
    return Object.fromEntries(Object.keys(KINDS).map((agent) =>
      [agent, this.data[agent].map((p) => ({ ...p, signIn: this.signInCommand(agent, p.id) }))]));
  }
}
