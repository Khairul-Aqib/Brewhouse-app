// Tests the app rules with stand-ins for both CLIs and for the Windows helper.
import { classify, measure } from '../src/core/blastRadius.js';
import { editOf } from '../src/core/replay.js';
import { agentUsage } from '../src/core/agentUsage.js';
import { fileMarks, projectChanges } from '../src/core/changes.js';
import { folderMarks, readMarks } from '../src/core/gitMarks.js';
import { committedText, fileStamp, listFolder, readProjectFile, writeProjectFile } from '../src/core/projectFiles.js';
import { execFileSync } from 'node:child_process';
import { plainStep } from '../src/core/plain.js';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { Writable } from 'node:stream';
import { videosIn } from '../src/core/videos.js';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Controller } from '../src/core/controller.js';
import { encrypt, authorization, pushKeys } from '../src/core/push.js';
import { createPublicKey, verify } from 'node:crypto';
import { cleanCheckin, checkinDue, AWAY } from '../src/core/checkin.js';
import { usageLimits, resetTime, resetText } from '../src/core/limits.js';
import { Workspace, replyPictures } from '../src/core/workspace.js';
import { isLimitError, usedUp } from '../src/core/limits.js';
import { cleanSaved, savedFor, expandSaved } from '../src/core/saved.js';
import { cleanEnv } from '../src/core/env.js';
import { asPaste, jobOf } from '../src/core/claude.js';
import { addressedAll, capitalNames } from '../src/core/addressed.js';
import { fileAction } from '../src/core/fileLinks.js';
import { takeBoardBlocks } from '../src/core/boardNotes.js';
import { Shells } from '../src/core/shells.js';
import { serversUnder } from '../src/core/servers.js';
import { MAX_TABS, addTab, dropTab, previewAddress, previewBounds, previewKey, savedTabs, serverPorts, tabFor } from '../src/core/preview.js';
import { REMOTE, LOCAL, bridgeSource, browseFolders, channelsOf, changedParts, deskState, messageOf, partsOf, revive } from '../src/core/desk.js';
import vm from 'node:vm';
import { arrange, moveRail, ungroup } from '../src/core/rail.js';
import { createEntry, entryInfo, moveBack, moveEntries, pasteEntries, renameEntry } from '../src/core/fileActions.js';
import { restoreFromBin } from '../src/core/recycleBin.js';
import { movedPath, topmost } from '../src/core/movedPath.js';
import { PhoneAccess, tailscaleAddress } from '../src/core/phone.js';
import { computersIn } from '../src/core/phoneMusic.js';
import { Themes, cleanTheme, mapper, themeCss, DEFAULT_COLOURS, PRESETS } from '../src/core/themes.js';
import { releasePage, releaseStatus } from '../src/core/releaseStatus.js';
import { request } from 'node:http';
import { PageServers } from '../src/core/pageServer.js';
import { actionScript, cleanMusic, isArt, isMusicPage, pageScript } from '../src/core/music.js';
import { parsePage, parseTabs, parsePlainLyrics, queueItem } from '../src/core/musicParse.js';
import { findLyrics, parseLrc } from '../src/core/lyrics.js';

const FAKE = fileURLToPath(new URL('./fake-cli.cjs', import.meta.url));
const open = [];
afterEach(() => Promise.all(open.splice(0).flatMap((c) => c.all?.() ?? [c]).map((c) => c.closeClaude())));
const FAKE_CLAUDE = fileURLToPath(new URL('./fake-claude.cjs', import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), 'rd-test-'));

function setup(opts = {}) {
  const data = opts.data ?? temp();
  const log = join(temp(), 'log.jsonl');
  const fakeEnv = () => ({ ...cleanEnv(), FAKE_LOG: log, FAKE_MODE: opts.mode?.() ?? 'ok' });
  const launchTerminal = (command, cwd) => {
    const child = spawn(process.execPath, [FAKE_CLAUDE, command], { cwd, env: fakeEnv() });
    child.stdin.on('error', () => {});
    const closed = new Promise((r) => child.on('close', () => r({ jobEmpty: opts.jobEmpty?.(command) ?? true })));
    return { closed, onData: (fn) => child.stdout.on('data', (d) => fn(String(d))), write: (d) => child.stdin.write(d), resize: () => {}, stop: () => child.kill() };
  };
  const launch = (command, cwd) => {
    const [name] = command.split(' ');
    const child = spawn(process.execPath, [FAKE, name, command], { cwd, env: fakeEnv() });
    child.stdin.on('error', () => {});
    let stopped = false;
    const closed = new Promise((r) => child.on('close', () => r({ jobEmpty: opts.jobEmpty?.(command) ?? true, errors: '' })));
    return { child, closed, stop: () => { if (!stopped) { stopped = true; child.kill(); } } };
  };
  const App = opts.App ?? Controller;
  const c = new App({ dataDir: data, launch, launchTerminal, claudeWait: { settle: 0 }, nodePath: process.execPath });
  open.push(c);
  // The board's part of a prompt is left out here, so each test shows what it is about. "raw" keeps it.
  const raw = () => { try { return readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse); } catch { return []; } };
  const prompts = () => raw().map((p) => ({ ...p, prompt: p.prompt?.replace(/<brewhouse_board>[\s\S]*?<\/brewhouse_board>\n\n(New message from the user:\n)?/, '').replace(/<brewhouse_agent>[\s\S]*?<\/brewhouse_agent>\n\n(New message from the user:\n)?/, '') }));
  return { c, data, prompts, raw, log };
}
const project = (c) => { const d = temp(); c.openFolder(d); c.trust(); return d; };
const waitFor = async (fn) => { for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); };

for (const agent of ['claude', 'codex']) {
  for (const allow of [true, false]) {
    test(`${agent}: ${allow ? 'approve' : 'deny'}, lock released, decision recorded`, async () => {
      const { c } = setup({ mode: () => 'approval' });
      project(c);
      const done = c.send(agent, 'hello');
      await waitFor(() => c.state().approval);
      assert.equal(c.state().lock.state, 'active');
      c.answer(c.state().approval.id, allow);
      await done;
      assert.equal(c.state().lock, null);
      assert.deepEqual(c.state().activity.map((a) => a.status), [allow ? 'finished' : 'denied']);
      assert.ok(c.state().messages.some((m) => m.from === 'app' && m.text.startsWith(allow ? 'You approved' : 'You denied')));
      assert.ok(c.state().messages.some((m) => m.from === agent && m.text === `decision:${allow}`));
    });
  }
}

test('each AI gets only messages it has not had', async () => {
  const { c, prompts } = setup();
  project(c);
  await c.send('claude', 'first');
  await c.send('codex', 'second');
  await c.send('claude', 'third');
  const [a, b, d] = prompts().map((p) => p.prompt);
  assert.equal(a, 'first');
  assert.match(b, /\[User\] first[\s\S]*\[Latte \(Claude\)\] reply from claude[\s\S]*second$/);
  assert.match(d, /\[User\] second[\s\S]*\[Mocha \(Codex\)\] reply from codex/);
  assert.ok(!d.includes('[User] first') && !d.includes('[Latte (Claude)]'));
  assert.equal(prompts().length, 3);
});

test('each AI is told who it is, once per session', async () => {
  const { c, raw } = setup();
  project(c);
  await c.send('codex', 'one');
  await c.send('codex', 'two');
  assert.match(raw()[0].prompt, /you are Mocha \(Codex\)[\s\S]*Latte \(Claude\) and Matcha \(Gemini\)/);
  assert.ok(!raw()[1].prompt.includes('<brewhouse_agent>'));
});

test('who a message is for is read from the names at its start', () => {
  assert.deepEqual(addressedAll('@Mocha @Latte discuss this'), ['codex', 'claude']);
  assert.deepEqual(addressedAll('@latte, and @matcha hi'), ['claude', 'agy']);
  assert.deepEqual(addressedAll('@Mocha @mocha hi'), ['codex']);
  assert.deepEqual(addressedAll('@Mocha ask @Latte later'), ['codex']);
  assert.deepEqual(addressedAll('ask @Mocha'), []);
});

test('tagging two AIs asks both, the second with the first one’s answer', async () => {
  const { c, prompts } = setup();
  project(c);
  await c.send('claude', '@Mocha @Latte discuss this');
  assert.deepEqual(prompts().length, 2);
  assert.equal(prompts()[0].prompt, '@Mocha @Latte discuss this');
  assert.match(prompts()[1].prompt, /@Mocha @Latte discuss this\n\n\[Brewhouse: the user tagged more than one AI[\s\S]*\[Mocha \(Codex\)\] reply from codex$/);
  assert.deepEqual(c.state().messages.filter((m) => m.from !== 'app').map((m) => m.from), ['user', 'codex', 'claude']);
  assert.equal(c.state().lock, null);
});

test('stopping the first of two tagged AIs means the second is not asked', async () => {
  const { c, prompts } = setup({ mode: () => 'hang' });
  project(c);
  const done = c.send('claude', '@Mocha @Latte long task');
  await waitFor(() => prompts().length === 1);
  c.stop();
  await done;
  assert.equal(prompts().length, 1);
  assert.ok(c.state().messages.some((m) => m.from === 'app' && m.text === 'Latte was not asked, because Mocha’s reply did not finish.'));
  assert.equal(c.state().lock, null);
});

test('stop: marked unknown, notice next time, not resent', async () => {
  let mode = 'hang';
  const { c, prompts } = setup({ mode: () => mode });
  project(c);
  const done = c.send('claude', 'long task');
  await waitFor(() => prompts().length === 1);
  c.stop();
  await done;
  assert.equal(c.state().lock, null);
  mode = 'ok';
  await c.send('claude', 'next');
  assert.match(prompts()[1].prompt, /Notice from the Brewhouse app[\s\S]*next$/);
  assert.ok(!prompts()[1].prompt.includes('long task'));
});

test('the other AI is told about approvals and a stopped run', async () => {
  let mode = 'approval';
  const { c, prompts } = setup({ mode: () => mode });
  project(c);
  const first = c.send('codex', 'do it');
  await waitFor(() => c.state().approval);
  c.answer(c.state().approval.id, true);
  await first;
  mode = 'hang';
  const second = c.send('codex', 'long task');
  await waitFor(() => prompts().length === 2);
  c.stop();
  await second;
  mode = 'ok';
  await c.send('claude', 'what happened?');
  const p = prompts()[2].prompt;
  assert.match(p, /\[Brewhouse app record\] The user approved this request[\s\S]*does not show that it ran/);
  assert.match(p, /\[Brewhouse app record\] The user stopped Codex's run/);
  assert.ok(p.endsWith('what happened?'));
});

test('an action with no reported outcome is shown as unknown after Stop', async () => {
  const { c } = setup({ mode: () => 'hang' });
  project(c);
  const done = c.send('codex', 'long');
  await waitFor(() => c.state().activity.length === 1);
  assert.equal(c.state().activity[0].status, 'waiting');
  c.stop();
  await done;
  assert.equal(c.state().activity[0].status, 'unknown');
});

test('job not confirmed empty: folder stays locked and survives restart until manual unlock', async () => {
  const s = setup({ jobEmpty: () => false });
  const dir = project(s.c);
  await s.c.send('codex', 'x');
  assert.equal(s.c.state().lock.state, 'uncertain');
  await assert.rejects(s.c.send('claude', 'y'), /locked/);
  const again = setup({ data: s.data });
  again.c.openFolder(dir);
  assert.equal(again.c.state().lock.state, 'recovered');
  again.c.manualUnlock();
  assert.equal(again.c.state().lock, null);
});

test('app ending mid-run: recovered lock and unknown delivery', async () => {
  const s = setup({ mode: () => 'hang' });
  const dir = project(s.c);
  const done = s.c.send('codex', 'working');
  await waitFor(() => s.prompts().length === 1);
  const again = setup({ data: s.data }); // a new app reading the same saved files
  again.c.openFolder(dir);
  assert.equal(again.c.state().lock.state, 'recovered');
  assert.equal(again.c.project.chat.pending, null);
  assert.equal(again.c.project.chat.agents.codex.notice, true);
  assert.match(again.c.state().messages.at(-1).text, /no recorded ending/);
  again.c.manualUnlock();
  await again.c.send('claude', 'check');
  assert.match(again.prompts()[0].prompt, /Codex's last run has no recorded ending[\s\S]*manually unlocked/);
  s.c.stop();
  await done;
});

test('locks cover linked paths, parent and child folders', async () => {
  const s = setup({ jobEmpty: () => false });
  const dir = temp();
  mkdirSync(join(dir, 'sub'));
  s.c.openFolder(dir); s.c.trust();
  await s.c.send('codex', 'x');
  const link = join(temp(), 'link');
  symlinkSync(dir, link, 'junction');
  for (const other of [link, join(dir, 'sub')]) {
    s.c.openFolder(other);
    assert.ok(s.c.state().lock, other);
  }
});

for (const [agent, mode] of [['claude', 'loggedout'], ['codex', 'loggedout'], ['codex', 'badsettings']]) {
  test(`${agent} ${mode}: no prompt sent, text returned, folder unlocked`, async () => {
    const s = setup({ mode: () => mode });
    project(s.c);
    await s.c.send(agent, 'secret plan');
    assert.equal(s.prompts().length, 0);
    assert.equal(s.c.state().lock, null);
    assert.equal(s.c.state().draft.text, 'secret plan');
    assert.equal(s.c.project.chat.agents[agent].checkpoint, 0);
  });
}

test('damaged lock record blocks sending', async () => {
  const data = temp();
  mkdirSync(join(data, 'locks'));
  writeFileSync(join(data, 'locks', 'x.json'), 'not json');
  const { c } = setup({ data });
  project(c);
  await assert.rejects(c.send('claude', 'x'), /damaged/);
});

test('clean environment', () => {
  const env = cleanEnv({ ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'b', CODEX_HOME: 'c', CLAUDE_CONFIG_DIR: 'd', PATH: 'p' });
  assert.deepEqual(Object.keys(env).sort(), ['AGY_CLI_DISABLE_AUTO_UPDATE', 'NoDefaultCurrentDirectoryInExePath', 'PATH']);
  // Antigravity's updater opens a console window, and only the lowercase word turns it off.
  const set = cleanEnv({ agy_cli_disable_auto_update: '1' });
  assert.deepEqual(Object.entries(set).filter(([k]) => /agy/i.test(k)), [['AGY_CLI_DISABLE_AUTO_UPDATE', 'true']]);
});

test('a project holds many chats; each keeps its own history and sessions; trust and edits persist', async () => {
  const { c, data, prompts } = setup();
  const dir = project(c);
  c.newChat(); // nothing to do on an empty chat
  await c.send('codex', 'first chat\nsecond line');
  const a = c.state().chatId;
  c.newChat();
  const b = c.state().chatId;
  assert.notEqual(a, b);
  assert.equal(c.state().trusted, true);
  assert.equal(c.state().messages.length, 0);
  assert.equal(c.state().sessions.codex, false);
  await c.send('codex', 'second chat');
  assert.ok(!JSON.stringify(prompts().at(-1)).includes('first chat'));
  assert.deepEqual(c.state().chats.map((x) => x.title), ['second chat', 'first chat']);
  c.pinChat(a, true);
  c.renameChat(a, '  Renamed  ');
  c.renameChat('../../x', 'no');
  c.openChat(a);
  assert.equal(c.state().messages[0].text, 'first chat\nsecond line');
  await c.send('codex', 'more'); // editing the open chat survives its next save
  project(c); // another project does not show these chats
  assert.equal(c.state().chats.some((x) => x.id === a || x.id === b), false);
  c.openChat(a); // a chat from another project cannot be opened from here
  assert.notEqual(c.state().chatId, a);
  c.closeProject();
  assert.equal(c.state().folder, null);
  assert.equal(c.state().projects.length, 2);
  const again = new Controller({ dataDir: data, launch: null, nodePath: process.execPath });
  const mine = again.state().projects.find((x) => x.chatCount === 2);
  again.openProject(mine.id);
  assert.equal(again.state().chatId, a); // most recent chat
  const entry = again.state().chats.find((x) => x.id === a);
  assert.equal(entry.title, 'Renamed');
  assert.equal(entry.pinned, true);
  assert.ok(dir);
});

test('switching accounts needs confirmation, starts a new session with a handoff and uses only that profile', async () => {
  const s = setup();
  const envs = [];
  const launch = s.c.launch;
  s.c.launch = (command, cwd, env) => { envs.push({ command, env }); return launch(command, cwd, env); };
  const { c, prompts } = s;
  project(c);
  c.addAccount('codex', 'Second', 'Work');
  assert.throws(() => c.addAccount('codex', 'second', 'Work'));
  const second = c.state().accounts.codex[1];
  await c.send('codex', 'remember the blue folder');
  assert.deepEqual(envs.at(-1).env, {});
  c.chooseAccount('codex', second.id);
  assert.equal(c.state().chosen.codex, 'default'); // not changed before confirming
  assert.match(c.state().switching.text, /remember the blue folder/);
  c.cancelSwitch();
  assert.equal(c.state().sessions.codex, true);
  c.chooseAccount('codex', second.id);
  const preview = c.state().switching.text;
  const sentBefore = prompts().length;
  c.confirmSwitch();
  assert.equal(prompts().length, sentBefore); // confirming sends nothing
  assert.equal(c.state().chosen.codex, second.id);
  assert.equal(c.state().sessions.codex, false);
  await c.send('codex', 'next');
  assert.equal(prompts().at(-1).prompt, preview.replace(/<brewhouse_agent>[\s\S]*?<\/brewhouse_agent>\n\n/, '').replace('(your next message goes here)', 'next'));
  assert.ok(!prompts().at(-1).prompt.includes('Second'));
  assert.match(envs.at(-1).env.CODEX_HOME, new RegExp(`codex-${second.id}$`));
  assert.equal(c.state().messages.at(-1).account, 'Second, Work');
  c.freshSession('codex');
  assert.equal(c.state().chosen.codex, second.id);
  c.newChat();
  assert.equal(c.state().chosen.codex, second.id);
  // An account that no longer exists blocks sending instead of using another one.
  c.project.chat.agents.codex.profile = 'gone';
  const count = prompts().length;
  await assert.rejects(c.send('codex', 'x'), /not found/);
  assert.equal(prompts().length, count);
  assert.equal(c.state().lock, null);
});

test('sign in opens a window for only that account, then checks it', async () => {
  const s = setup();
  const opened = [];
  let finish;
  s.c.openSignIn = (agent, env) => { opened.push({ agent, env }); return new Promise((r) => { finish = r; }); };
  s.c.addAccount('claude', 'Second', 'Work');
  const { id } = s.c.state().accounts.claude[1];
  const first = s.c.signIn('claude', id);
  await s.c.signIn('claude', id); // a second click opens nothing
  assert.equal(opened.length, 1);
  assert.match(opened[0].env.CLAUDE_CONFIG_DIR, new RegExp(`claude-${id}$`));
  finish();
  await first;
  assert.ok(!s.c.state().checks[`claude:${id}`].startsWith('Finish'));
  await assert.rejects(s.c.signIn('claude', 'gone'), /not found/);
});

test('handoff notes go once per session, again after a change, and to a new session', async () => {
  const { c, prompts } = setup();
  project(c);
  const id = c.state().chatId;
  c.saveNotes('another-chat', 'wrong');
  assert.equal(c.state().notes, '');
  c.saveNotes(id, 'Goal: blue');
  assert.equal(c.state().chats.length, 1); // a chat with only notes stays listed
  await c.send('codex', 'one');
  assert.match(prompts().at(-1).prompt, /<handoff_notes>\nGoal: blue/);
  await c.send('codex', 'two');
  assert.equal(prompts().at(-1).prompt, 'two');
  await c.send('claude', 'three');
  assert.match(prompts().at(-1).prompt, /Goal: blue/);
  c.saveNotes(id, 'Goal: green');
  await c.send('codex', 'four');
  assert.match(prompts().at(-1).prompt, /Goal: green/);
  c.freshSession('codex');
  await c.send('codex', 'five');
  assert.match(prompts().at(-1).prompt, /Goal: green/);
  c.saveNotes(id, '');
  await c.send('codex', 'six');
  assert.match(prompts().at(-1).prompt, /cleared the handoff notes/);
  assert.throws(() => c.saveNotes(id, 'x'.repeat(4001)), /up to 4000/);
});

test('notes are sent again if delivery was not confirmed', async () => {
  let mode = 'badsettings';
  const { c, prompts } = setup({ mode: () => mode });
  project(c);
  c.saveNotes(c.state().chatId, 'Goal: keep');
  await c.send('codex', 'one'); // nothing sent
  mode = 'ok';
  await c.send('codex', 'two');
  assert.match(prompts().at(-1).prompt, /Goal: keep/);
});

test('each reply records the model the CLI reports, and it is not sent to the other AI', async () => {
  const { c, prompts } = setup();
  project(c);
  await c.send('claude', 'one');
  await c.send('codex', 'two');
  assert.equal(c.state().messages.at(-1).model, 'fake-codex-model');
});

test('model picker: only listed models are used; Default clears an earlier pick', async () => {
  let mode = 'ok';
  const s = setup({ mode: () => mode });
  const commands = [];
  const launch = s.c.launchTerminal;
  s.c.launchTerminal = (command, cwd, env) => { commands.push(command); return launch(command, cwd, env); };
  const { c, prompts } = s;
  project(c);
  const claudeRun = () => commands.filter((x) => x.startsWith('claude --plugin-dir')).at(-1);
  await c.send('claude', 'one');
  assert.ok(!claudeRun().includes('--model'));
  assert.throws(() => c.chooseModel('claude', 'fable'), /not on the list/);
  assert.throws(() => c.chooseModel('claude', 'opus & calc'), /not on the list/);
  c.chooseModel('claude', 'haiku');
  await c.send('claude', 'two');
  assert.ok(claudeRun().includes('--model haiku '));
  c.chooseModel('claude', '');
  assert.equal(c.state().model.claude, '');
  await c.send('claude', 'three');
  assert.ok(claudeRun().includes('--model default '));
  assert.throws(() => c.chooseModel('codex', 'codex-small'), /not on the list/); // list not loaded yet
  await c.loadModels();
  assert.deepEqual(c.state().models.codex.models.map((m) => m.id), ['codex-big', 'codex-small']);
  c.chooseModel('codex', 'codex-small');
  await c.send('codex', 'four');
  assert.equal(c.state().messages.at(-1).model, 'codex-small');
  c.chooseModel('codex', '');
  await c.send('codex', 'five');
  assert.equal(c.state().messages.at(-1).model, 'codex-big');
  c.chooseModel('codex', 'codex-small');
  mode = 'ignoremodel';
  const count = prompts().length;
  await c.send('codex', 'six');
  assert.equal(prompts().length, count); // a different model reported: nothing sent
});

test('effort: only listed levels are sent; Default resets a Codex thread', async () => {
  const s = setup();
  const commands = [];
  let log;
  const launch = s.c.launchTerminal;
  s.c.launchTerminal = (command, cwd, env) => { commands.push(command); return launch(command, cwd, env); };
  const { c } = s;
  project(c);
  const claudeRun = () => commands.filter((x) => x.startsWith('claude --plugin-dir')).at(-1);
  assert.throws(() => c.chooseEffort('claude', 'ultracode'), /not on the list/);
  c.chooseEffort('claude', 'high');
  await c.send('claude', 'one');
  assert.ok(claudeRun().includes('--effort high '));
  assert.equal(c.state().messages.at(-1).effort, 'high');
  c.chooseEffort('claude', '');
  await c.send('claude', 'two');
  assert.ok(!claudeRun().includes('--effort'));
  await c.loadModels();
  assert.deepEqual(c.state().efforts.codex, ['medium', 'high']);
  c.chooseEffort('codex', 'high');
  await c.send('codex', 'three');
  assert.equal(c.state().messages.at(-1).effort, 'high');
  c.chooseEffort('codex', '');
  assert.equal(c.project.chat.agents.codex.effort, 'default');
  await c.send('codex', 'four');
  assert.equal(c.state().messages.at(-1).effort, undefined);
  const sentEfforts = () => readFileSync(s.log + '.efforts', 'utf8').trim().split('\n');
  assert.deepEqual(sentEfforts(), ['high', 'medium']); // Default after High names the model's default
  c.chooseEffort('codex', 'high');
  c.chooseModel('codex', 'codex-small'); // changing model drops the old level
  assert.equal(c.state().effort.codex, '');
  assert.deepEqual(c.state().efforts.codex, ['low']);
  assert.throws(() => c.chooseEffort('codex', 'high'), /not on the list/);
});

test('claude: one window for follow-up messages, resumed after it is closed', async () => {
  const s = setup();
  const windows = [];
  const launch = s.c.launchTerminal;
  s.c.launchTerminal = (command, cwd, env) => { windows.push(command); return launch(command, cwd, env); };
  project(s.c);
  await s.c.send('claude', 'one');
  await s.c.send('claude', 'two');
  assert.equal(windows.length, 1);
  const id = windows[0].match(/--session-id (\S+)/)[1];
  await s.c.closeClaude();
  await s.c.send('claude', 'three');
  assert.ok(windows[1].includes(`--resume ${id}`));
  assert.ok(windows.every((w) => !w.includes(' -p ') && !w.includes('--dangerously')));
});

for (const when of ['before Claude is started', 'while Claude is starting']) {
  test(`claude: closed ${when}, no session is left running and nothing is sent`, async () => {
    const s = setup();
    project(s.c);
    const started = [];
    const real = s.c.launchTerminal;
    s.c.launchTerminal = (...args) => {
      if (when === 'while Claude is starting') s.c.closeClaude();
      const term = real(...args);
      started.push(term);
      return term;
    };
    const done = s.c.send('claude', 'hello');
    if (when === 'before Claude is started') s.c.closeClaude();
    let timer;
    const ended = await Promise.race([done.then(() => true), new Promise((r) => { timer = setTimeout(r, 15000, false); })]);
    clearTimeout(timer);
    const left = s.c.claude;
    if (!ended) { s.c.stop(); await done; }
    assert.ok(ended, 'the send ended by itself');
    assert.equal(left, null);
    assert.equal(started.length, when === 'before Claude is started' ? 0 : 1);
    await Promise.all(started.map((t) => t.closed));
    assert.deepEqual(s.prompts(), []);
    assert.equal(s.c.state().messages.find((m) => m.from === 'user').notSent, true);
    assert.equal(s.c.state().draft.text, 'hello');
    assert.equal(s.c.state().lock, null);
  });
}

test('a typed message stays one message and cannot act as a command', () => {
  assert.equal(asPaste('one\r\ntwo\x1b[201~\x03'), '\x1b[200~one\rtwo[201~\x1b[201~');
  for (const first of ['/clear', '!dir', '# remember']) assert.ok(asPaste(first).startsWith('\x1b[200~Message from Brewhouse:\r'));
});

test('usage figures are shown, and helper agents run only when allowed', async () => {
  const { c, prompts } = setup();
  project(c);
  assert.equal(c.state().limits, null);
  await c.send('claude', 'one');
  const state = c.state();
  assert.equal(state.usage.context, 27);
  assert.equal(state.usage.tokens, 34000);
  assert.deepEqual([state.limits.five.percent, state.limits.seven.percent], [68, 38]);
  assert.ok(!prompts().at(-1).command.includes(',Agent'));
  assert.deepEqual(state.helpers, []);
  c.setHelpers(true);
  await c.send('claude', 'two');
  assert.ok(prompts().at(-1).command.includes(',Agent"'));
  assert.deepEqual(c.state().helpers.map((h) => [h.type, Boolean(h.endedAt)]), [['general-purpose', true]]);
  await c.send('codex', 'three');
  assert.deepEqual(c.state().tasks.filter((t) => t.who === 'codex').map((t) => [t.title, t.status]), [['three', 'done']]);
});

const said = (s) => { try { return readFileSync(s.log + '.steer', 'utf8'); } catch { return ''; } };
const texts = (c) => c.state().messages.filter((m) => m.from !== 'app').map((m) => m.text);

test('queue: sends by itself after the reply, and queuing again adds to it', async () => {
  const s = setup({ mode: () => 'steer-stop' });
  project(s.c);
  const done = s.c.send('claude', 'one');
  await waitFor(() => s.prompts().length === 1);
  s.c.queue('claude', 'two');
  s.c.queue('claude', 'three');
  assert.equal(s.c.state().queued.text, 'two\n\nthree');
  writeFileSync(s.log + '.go', '');
  await done;
  assert.equal(s.prompts()[1].prompt, 'two\n\nthree');
  assert.equal(s.c.state().queued, null);
  assert.equal(said(s), ''); // it did not interrupt the first reply
});

for (const [mode, replies] of [['steer-tool', ['one', 'extra', 'reply from claude']], ['steer-stop', ['one', 'first reply', 'extra', 'second reply']]]) {
  test(`claude ${mode}: send now reaches the running reply once`, async () => {
    const s = setup({ mode: () => mode });
    project(s.c);
    const done = s.c.send('claude', 'one');
    await waitFor(() => s.prompts().length === 1);
    s.c.queue('claude', 'extra');
    s.c.sendQueuedNow();
    writeFileSync(s.log + '.go', '');
    await done;
    assert.match(said(s), /while you were working[^"]*extra/);
    assert.deepEqual(texts(s.c), replies);
    assert.equal(s.prompts().length, 1);
    assert.equal(s.c.state().queued, null);
    assert.equal(s.c.state().lock, null);
  });
}

test('codex: send now steers the running turn', async () => {
  const s = setup({ mode: () => 'steer' });
  project(s.c);
  const done = s.c.send('codex', 'one');
  await waitFor(() => s.prompts().length === 1);
  s.c.queue('codex', 'extra');
  s.c.sendQueuedNow();
  await done;
  assert.deepEqual(JSON.parse(said(s)), { threadId: 'codex-thread', expectedTurnId: 'turn-1', input: [{ type: 'text', text: 'extra' }] });
  assert.deepEqual(texts(s.c), ['one', 'extra', 'reply after steer']);
  assert.equal(s.c.state().queued, null);
});

test('queue: send now waits while a question is open', async () => {
  const { c } = setup({ mode: () => 'approval' });
  project(c);
  const done = c.send('codex', 'one');
  await waitFor(() => c.state().approval);
  c.queue('codex', 'later');
  c.sendQueuedNow();
  assert.equal(c.state().queued.now, true);
  assert.ok(!texts(c).includes('later'));
  c.unqueue();
  c.answer(c.state().approval.id, false);
  await done;
  assert.equal(c.state().queued, null);
});

test('queue: after Stop the message waits, stays with its chat, and sends when asked', async () => {
  let mode = 'hang';
  const s = setup({ mode: () => mode });
  project(s.c);
  const done = s.c.send('codex', 'long');
  await waitFor(() => s.prompts().length === 1);
  s.c.queue('codex', 'after');
  s.c.stop();
  await done;
  assert.equal(s.prompts().length, 1);
  assert.equal(s.c.state().queued.held, true);
  const first = s.c.state().chatId;
  s.c.newChat();
  assert.equal(s.c.state().queued, null);
  s.c.openChat(first);
  mode = 'ok';
  await s.c.sendQueuedNow();
  assert.match(s.prompts()[1].prompt, /after$/);
  assert.equal(s.c.state().queued, null);
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

test('a pasted picture is saved and handed to each AI', async () => {
  const s = setup();
  project(s.c);
  await s.c.send('claude', '', [PNG]);
  const [message] = s.c.state().messages;
  const file = join(s.data, 'images', s.c.state().chatId, message.images[0]);
  assert.deepEqual(new Uint8Array(readFileSync(file)), PNG);
  assert.equal(message.text, 'See the attached picture.');
  assert.ok(s.prompts()[0].prompt.includes(file));
  // Claude may only read that folder; it is not added as a working folder.
  const folder = join(s.data, 'images', s.c.state().chatId).replaceAll('\\', '/').replace(/^(\w):/, (_, d) => d.toLowerCase());
  assert.deepEqual(s.prompts()[0].allow, [`Read(//${folder}/**)`]);
  assert.ok(!s.prompts()[0].command.includes('--add-dir'));
  await s.c.send('codex', 'and you?'); // Codex had not seen it
  assert.deepEqual(JSON.parse(readFileSync(s.log + '.input', 'utf8'))[1], { type: 'localImage', path: file });
  await s.c.send('codex', 'again');
  assert.equal(JSON.parse(readFileSync(s.log + '.input', 'utf8')).length, 1); // not sent twice
});

test('only real pictures are accepted, and nothing is locked or sent otherwise', async () => {
  const s = setup();
  project(s.c);
  await assert.rejects(s.c.send('claude', 'x', [new Uint8Array([77, 90, 0, 0])]), /Only PNG/);
  await assert.rejects(s.c.send('claude', 'x', Array(11).fill(PNG)), /up to 10 attachments/);
  assert.equal(s.prompts().length, 0);
  assert.equal(s.c.state().lock, null);
});

test('file links: pages and pictures open anywhere, other documents only inside the project', () => {
  const dir = temp();
  const outside = temp();
  for (const f of [join(dir, 'a.md'), join(dir, 'run.js'), join(dir, 'x.exe'), join(outside, 'b.html'), join(outside, 'c.md'), join(outside, 'run.bat')]) writeFileSync(f, 'x');
  for (const f of [join(dir, 'a.md'), join(outside, 'b.html')]) assert.equal(fileAction(f, dir).open, true, f);
  for (const f of [join(dir, 'run.js'), join(dir, 'x.exe'), join(outside, 'c.md'), join(outside, 'run.bat'), dir]) assert.equal(fileAction(f, dir).open, false, f);
  for (const f of ['\\\\server\\share\\a.html', 'a.html', join(dir, 'missing.html'), join(outside, 'b.html') + ':x.exe']) assert.equal(fileAction(f, dir), null, f);
});

test('Auto is off unless turned on, and applies to that chat only', async () => {
  const s = setup();
  project(s.c);
  const mode = () => s.prompts().at(-1).command.match(/--permission-mode (\S+)/)[1];
  await s.c.send('claude', 'one');
  assert.equal(mode(), 'default');
  s.c.setAuto(true);
  await s.c.send('claude', 'two');
  assert.equal(mode(), 'auto');
  s.c.newChat();
  assert.equal(s.c.state().auto, false);
  await s.c.send('claude', 'three');
  assert.equal(mode(), 'default');
});

test('the real model and effort are shown once the AI reports them', async () => {
  const { c } = setup();
  project(c);
  assert.equal(c.state().used.claude, null);
  await c.send('claude', 'one');
  assert.deepEqual(c.state().used.claude, { model: 'Haiku', effort: 'medium' });
  await c.send('codex', 'two');
  assert.equal(c.state().used.codex.model, 'fake-codex-model');
  c.chooseModel('claude', 'opus');
  assert.equal(c.state().used.claude, null);
});

test('a new chat names the model and effort that Default last meant', async () => {
  const { c, data } = setup();
  const dir = project(c);
  await c.send('claude', 'one');
  c.newChat();
  assert.deepEqual(c.state().used.claude, { model: 'Haiku', effort: 'medium' });
  c.chooseModel('claude', 'opus'); // a different choice has not been reported yet
  assert.equal(c.state().used.claude, null);
  const again = setup({ data });
  again.c.openFolder(dir);
  assert.equal(again.c.state().used.claude.model, 'Haiku');
});

test('a job Claude gives Codex is listed as one of Mocha’s tasks', async () => {
  const { c } = setup({ mode: () => 'codex-job' });
  project(c);
  await c.send('claude', 'make a mockup');
  assert.deepEqual(c.state().tasks.map((t) => [t.who, t.n, t.title, t.status]),
    [['claude', 1, 'make a mockup', 'done'], ['codex', 1, 'Draw the icons', 'done']]);
});

test('a project can be renamed in the app without touching its folder', () => {
  const { c, data } = setup();
  const dir = project(c);
  const { id, name } = c.state().projects[0];
  c.renameProject(id, '  Coffee app  ');
  assert.equal(c.state().projects[0].name, 'Coffee app');
  assert.equal(setup({ data }).c.state().projects[0]?.name ?? 'Coffee app', 'Coffee app');
  assert.equal(c.state().folder, dir);
  c.renameProject(id, '');
  assert.equal(c.state().projects[0].name, name);
});

test('preferences go to each AI once per session, and again after a change', async () => {
  const { c, prompts } = setup();
  project(c);
  c.savePreferences('Be brief.');
  await c.send('codex', 'one');
  assert.match(prompts().at(-1).prompt, /<preferences>\nBe brief\./);
  await c.send('codex', 'two');
  assert.equal(prompts().at(-1).prompt, 'two');
  await c.send('claude', 'three');
  assert.match(prompts().at(-1).prompt, /Be brief\./);
  c.savePreferences('Be thorough.');
  await c.send('codex', 'four');
  assert.match(prompts().at(-1).prompt, /Be thorough\./);
  c.savePreferences('');
  await c.send('codex', 'five');
  assert.match(prompts().at(-1).prompt, /cleared their preferences/);
});

test('steps are described in everyday words, not commands', () => {
  assert.equal(plainStep('Edit', 'C:\\x\\src\\style.css'), 'editing style.css');
  assert.equal(plainStep('Grep', 'is working|Steps'), 'searching the code');
  assert.equal(plainStep('Bash', 'npm test', 'Run the tests'), 'run the tests');
  assert.equal(plainStep('Bash', 'rm x'), 'running a command');
});

test('quick chat opens a ready chat in its own folder, and does not trust one with settings in it', () => {
  const { c, data } = setup();
  const folder = join(data, 'quick');
  c.quickChat(folder);
  assert.equal(c.state().trusted, true);
  assert.equal(c.state().projects[0].name, 'Quick chat');
  const other = join(data, 'quick2');
  mkdirSync(join(other, '.claude'), { recursive: true });
  c.quickChat(other);
  assert.equal(c.state().trusted, false);
});

test('a chat can be archived, brought back and deleted', async () => {
  const { c } = setup();
  project(c);
  await c.send('claude', 'one');
  const id = c.state().chatId;
  c.archiveChat(id, true);
  assert.notEqual(c.state().chatId, id);
  assert.equal(c.state().trusted, true);
  assert.equal(c.state().chats.find((x) => x.id === id).archived, true);
  c.archiveChat(id, false);
  c.openChat(id);
  c.deleteChat(id);
  assert.ok(!c.state().chats.some((x) => x.id === id));
  assert.equal(c.state().trusted, true);
});

test('a project can have its own picture, checked by its bytes', () => {
  const { c } = setup();
  project(c);
  const { id } = c.state().projects[0];
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  c.setProjectPicture(id, png);
  const first = c.state().projects[0].picture;
  assert.match(first, /^file:.*\.png$/);
  c.setProjectPicture(id, png);
  assert.notEqual(c.state().projects[0].picture, first); // a new name, so no stale copy shows
  assert.throws(() => c.setProjectPicture(id, Buffer.from('not a picture')), /Only PNG/);
  c.setProjectPicture(id, null);
  assert.equal(c.state().projects[0].picture, null);
});

test('the changes view lists edited and new files since the last commit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rd-changes-'));
  assert.match((await projectChanges(dir)).error, /not a Git repository/);
  const run = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args]);
  run('init', '-q');
  writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n');
  assert.equal((await projectChanges(dir)).added, 2); // no commit yet
  run('add', '.');
  run('commit', '-qm', 'first');
  assert.deepEqual((await projectChanges(dir)).files, []);
  writeFileSync(join(dir, 'a.txt'), 'one\nthree\n');
  writeFileSync(join(dir, 'new file.txt'), '++x\n');
  const now = await projectChanges(dir);
  assert.deepEqual(now.files.map((f) => [f.path, f.status, f.added, f.removed]), [['a.txt', 'changed', 1, 1], ['new file.txt', 'new', 1, 0]]);
});

test('the editor marks each file the way Git sees it, also from a folder inside the repository', async () => {
  const top = mkdtempSync(join(tmpdir(), 'rd-marks-'));
  const dir = join(top, 'app');
  mkdirSync(join(dir, 'sub'), { recursive: true });
  const run = (...args) => execFileSync('git', ['-C', top, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { stdio: 'pipe' });
  const put = (name, text) => writeFileSync(join(dir, name), text);
  run('init', '-q');
  for (const name of ['edited.txt', 'staged.txt', 'gone.txt', 'old.txt', 'sub/sent.txt']) put(name, `${name}\n`);
  writeFileSync(join(top, '.gitignore'), 'skipped/\n');
  run('add', '.');
  run('commit', '-qm', 'first');
  const remote = mkdtempSync(join(tmpdir(), 'rd-remote-'));
  execFileSync('git', ['init', '-q', '--bare', remote]);
  run('remote', 'add', 'origin', remote);
  run('push', '-qu', 'origin', 'HEAD');
  put('sub/sent.txt', 'committed only\n');
  run('commit', '-qam', 'second');
  put('edited.txt', 'two\n');
  put('staged.txt', 'two\n');
  run('add', 'app/staged.txt');
  run('rm', '-q', 'app/gone.txt');
  run('mv', 'app/old.txt', 'app/moved.txt');
  put('added.txt', 'x\n');
  run('add', 'app/added.txt');
  put('loose file.txt', 'x\n');
  mkdirSync(join(dir, 'skipped'));
  put('skipped/a.txt', 'x\n');
  writeFileSync(join(top, 'outside.txt'), 'x\n');
  const now = await fileMarks(dir);
  assert.deepEqual(Object.fromEntries(now.files.map((f) => [f.path, f.mark])), {
    'added.txt': 'A', 'edited.txt': 'M', 'gone.txt': 'D', 'loose file.txt': 'U', 'moved.txt': 'R', 'staged.txt': 'M', 'sub/sent.txt': '↑',
  });
  assert.equal(now.files.find((f) => f.path === 'staged.txt').note, 'Modified · staged');
  assert.deepEqual(now.ignored, ['skipped']);
  assert.deepEqual(await fileMarks(mkdtempSync(join(tmpdir(), 'rd-plain-'))), { files: [], ignored: [] });
});

test('a conflict is marked, and a folder shows the most pressing mark inside it', () => {
  assert.equal(readMarks('UU a.js\0').files[0].mark, '!');
  const folders = folderMarks([{ path: 'a/b/x', mark: '↑' }, { path: 'a/b/y', mark: 'U' }, { path: 'a/z', mark: 'D' }, { path: 'c/d', mark: '!' }, { path: 'c/e', mark: 'M' }]);
  assert.deepEqual(Object.fromEntries(folders), { a: 'M', 'a/b': 'U', c: '!' });
});

test('risky commands are recognised in Bash and PowerShell', () => {
  for (const c of ['rm -rf build', 'cd x && git reset --hard', 'git push -f origin main', 'git clean -fd', 'npx prisma migrate deploy']) assert.ok(classify(c), c);
  for (const c of ['Remove-Item -Recurse -Force .\\build', 'rm -r -fo dist', 'rd /s /q out']) assert.ok(classify(c, true), c);
  for (const c of ['dir', 'rm file.txt', 'git status', 'git clean -n', 'git push', 'echo migrate']) assert.equal(classify(c), null, c);
  assert.equal(classify('Remove-Item notes.txt', true), null);
});

test('a risky delete says how much would go', async () => {
  const dir = temp();
  mkdirSync(join(dir, 'build'));
  writeFileSync(join(dir, 'build', 'a'), 'x');
  writeFileSync(join(dir, 'build', 'b'), 'y');
  assert.match((await measure(classify('rm -rf build'), dir)).summary, /^delete 2 files/);
  assert.match((await measure(classify('rm -rf nothing'), dir)).summary, /no file matches/);
});

for (const allow of [true, false]) {
  test(`a risky command waits for you and is ${allow ? 'run' : 'refused'} as you choose; others are left alone`, async () => {
    const { c } = setup({ mode: () => 'risky' });
    project(c);
    const done = c.send('claude', 'clean up');
    await waitFor(() => c.state().approval);
    assert.match(c.state().approval.title, /Risky command/);
    c.answer(c.state().approval.id, allow);
    await done;
    assert.ok(c.state().messages.some((m) => m.text === `safe:true risky:${allow ? 'allow' : 'deny'}`));
  });
}

test('keep warm sends only when the cache is about to expire', async () => {
  const { c, prompts } = setup();
  project(c);
  await c.send('claude', 'hello');
  const used = c.state().cache.at;
  const messages = c.state().messages.length;
  c.setKeepWarm(6);
  c.tick(used + 10 * 60000);
  assert.equal(c.pinging, null);
  c.tick(used + 55 * 60000);
  await c.pinging;
  assert.match(prompts().at(-1).prompt, /keep-warm/);
  assert.equal(c.state().messages.length, messages); // nothing is added to your chat
  c.tick(c.state().cache.at + 61 * 60000); // already cold: left alone
  assert.equal(c.pinging, null);
});

test('edits are numbered for replay and helper usage is added up', () => {
  const dir = temp();
  const path = join(dir, 'a.txt');
  writeFileSync(path, 'one\nTWO\nthree\n');
  const edit = editOf('Edit', { file_path: path, old_string: 'two', new_string: 'TWO' });
  assert.deepEqual(edit.lines.map((l) => [l.n, l.mark, l.text]), [[2, '-', 'two'], [2, '+', 'TWO']]);
  const log = join(dir, 't.jsonl');
  const line = JSON.stringify({ message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 1000000, output_tokens: 0 } } });
  writeFileSync(log, `${line}\n${line}\n`);
  assert.deepEqual(agentUsage(log), { model: 'claude-sonnet-5-5', tokens: 1000000, cost: 2 });
});

test('each project keeps its own board, and a bad card is refused', () => {
  const { c, data } = setup();
  const dir = project(c);
  const card = { id: 'a1', title: ' Fix the rail ', note: '', stage: 'todo' };
  c.saveBoard(c.state().chatId, [card]);
  assert.throws(() => c.saveBoard(c.state().chatId, [{ ...card, stage: 'nowhere' }]), /could not be saved/);
  project(c);
  assert.deepEqual(c.state().board, []);
  const again = setup({ data }).c;
  again.openFolder(dir);
  assert.deepEqual(again.state().board, [{ ...card, title: 'Fix the rail' }]);
});

test('a card added to the board file shows without a restart', async () => {
  const { c, data } = setup();
  project(c);
  c.saveBoard(c.state().chatId, [{ id: 'a1', title: 'first', note: '', stage: 'todo' }]);
  const [file] = readdirSync(join(data, 'boards'));
  writeFileSync(join(data, 'boards', file), JSON.stringify([{ id: 'b2', title: 'from outside', note: '', stage: 'todo' }]));
  await waitFor(() => c.state().board[0]?.title === 'from outside');
});

const folderWith = (w) => { const d = temp(); w.openFolder(d); w.active.trust(); return d; };
const statuses = (w) => Object.fromEntries(w.state().projects.map((p) => [p.folder, p.status]));

for (const agent of ['claude', 'codex']) {
  test(`${agent}: two projects run at once, and each keeps its own question and reply`, async () => {
    const { c: w } = setup({ App: Workspace, mode: () => 'approval' });
    const one = folderWith(w);
    const first = w.active;
    const doneOne = first.send(agent, 'from one');
    await waitFor(() => first.state().approval);
    const two = folderWith(w);
    const second = w.active;
    assert.notEqual(second, first);
    assert.equal(statuses(w)[one], 'needs');
    assert.deepEqual(w.state().messages, []);
    const doneTwo = second.send(agent, 'from two');
    await waitFor(() => second.state().approval);
    assert.ok(first.run && second.run);
    second.answer(second.state().approval.id, true);
    await doneTwo;
    first.answer(first.approvals[0].id, true);
    await doneOne;
    assert.equal(statuses(w)[one], 'done'); // not looked at yet
    assert.equal(statuses(w)[two], null);
    w.openFolder(one);
    assert.equal(w.active, first);
    assert.equal(statuses(w)[one], null);
    assert.ok(w.state().messages.some((m) => m.text === 'from one'));
    assert.ok(!w.state().messages.some((m) => m.text === 'from two'));
    assert.equal(w.others.length, 0); // a project with nothing going on is let go
  });
}

test('projects share settings, one lock list, and stop together', async () => {
  const { c: w } = setup({ App: Workspace, mode: () => 'approval' });
  const parent = folderWith(w);
  const first = w.active;
  const done = first.send('claude', 'hello');
  await waitFor(() => first.state().approval);
  const inside = join(parent, 'inside');
  mkdirSync(inside);
  w.openFolder(inside);
  w.active.trust();
  await assert.rejects(w.active.send('claude', 'same files'), /locked/);
  w.active.savePreferences('Be brief.');
  assert.equal(first.state().preferences, 'Be brief.');
  assert.equal(w.running, true);
  w.stop();
  await done;
  assert.equal(w.running, false);
  assert.equal(statuses(w)[parent], 'failed');
});

test('a job for another AI is recognised behind a time limit or a variable', () => {
  for (const command of ['codex exec "x"', 'cd a && codex.cmd exec "x"', 'S="C:/t"; cd "$S" && timeout 480 codex exec "x"', 'timeout -k 5 10m codex exec "x"', 'FOO=1 codex exec "x"']) assert.equal(jobOf(command), 'codex', command);
  assert.equal(jobOf('timeout 60 agy --sandbox -p "x"'), 'agy');
  for (const command of ['echo codex exec', 'grep "timeout 5 codex exec" log', 'codex --version', 'agy --help']) assert.equal(jobOf(command), null, command);
});

test('checking a Claude sign-in also reads its usage, unless that would have cost a turn', async () => {
  let mode = 'ok';
  const { c } = setup({ mode: () => mode });
  await c.checkAccount('claude', 'default');
  const { five, seven } = c.state().claudeLimits.default;
  assert.deepEqual([five.percent, seven.percent], [47, 54]);
  assert.ok(five.resets > 0 && seven.resets > 0);
  mode = 'billed';
  delete c.limits.default;
  await c.checkAccount('claude', 'default');
  assert.equal(c.state().claudeLimits.default, undefined);
});

test('a card notes the day it was completed, and keeps it until it is reopened', async () => {
  const { c } = setup();
  project(c);
  const id = c.state().chatId;
  const card = { id: 'a', title: 'A feature', note: '', stage: 'todo' };
  c.saveBoard(id, [card]);
  c.saveBoard(id, [{ ...card, stage: 'done' }]);
  const { doneAt } = c.state().board[0];
  assert.ok(Date.now() - doneAt < 5000);
  c.saveBoard(id, [{ ...card, title: 'Renamed', stage: 'done' }]);
  assert.equal(c.state().board[0].doneAt, doneAt);
  c.saveBoard(id, [card]);
  assert.equal(c.state().board[0].doneAt, undefined);
});

test('an AI is told about the board once, and again when its open cards change', async () => {
  const { c, raw } = setup();
  project(c);
  await c.send('codex', 'one');
  await c.send('codex', 'two');
  c.saveBoard(c.state().chatId, [{ id: 'a1', title: 'Fix the rail', note: '', stage: 'todo' }]);
  await c.send('codex', 'three');
  const [first, second, third] = raw().map((p) => p.prompt);
  assert.match(first, /<brewhouse_board>[\s\S]*no cards waiting[\s\S]*one$/);
  assert.equal(second, 'two');
  assert.match(third, /a1 \(todo\) "Fix the rail"/);
});

test('a board block in a reply adds and moves cards, and never removes one', () => {
  const { c } = setup();
  project(c);
  c.saveBoard(c.state().chatId, [{ id: 'a1', title: 'Fix the rail', note: '', stage: 'todo' }]);
  const reply = 'Done.\n\n```brewhouse-board\n[{"add":"Search"},{"add":"fix the rail"},{"move":"a1","stage":"done"},{"move":"nope","stage":"done"},{"remove":"a1"}]\n```\n';
  const { text, changes } = takeBoardBlocks(reply);
  assert.equal(text, 'Done.');
  assert.deepEqual(c.changeBoard(c.project.key, changes), ['Added to todo: Search', 'Moved to done: Fix the rail']);
  const [first, second] = c.state().board;
  assert.ok(first.stage === 'done' && first.doneAt);
  assert.equal(second.title, 'Search');
  assert.equal(takeBoardBlocks('```brewhouse-board\nnot a list\n```').text, '```brewhouse-board\nnot a list\n```');
});

test('search finds words in any project, and opening a hit goes to that chat', async () => {
  const { c: w } = setup({ App: Workspace });
  const one = folderWith(w);
  await w.active.send('claude', 'the purple giraffe');
  const wanted = w.active.project.id;
  folderWith(w);
  assert.deepEqual(w.active.search('g'), []);
  const [hit] = w.active.search('GIRAFFE');
  assert.equal(hit.match, 'giraffe');
  assert.equal(hit.chatId, wanted);
  w.openHit(hit.chatId);
  assert.equal(w.state().folder, one);
});

test('you are told when a project needs you and when its reply ends, but not after stopping it', async () => {
  const alerts = [];
  let mode = 'approval';
  const { c: w } = setup({ App: Workspace, mode: () => mode });
  w.onAlert = (a) => alerts.push([a.kind, a.agent, a.active]);
  folderWith(w);
  const first = w.active;
  const done = first.send('codex', 'hello');
  await waitFor(() => first.state().approval);
  first.answer(first.state().approval.id, true);
  await done;
  assert.deepEqual(alerts, [['needs', 'codex', true], ['done', 'codex', true]]);
  alerts.length = 0;
  mode = 'hang';
  const stopped = first.send('codex', 'again');
  await waitFor(() => first.run?.handle);
  first.stop();
  await stopped;
  assert.deepEqual(alerts, []);
});

test('a chat that starts with a reply is titled by your words, not the quote', async () => {
  const { c } = setup();
  project(c);
  await c.send('claude', '> Replying to Codex: something long\n\nfix the rail');
  assert.equal(c.state().chats[0].title, 'fix the rail');
});

test('Gemini answers read-only, continues its conversation and is given the others\' messages', async () => {
  const { c, data, prompts, log } = setup();
  project(c);
  await c.send('claude', 'first');
  await c.send('agy', 'second');
  await c.send('agy', 'third');
  const [, second, third] = prompts().map((p) => p.prompt);
  assert.match(second, /\[Latte \(Claude\)\] reply from claude[\s\S]*second$/);
  assert.equal(third, 'third');
  const [one, two] = readFileSync(log + '.commands', 'utf8').trim().split('\n');
  assert.match(one, /--settings ".*agy-readonly\.json" --sandbox/);
  assert.ok(!one.includes('--conversation') && !one.includes('dangerously'));
  assert.match(two, /--conversation 11111111-2222-3333-4444-555555555555/);
  assert.deepEqual(JSON.parse(readFileSync(join(data, 'agy-readonly.json'), 'utf8')).permissions.deny, ['write_file(*)', 'command(*)', 'mcp(*)', 'execute_url(*)']);
  assert.equal(c.state().messages.at(-1).text, 'reply from `note`');
  assert.equal(c.state().activity.at(-1).status, 'denied');
  assert.equal(c.state().lock, null);
});

test('Gemini is sent nothing when it reports looser permissions', async () => {
  const { c, prompts } = setup({ mode: () => 'badsettings' });
  project(c);
  await c.send('agy', 'hello');
  assert.deepEqual(prompts(), []);
  assert.match(c.state().messages.at(-1).text, /Not sent: Antigravity reported different permission settings/);
});

test('Gemini usage and models come from Antigravity, and it keeps to one account', async () => {
  const { c } = setup();
  project(c);
  await c.checkAccount('agy', 'default');
  assert.equal(c.state().checks['agy:default'], 'Signed in: Google account\n7 day limit: 7% used, resets 2026-12-18T07:22:27Z');
  await c.loadModels('agy');
  c.chooseModel('agy', 'gemini-small');
  assert.equal(c.state().model.agy, 'gemini-small');
  assert.throws(() => c.addAccount('agy', 'Second', 'Personal'), /one account/);
});

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// One request to the phone server, with any headers a test needs.
const ask = (phone, path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port: phone.port, path, method, headers: { host: `127.0.0.1:${phone.port}`, ...headers } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => resolve({ status: res.statusCode, text, cookie: res.headers['set-cookie']?.[0] }));
  });
  req.on('error', reject);
  req.end(body);
});
const pair = (phone, code, headers = {}) => ask(phone, '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ code }) });

async function phoneSetup(extra = {}) {
  const source = { home: () => ({ projects: [] }), project: () => null, chat: () => null };
  const phone = new PhoneAccess({ dir: temp(), root: ROOT, source, address: () => '127.0.0.1', port: 0, ...extra });
  await phone.turnOn();
  return phone;
}

test('the music remote is for paired phones only, and only for playing music', async () => {
  const did = [];
  const music = { now: async () => ({ title: 'Universe' }), picture: async () => '',
    act: async (...a) => { did.push(a); }, call: async (...a) => { did.push(a); return 'found'; } };
  const phone = await phoneSetup({ music, listComputers: async () => [] });
  try {
    const post = (body, cookie) => ask(phone, '/api/music', { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie && { cookie }) }, body: JSON.stringify(body) });
    assert.equal((await ask(phone, '/api/music')).status, 401);
    assert.equal((await ask(phone, '/api/music/computers')).status, 401);
    assert.equal((await post({ op: 'toggle' })).status, 401);
    phone.newCode();
    const cookie = (await pair(phone, phone.status().code)).cookie.split(';')[0];
    assert.match((await ask(phone, '/api/music', { headers: { cookie } })).text, /Universe/);
    for (const op of ['rate', 'add', 'stop', 'copy', 'art', 'constructor']) assert.equal((await post({ op, args: {} }, cookie)).status, 403, op);
    assert.equal((await post({ op: 'browse', args: { browseId: 'FEmusic_history' } }, cookie)).status, 403);
    assert.deepEqual(did, []);
    assert.equal((await post({ op: 'volume', value: 0.4 }, cookie)).status, 200);
    assert.equal((await post({ op: 'search', args: { query: 'seasons', continuation: 'x' } }, cookie)).status, 200);
    assert.deepEqual(did, [['volume', 0.4], ['search', { query: 'seasons' }]]);
  } finally { phone.close(); }
});

test('the music remote lists your Windows computers, not your phone', () => {
  const status = {
    Self: { HostName: 'MSI', OS: 'windows', DNSName: 'msi.tail1.ts.net.', TailscaleIPs: ['100.64.0.1'] },
    Peer: { a: { HostName: 'DESKTOP-ABC123', OS: 'windows', Online: false, DNSName: 'desktop-abc123.tail1.ts.net.', TailscaleIPs: ['100.64.0.2'] },
      b: { HostName: 'phone', OS: 'android', Online: true, DNSName: 'phone.tail1.ts.net.', TailscaleIPs: ['100.64.0.3'] } },
  };
  assert.deepEqual(computersIn(status, { secure: true, port: 47821 }), [
    { name: 'MSI', here: true, online: true, url: 'https://msi.tail1.ts.net:47821', label: 'Laptop' },
    { name: 'DESKTOP-ABC123', here: false, online: false, url: 'https://desktop-abc123.tail1.ts.net:47821', label: 'PC' },
  ]);
  assert.equal(computersIn(status, { secure: false, port: 1 })[1].url, 'http://100.64.0.2:1');
});

test('the release card reads only a well-formed build, and notices one that was stopped', () => {
  const folder = temp();
  assert.equal(releaseStatus(folder), null);
  mkdirSync(join(folder, 'release'));
  const write = (more) => writeFileSync(join(folder, 'release', '.progress.json'), JSON.stringify({ state: 'running', stage: 'installer', version: '0.5.1', previous: '0.5.0', startedAt: 1000, stageAt: 2000, pid: 42, ...more }));
  write({});
  assert.equal(releaseStatus(folder, () => true).state, 'running');
  assert.equal(releaseStatus(folder, () => false).state, 'failed');
  write({ state: 'done' });
  assert.equal(releaseStatus(folder, () => false).state, 'done');
  const notes = join(folder, 'release', '.notes.md');
  assert.equal(releaseStatus(folder, () => false).notes, '');
  writeFileSync(notes, '## New\n- a thing\n');
  assert.equal(releaseStatus(folder, () => false).notes, '## New\n- a thing');
  write({ state: 'done', startedAt: Date.now() + 60000 });
  assert.equal(releaseStatus(folder, () => false).notes, '', 'notes from an earlier build are not shown');
  write({ version: '../../x' });
  assert.equal(releaseStatus(folder), null);
  write({ stage: 'publish' });
  assert.equal(releaseStatus(folder), null);
  const pkg = (to) => writeFileSync(join(folder, 'package.json'), JSON.stringify({ build: { publish: [to] } }));
  pkg({ provider: 'github', owner: 'someone', repo: 'app-releases' });
  assert.equal(releasePage(folder), 'https://github.com/someone/app-releases/releases/new');
  pkg({ provider: 'github', owner: 'evil.example/x?', repo: 'r' });
  assert.equal(releasePage(folder), null);
});

test('quick chat works on a computer that has never had its folder', async () => {
  const { Workspace } = await import('../src/core/workspace.js');
  const folder = join(temp(), 'Brewhouse Quick Chat');
  let opened = false;
  const fake = { active: { queued: new Map(), newChat() {} }, make() {}, activate() {}, changed() {}, all: () => [], go: Workspace.prototype.go };
  fake.active.quickChat = () => { opened = true; };
  Workspace.prototype.quickChat.call(fake, folder);
  assert.ok(opened && existsSync(folder));
});

test("a theme is kept with its pictures, and survives being exported and imported", () => {
  const themes = new Themes(temp());
  assert.equal(themes.activeId(), "espresso");
  const id = themes.create({ name: "Mine", colours: { accent: "#ff0080" }, names: { claude: "Biscuit" } });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
  themes.setPicture(id, "claude-idle", png);
  themes.use(id);
  assert.equal(themes.activeId(), id);
  const copy = themes.imported(themes.exported(id));
  assert.notEqual(copy, id);
  assert.equal(themes.own().find((t) => t.id === copy).names.claude, "Biscuit");
  assert.match(themes.pictures(copy)["claude-idle"], /^data:image\/png;base64,/);
  themes.remove(id);
  assert.equal(themes.activeId(), "espresso", "removing the theme in use goes back to the usual look");
});

test("a theme file from someone else cannot bring anything but colours, names and pictures", () => {
  const themes = new Themes(temp());
  assert.throws(() => themes.imported("{}"), /not a Brewhouse theme/);
  assert.throws(() => themes.imported(JSON.stringify({ brewhouseTheme: 1, pictures: { avatar: Buffer.from("<script>").toString("base64") } })), /not a PNG/);
  assert.equal(themes.own().length, 0, "a theme that could not be imported is not left behind");
  assert.throws(() => themes.folder("../.."), /no longer there/);
  const id = themes.create();
  assert.throws(() => themes.setPicture(id, "../../evil", Buffer.alloc(4)), /not a picture a theme has/);
  const clean = cleanTheme({ colours: { bg: "red; } body { display: none" }, dim: 999, blur: -5 });
  assert.deepEqual([clean.colours.bg, clean.dim, clean.blur], [DEFAULT_COLOURS.bg, 100, 0]);
});

test("recolouring moves the browns to the theme and leaves meaningful colours alone", () => {
  const same = mapper(DEFAULT_COLOURS);
  for (const hex of ["#211815", "#1a1210", "#f6e9d8"]) assert.equal(same(hex), hex);
  const latte = mapper(PRESETS.find((p) => p.id === "latte").colours);
  assert.equal(latte("#211815"), "#f7efe3");
  assert.equal(latte("#f6e9d8"), "#35241b");
  assert.equal(latte("#000a"), "#000a");
  assert.equal(latte("#2f7d4f"), "#2f7d4f");
  const css = themeCss(".x { color: #f6e9d8; background: #211815; }", cleanTheme(PRESETS[3]), {});
  assert.match(css, /\.x \{ color: #35241b; background: #f7efe3; \}/);
});

test('phone access waits for Tailscale at startup, then gives up', async () => {
  const source = { home: () => ({ projects: [] }), project: () => null, chat: () => null };
  let host = null;
  const phone = new PhoneAccess({ dir: temp(), root: ROOT, source, address: () => host, port: 0, retry: 20, wait: 10000 });
  try {
    await phone.turnOn();
    assert.equal(phone.status().listening, false);
    assert.match(phone.status().error, /Waiting for Tailscale/);
    host = '127.0.0.1'; // Tailscale has its address now
    for (let i = 0; i < 50 && !phone.status().listening; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(phone.status().listening, true, 'it started by itself');
    assert.equal(phone.status().error, null);
  } finally { phone.turnOff(); }

  let clock = 0;
  const late = new PhoneAccess({ dir: temp(), root: ROOT, source, address: () => null, port: 0, retry: 20, wait: 1000, now: () => clock });
  try {
    await late.turnOn();
    assert.match(late.status().error, /Waiting for Tailscale/);
    clock = 1000;
    await late.listen();
    assert.match(late.status().error, /was not found/);
    assert.equal(late.waiting, null, 'no more tries');
    late.turnOff();
    assert.equal(late.status().error, null);
  } finally { late.turnOff(); }
});

test('the phone is paired once with a code, and reads nothing without it', async () => {
  let clock = 1000;
  const phone = await phoneSetup({ now: () => clock });
  try {
    assert.equal((await ask(phone, '/api/home')).status, 401);
    assert.equal((await pair(phone, '000000')).status, 403, 'no code was made yet');
    phone.newCode();
    const { code } = phone.status();
    assert.equal((await pair(phone, code, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await pair(phone, code, { 'content-type': 'text/plain' })).status, 403);
    const paired = await pair(phone, code);
    assert.equal(paired.status, 200);
    assert.match(paired.cookie, /HttpOnly; SameSite=Strict/);
    const cookie = paired.cookie.split(';')[0];
    assert.equal((await ask(phone, '/api/home', { headers: { cookie } })).status, 200);
    assert.equal((await pair(phone, code)).status, 403, 'a code works once');
    assert.ok(!readFileSync(phone.path, 'utf8').includes(cookie.split('=')[1]), 'only a hash is saved');
    phone.remove(phone.status().devices[0].id);
    assert.equal((await ask(phone, '/api/home', { headers: { cookie } })).status, 401);

    phone.newCode();
    const right = phone.status().code;
    for (let i = 0; i < 5; i++) await pair(phone, right === '111111' ? '222222' : '111111');
    assert.equal((await pair(phone, right)).status, 403, 'the code is gone after five wrong tries');
    phone.newCode();
    const late = phone.status().code;
    clock += 6 * 60 * 1000;
    assert.equal((await pair(phone, late)).status, 403, 'the code runs out');
  } finally { phone.close(); }
});

test('the phone server answers only its own address and its own files', async () => {
  const phone = await phoneSetup();
  try {
    assert.equal((await ask(phone, '/', { headers: { host: `evil.example:${phone.port}` } })).status, 403);
    assert.match((await ask(phone, '/')).text, /Brewhouse/);
    assert.equal((await ask(phone, '/characters/latte-idle.png')).status, 200);
    for (const path of ['/phone.json', '/characters/../phone.json', '/..%2fpackage.json']) assert.equal((await ask(phone, path)).status, 401);
    assert.equal((await ask(phone, '/api/home', { method: 'DELETE' })).status, 405);
  } finally { phone.turnOff(); }
  assert.equal(phone.status().listening, false);
});

test('only a Tailscale address is used', () => {
  const v4 = (address) => [{ family: 'IPv4', address }];
  assert.equal(tailscaleAddress({ 'Wi-Fi': v4('192.168.1.5'), Tailscale: v4('100.71.0.9') }), '100.71.0.9');
  assert.equal(tailscaleAddress({ 'Wi-Fi': v4('100.71.0.9') }), null);
});

test('the phone reads chats without folder paths', async () => {
  const { c: w } = setup({ App: Workspace });
  const folder = temp();
  w.openFolder(folder);
  w.active.trust();
  await w.active.send('claude', 'hello phone');
  const [p] = w.home().projects;
  assert.equal(p.group, null);
  assert.deepEqual(Object.keys(w.home().usage), ['claude', 'codex', 'agy']); // for the rings on the home screen
  const [chat] = w.project(p.id).chats;
  const read = w.chat(chat.id);
  assert.deepEqual(read.messages.map((m) => m.from), ['user', 'claude']);
  assert.equal(read.running, null);
  assert.equal(w.chat('../../phone'), null);
  const all = JSON.stringify([w.home(), w.project(p.id), read]);
  assert.ok(!all.includes(JSON.stringify(folder).slice(1, -1)));
});

test('projects can be reordered and grouped on the rail', () => {
  const ids = ['aa', 'bb', 'cc', 'dd'];
  assert.deepEqual(arrange([], ids), ids);
  let rail = moveRail(ids, 'dd', 'aa', 'before');
  assert.deepEqual(rail, ['dd', 'aa', 'bb', 'cc']);
  rail = moveRail(rail, 'cc', 'aa', 'into', 'g1');
  assert.deepEqual(rail, ['dd', { id: 'g1', name: '', open: true, projects: ['aa', 'cc'] }, 'bb']);
  rail = moveRail(rail, 'bb', 'cc', 'before');
  assert.deepEqual(rail[1].projects, ['aa', 'bb', 'cc']);
  assert.equal(moveRail(rail, 'g1', 'bb', 'into', 'g2'), rail, 'a group does not go into itself');
  assert.deepEqual(moveRail(rail, 'g1', 'dd', 'before')[0].id, 'g1');
  assert.deepEqual(ungroup(rail, 'g1'), ['dd', 'aa', 'bb', 'cc']);
  assert.deepEqual(moveRail(moveRail(['aa', { id: 'g1', name: '', open: true, projects: ['bb'] }], 'bb', 'aa', 'after'), 'aa', null), ['bb', 'aa'], 'an emptied group is gone');
  assert.deepEqual(arrange(rail, ['aa', 'ee']), [{ id: 'g1', name: '', open: true, projects: ['aa'] }, 'ee']);
});

test('the arrangement is saved, and only well formed items are kept', () => {
  const { c, data } = setup();
  c.saveRail(['aa', 'aa', '../x', { id: 'g1', name: '  Work  ', open: 1, projects: ['bb', 'aa'] }, { id: 'bad id', projects: ['cc'] }, { id: 'g2', projects: [] }]);
  const wanted = ['aa', { id: 'g1', name: 'Work', open: false, projects: ['bb'] }];
  assert.deepEqual(c.state().rail, wanted);
  assert.deepEqual(setup({ data }).c.state().rail, wanted);
});

test('the phone can only act when paired, and only through the three actions', async () => {
  const done = [];
  const source = { home: () => ({}), project: () => null, chat: () => null, phoneSend: (b) => { done.push(b.text); return { chat: 'x' }; }, phoneAnswer: () => { throw new Error('Gone: C:\\Users\\me\\secret'); }, phoneStop: () => ({}) };
  const phone = new PhoneAccess({ dir: temp(), root: ROOT, source, address: () => '127.0.0.1', port: 0 });
  await phone.turnOn();
  try {
    const post = (path, headers) => ask(phone, path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ text: 'hi' }) });
    assert.equal((await post('/api/send')).status, 401);
    phone.newCode();
    const cookie = (await pair(phone, phone.status().code)).cookie.split(';')[0];
    assert.equal((await post('/api/send', { cookie, origin: 'http://evil.example' })).status, 403);
    assert.equal((await post('/api/send', { cookie, 'content-type': 'text/plain' })).status, 403);
    assert.deepEqual(done, []);
    assert.equal((await post('/api/send', { cookie })).status, 200);
    assert.deepEqual(done, ['hi']);
    const failed = await post('/api/answer', { cookie });
    assert.equal(failed.status, 409);
    assert.ok(!failed.text.includes('secret'));
    for (const path of ['/api/trust', '/api/auto', '/api/unlock']) assert.equal((await post(path, { cookie })).status, 405);
  } finally { phone.turnOff(); }
});

const settle = async (check) => { for (let i = 0; i < 300 && !check(); i++) await new Promise((r) => setTimeout(r, 20)); };

test('a phone sends to a trusted project without changing what the PC shows', async () => {
  const { c: w } = setup({ App: Workspace });
  const one = temp();
  w.openFolder(one);
  w.active.trust();
  await w.active.send('claude', 'first project');
  const [first] = w.home().projects;
  const chat = w.project(first.id).chats[0].id;
  const two = temp();
  w.openFolder(two);
  const { chat: sent } = await w.phoneSend({ project: first.id, chat: null, agent: 'claude', text: 'from the phone' });
  assert.notEqual(sent, chat, 'a new task gets a new chat');
  assert.equal(w.active.project.folder, two, 'the window stays where it was');
  await settle(() => !w.running);
  assert.deepEqual(w.chat(sent).messages.map((m) => m.from), ['user', 'claude']);
  await assert.rejects(w.phoneSend({ project: first.id, chat: 'f'.repeat(32), agent: 'claude', text: 'x' }), /not found/);
  await assert.rejects(w.phoneSend({ project: first.id, chat, agent: 'nobody', text: 'x' }), /Pick who/);
});

test('a phone cannot send to an untrusted folder', async () => {
  const { c: w, prompts } = setup({ App: Workspace });
  w.openFolder(temp());
  w.active.add('user', 'saved earlier');
  w.active.project.save();
  w.active.refreshChats();
  const [p] = w.home().projects;
  await assert.rejects(w.phoneSend({ project: p.id, chat: w.active.project.id, agent: 'claude', text: 'run something' }), /Trust this folder/);
  assert.deepEqual(prompts(), []);
});

test('a request can be approved from the phone, once', async () => {
  const { c: w } = setup({ App: Workspace, mode: () => 'approval' });
  w.openFolder(temp());
  w.active.trust();
  const id = w.active.project.id;
  const projectId = (await (async () => { const s = w.active.send('codex', 'change a file'); w.sending = s; await settle(() => w.active.approvals.length); return w.home().projects[0]?.id; })());
  assert.ok(projectId);
  const { approval, running } = w.chat(id);
  assert.equal(running.waiting, true);
  assert.throws(() => w.phoneAnswer({ chat: id, id: 'nope', allow: true }), /no longer waiting/);
  w.phoneAnswer({ chat: id, id: approval.id, allow: true });
  assert.throws(() => w.phoneAnswer({ chat: id, id: approval.id, allow: true }), /no longer waiting/);
  await w.sending;
  assert.ok(w.chat(id).messages.some((m) => m.text.startsWith('You approved from your phone:')));
});

test('the page can be installed: its app files are served, and chats are never kept by the phone', async () => {
  const phone = await phoneSetup();
  try {
    const manifest = JSON.parse((await ask(phone, '/manifest.json')).text);
    assert.equal(manifest.display, 'standalone');
    for (const icon of manifest.icons) assert.equal((await ask(phone, icon.src)).status, 200);
    const worker = (await ask(phone, '/sw.js')).text;
    assert.match(worker, /\/api\//);
  } finally { phone.turnOff(); }
});

test('a certificate that cannot be fetched falls back to the plain address and says why', async () => {
  const phone = await phoneSetup({ certificate: async () => { throw new Error('HTTPS is off'); } });
  try {
    assert.match(phone.status().url, /^http:/);
    assert.equal(phone.status().secure, false);
    assert.match(phone.status().error, /HTTPS is off/);
  } finally { phone.turnOff(); }
});

test('files can be attached, are saved under safe names and shown to the AI', async () => {
  const { c, data, prompts } = setup();
  project(c);
  const png = Buffer.from('89504e470d0a1a0a00', 'hex');
  await c.send('claude', '', [{ name: '..\\..\\evil<name>.txt', data: Buffer.from('hello') }, png]);
  const [m] = c.state().messages;
  assert.equal(m.text, 'See the attached file.');
  assert.match(m.files[0], /^[0-9a-f]{8}-evil_name_\.txt$/);
  assert.match(m.images[0], /\.png$/);
  assert.equal(readFileSync(join(data, 'images', c.state().chatId, m.files[0]), 'utf8'), 'hello');
  assert.match(prompts()[0].prompt, /Files attached by the user[\s\S]*evil_name_\.txt/);
  await assert.rejects(c.send('claude', 'x', [{ name: 'big.bin', data: new Uint8Array(11 * 1024 * 1024) }]), /up to 10 MB/);
});

test('a phone can attach a file', async () => {
  const { c: w } = setup({ App: Workspace });
  w.openFolder(temp());
  w.active.trust();
  await w.active.send('claude', 'first');
  const [p] = w.home().projects;
  const { chat } = await w.phoneSend({ project: p.id, chat: w.active.project.id, agent: 'claude', text: '', files: [{ name: 'notes.txt', data: Buffer.from('hi').toString('base64') }] });
  await settle(() => !w.running);
  assert.deepEqual(w.chat(chat).messages.at(-2).files, ['notes.txt']);
});

test('the phone is sent only pictures that appear in a chat', async () => {
  assert.deepEqual(replyPictures('a\n![x](<C:\\a b\\one.png>)\n```\n![y](C:\\two.png)\n```\n<img src="C:/three.jpg" alt="t">\n![w](https://x.example/four.png)\n![u](\\\\server\\five.png)'), ['C:\\a b\\one.png', 'C:/three.jpg']);
  const { c: w } = setup({ App: Workspace });
  const folder = temp();
  w.openFolder(folder);
  w.active.trust();
  const png = Buffer.from('89504e470d0a1a0a00', 'hex');
  const shown = join(folder, 'shown.png');
  const fake = join(folder, 'fake.png');
  writeFileSync(shown, png);
  writeFileSync(fake, 'secret words');
  await w.active.send('claude', 'look', [png]);
  w.active.add('claude', `![a](${shown})\n![b](${fake})`);
  w.active.project.save();
  const id = w.active.project.id;
  const phone = new PhoneAccess({ dir: temp(), root: ROOT, source: w, address: () => '127.0.0.1', port: 0 });
  await phone.turnOn();
  try {
    const last = w.chat(id).messages.at(-1).index;
    const get = (path, headers) => ask(phone, `/api/picture/${id}/${path}`, { headers });
    assert.equal((await get(`${last}/r/0`)).status, 401);
    phone.newCode();
    const cookie = (await pair(phone, phone.status().code)).cookie.split(';')[0];
    assert.equal((await get(`${last}/r/0`, { cookie })).status, 200);
    assert.equal((await get('0/a/0', { cookie })).status, 200);
    assert.equal((await get(`${last}/r/1`, { cookie })).status, 404, 'a file that is not a picture');
    assert.equal((await get(`${last}/r/9`, { cookie })).status, 404);
    assert.equal((await get('0/r/0', { cookie })).status, 404, 'your own words name no file');
  } finally { phone.turnOff(); }
});

test('the phone is told how much of each limit is used', async () => {
  assert.deepEqual(usageLimits('claude', { five: { percent: 12 }, seven: null }), [['5 hour limit', 12, null]]);
  assert.deepEqual(usageLimits('agy', null, 'Signed in: Google account\n7 day limit: 1% used'), [['7 day limit', 1, null]]);
  assert.deepEqual(usageLimits('codex', null, 'x\n30 day limit: 9% used, resets 1800000000'), [['30 day limit', 9, 1800000000]]);
  const now = new Date(2026, 11, 11, 12, 0).getTime();
  const at = (words) => new Date(resetTime(words, now) * 1000);
  assert.deepEqual(at(' · resets Dec 11, 1:40pm (Asia/Somewhere)'), new Date(2026, 11, 11, 13, 40));
  assert.deepEqual(at(' · resets Jan 2, 1am'), new Date(2027, 0, 2, 1, 0));
  assert.deepEqual(at(' · resets 11am'), new Date(2026, 11, 12, 11, 0));
  assert.equal(resetText(now / 1000 + 3 * 3600 + 720, now), 'Resets in 3h 12m');
  assert.equal(resetText(now / 1000 - 5, now), '');
  assert.deepEqual(usageLimits('codex', null, 'Checking...'), []);
  const { c: w } = setup({ App: Workspace });
  w.openFolder(temp());
  w.active.trust();
  await w.active.send('claude', 'hello');
  const id = w.active.project.id;
  const asked = [];
  w.active.checkAccount = async (agent) => { asked.push(agent); };
  w.active.checks = { 'codex:default': 'Signed in: someone\n5 hour limit: 8% used' };
  assert.deepEqual(w.chat(id).usage.codex, [['5 hour limit', 8, '']]);
  w.active.checks = { 'codex:default': 'Checking...' };
  assert.deepEqual(w.chat(id).usage.codex, [['5 hour limit', 8, '']], 'the last figures stay while it asks');
  assert.deepEqual(asked, ['claude', 'codex', 'agy'], 'asked once, not on every look');
});

test('a notification is encrypted as the standard says and signed by this PC', () => {
  // The worked example in RFC 8291.
  const keys = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
  const sealed = encrypt(keys, 'When I grow up, I want to be a watermelon', { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), sender: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' });
  assert.equal(sealed.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const mine = pushKeys();
  const [, token, key] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(authorization('https://fcm.googleapis.com/fcm/send/abc', mine));
  assert.equal(key, mine.publicKey);
  const [head, body, signature] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(body, 'base64url')).aud, 'https://fcm.googleapis.com');
  const { d, ...open } = mine.jwk;
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key: createPublicKey({ key: open, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
});

test('only a paired phone turns notifications on, and only to a known push service', async () => {
  const sent = [];
  let status = 201;
  const phone = new PhoneAccess({ dir: temp(), root: ROOT, source: {}, address: () => '127.0.0.1', port: 0, push: async (url, options) => { sent.push([url, options]); return { status }; } });
  await phone.turnOn();
  try {
    const keys = { p256dh: pushKeys().publicKey, auth: Buffer.alloc(16, 1).toString('base64url') };
    const wanted = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys };
    const post = (body, cookie) => ask(phone, '/api/push', { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie && { cookie }) }, body: JSON.stringify(body) });
    assert.equal((await post(wanted)).status, 401);
    assert.equal((await ask(phone, '/api/push-key')).status, 401);
    phone.newCode();
    const cookie = (await pair(phone, phone.status().code)).cookie.split(';')[0];
    assert.equal((await ask(phone, '/api/push-key', { headers: { cookie } })).status, 200);
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x']) {
      assert.equal((await post({ ...wanted, endpoint }, cookie)).status, 400, endpoint);
    }
    assert.equal((await post(wanted, cookie)).status, 200);
    await phone.alert({ title: 'Brewhouse', body: 'Latte has replied.' });
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], wanted.endpoint);
    assert.ok(!sent[0][1].body.includes('Latte'), 'encrypted');
    assert.equal(JSON.stringify(phone.status()).includes('fcm.googleapis'), false);
    status = 410; // the phone unsubscribed
    await phone.alert({ title: 'x' });
    await phone.alert({ title: 'x' });
    assert.equal(sent.length, 2, 'a forgotten phone is not tried again');
    status = 201;
    await post(wanted, cookie);
    await post({ off: true }, cookie);
    await phone.alert({ title: 'x' });
    assert.equal(sent.length, 2);
  } finally { phone.turnOff(); }
});

test('the phone reads a board, adds and moves cards, and cannot remove one', async () => {
  const { c: w } = setup({ App: Workspace });
  w.openFolder(temp());
  w.active.trust();
  await w.active.send('claude', 'hello');
  const id = w.home().projects[0].id;
  assert.deepEqual(w.project(id).board, []);
  w.phoneBoard({ project: id, add: 'Try it' });
  const [card] = w.project(id).board;
  assert.deepEqual([card.title, card.stage], ['Try it', 'todo']);
  assert.equal(w.active.state().board.length, 1, 'the same board as on the PC');
  assert.throws(() => w.phoneBoard({ project: id, add: 'Try it' }), /already/);
  w.phoneBoard({ project: id, move: card.id, stage: 'done' });
  assert.equal(w.project(id).board[0].stage, 'done');
  assert.throws(() => w.phoneBoard({ project: id, move: card.id, stage: 'gone' }), /could not/);
  assert.throws(() => w.phoneBoard({ project: id, move: 'nothing', stage: 'todo' }), /could not/);
  assert.throws(() => w.phoneBoard({ project: 'abc', add: 'x' }), /no longer/);
  assert.equal(w.project(id).board.length, 1);
});

test('a queued message is kept when Brewhouse closes, and then waits for you', async () => {
  const data = temp();
  const folder = temp();
  const first = setup({ App: Workspace, data }).c;
  first.openFolder(folder);
  first.active.trust();
  const going = first.active.send('claude', 'hello');
  first.active.queue('claude', 'and then this');
  const id = first.active.project.id;
  const saved = () => JSON.parse(readFileSync(join(data, 'queued.json'), 'utf8'));
  assert.deepEqual(saved()[id], { agent: 'claude', text: 'and then this' });
  first.stop();
  await going;
  const again = setup({ App: Workspace, data }).c;
  again.openFolder(folder);
  assert.deepEqual(again.active.state().queued, { agent: 'claude', text: 'and then this', now: false, held: true });
  assert.equal(again.active.state().running, null, 'nothing was sent by itself');
  again.active.unqueue();
  assert.deepEqual(saved(), {});
});

test('the last time note is written from a reply, and shows after some hours away', async () => {
  const { c: w } = setup({ App: Workspace });
  w.openFolder(temp());
  w.active.trust();
  await w.active.send('claude', 'hello');
  const c = w.active;
  const id = w.home().projects[0].id;
  assert.equal(c.state().checkin, null);
  const note = cleanCheckin({ left: ' Built  it. ', next: 'Try it.', question: 7 });
  assert.deepEqual(note, { left: 'Built it.', next: 'Try it.', question: '' });
  assert.equal(cleanCheckin({}), null);
  const now = Date.now();
  assert.equal(checkinDue({ ...note, at: now }, now + AWAY - 1), false);
  assert.equal(checkinDue({ ...note, at: now }, now + AWAY), true);
  assert.equal(checkinDue({ ...note, at: now, sent: now + AWAY }, now + AWAY + 1), false, 'you are working again');
  c.writeCheckin(c.project.key, { ...note, at: now - AWAY });
  assert.equal(w.chat(c.project.id).checkin.next, 'Try it.');
  c.saveCheckin(c.project.id, { ...note, next: 'Ship it.' });
  assert.equal(c.state().checkin.next, 'Ship it.');
  w.phoneDismiss({ project: id });
  assert.equal(w.chat(c.project.id).checkin, null);
  assert.equal(setup({ App: Workspace, data: w.options.dataDir }).c.active.checkinOf(c.project.key).dismissed, true, 'kept after a restart');
});

test('the phone lists every project in the order of the rail, with its logo, and can start in an empty one', async () => {
  const { c: w } = setup({ App: Workspace });
  const used = temp();
  const fresh = temp();
  w.openFolder(used);
  w.active.trust();
  await w.active.send('claude', 'hello');
  w.openFolder(fresh);
  w.active.trust();
  const [a, b] = [w.home().projects.find((p) => p.updatedAt).id, w.home().projects.find((p) => !p.updatedAt).id];
  w.active.saveRail([b, a]);
  w.active.setProjectPicture(b, Buffer.from('89504e470d0a1a0a00', 'hex'));
  const list = w.home().projects;
  assert.deepEqual(list.map((p) => p.id), [b, a]);
  assert.ok(list[0].logo && !list[1].logo);
  assert.deepEqual(w.project(b).chats, []);
  const phone = new PhoneAccess({ dir: temp(), root: ROOT, source: w, address: () => '127.0.0.1', port: 0 });
  await phone.turnOn();
  try {
    assert.equal((await ask(phone, `/api/logo/${b}`)).status, 401);
    phone.newCode();
    const cookie = (await pair(phone, phone.status().code)).cookie.split(';')[0];
    assert.equal((await ask(phone, `/api/logo/${b}`, { headers: { cookie } })).status, 200);
    assert.equal((await ask(phone, `/api/logo/${a}`, { headers: { cookie } })).status, 404);
  } finally { phone.turnOff(); }
  w.openFolder(used);
  const { chat } = await w.phoneSend({ project: b, chat: null, agent: 'claude', text: 'first task here' });
  assert.ok(chat);
  await settle(() => !w.running); // otherwise the run opens Claude after the cleanup, and the tests never exit
});

test('the editor reads and saves only inside the project, and never over a newer version', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'edit-'));
  const outside = mkdtempSync(join(tmpdir(), 'edit-out-'));
  writeFileSync(join(outside, 'secret.txt'), 'secret');
  mkdirSync(join(folder, 'src'));
  mkdirSync(join(folder, '.git'));
  writeFileSync(join(folder, '.git', 'config'), 'x');
  writeFileSync(join(folder, 'src', 'a.js'), '\uFEFFone\r\ntwo\r\n');
  writeFileSync(join(folder, 'pic.bin'), Buffer.from([1, 0, 2]));
  assert.deepEqual(listFolder(folder).entries.map((e) => e.name), ['src', 'pic.bin']);
  assert.deepEqual(listFolder(folder, 'src').entries.map((e) => e.path), ['src/a.js']);
  const file = readProjectFile(folder, 'src/a.js');
  assert.equal(file.text, 'one\ntwo\n');
  assert.ok(file.crlf && file.bom);
  // The line endings and the byte order mark come back as they were.
  const saved = writeProjectFile(folder, 'src/a.js', { ...file, text: 'one\nTWO\n' });
  assert.equal(readFileSync(join(folder, 'src', 'a.js'), 'utf8'), '\uFEFFone\r\nTWO\r\n');
  assert.equal(fileStamp(folder, 'src/a.js'), saved.stamp);
  // Someone else changed it since it was opened.
  writeFileSync(join(folder, 'src', 'a.js'), 'theirs');
  assert.deepEqual(writeProjectFile(folder, 'src/a.js', { ...file, stamp: saved.stamp, text: 'mine' }), { conflict: true });
  assert.equal(readFileSync(join(folder, 'src', 'a.js'), 'utf8'), 'theirs');
  assert.match(readProjectFile(folder, 'pic.bin').error, /not a text file/);
  symlinkSync(outside, join(folder, 'link'), 'junction');
  for (const path of ['../' + basename(outside) + '/secret.txt', join(outside, 'secret.txt'), 'link/secret.txt', '.git/config']) {
    assert.throws(() => readProjectFile(folder, path), /outside this project|cannot be opened/, path);
    assert.equal(fileStamp(folder, path), null);
  }
  assert.equal(await committedText(folder, 'src/a.js'), null);
});

test('each project keeps its own terminal, redraws its screen and can be restarted', () => {
  const made = [];
  const spawn = (file, args, options) => {
    const t = { options, typed: [], onData(fn) { t.out = fn; }, onExit(fn) { t.exit = fn; }, write(d) { t.typed.push(d); }, resize(c, r) { t.size = [c, r]; }, kill() { t.killed = true; t.exit(); } };
    made.push(t);
    return t;
  };
  const sent = [];
  const shells = new Shells(spawn, (key, d) => sent.push([key, d.data, d.end]));
  assert.deepEqual(shells.open('a', '/a', 100, 30), { text: '', end: 0 });
  shells.open('b', '/b', 100, 30);
  made[0].out('hello ');
  made[0].out('there');
  assert.deepEqual(sent, [['a', 'hello ', 6], ['a', 'there', 11]]);
  assert.deepEqual(shells.open('a', '/a', 90, 20), { text: 'hello there', end: 11 });
  assert.equal(made.length, 2);
  assert.deepEqual(made[0].size, [90, 20]);
  assert.equal(made[0].options.cwd, '/a');
  shells.input('a', 'git status\r');
  assert.deepEqual([made[0].typed, made[1].typed], [['git status\r'], []]);
  // A terminal that ended opens again on the next visit, keeping what was on screen.
  made[0].exit();
  shells.input('a', 'x');
  assert.equal(made[0].typed.length, 1);
  assert.match(shells.open('a', '/a', 90, 20).text, /^hello there[\s\S]*ended/);
  assert.equal(made.length, 3);
  shells.closeAll();
  assert.ok(made[1].killed && made[2].killed);
});

test('a project lists its own terminals, including ones that have ended', () => {
  let last;
  const shells = new Shells(() => (last = { onData() {}, onExit(fn) { last.exit = fn; }, resize() {}, kill() {} }), () => {});
  for (const key of ['/a#3', '/a#1', '/a#b#2']) shells.open(key, '/a', 80, 24);
  shells.open('/a#2', '/a', 80, 24);
  last.exit();
  assert.deepEqual(shells.numbers('/a'), [1, 2, 3]);
  assert.deepEqual(shells.numbers('/a#b'), [2]);
  shells.close('/a#2');
  assert.deepEqual(shells.numbers('/a'), [1, 3]);
  assert.deepEqual(shells.numbers('/c'), []);
});

test('a server counts only when one of your terminals started it', () => {
  // terminal 10#1 (pid 100) runs npm (101) which runs node (102); terminal 10#2 (pid 200) only sits at a prompt.
  const processes = [{ pid: 100, parent: 1 }, { pid: 101, parent: 100 }, { pid: 102, parent: 101 }, { pid: 200, parent: 1 }, { pid: 300, parent: 1 }];
  const roots = [{ key: 'a#1', pid: 100 }, { key: 'a#2', pid: 200 }];
  const listeners = [{ port: 5173, pid: 102 }, { port: 5173, pid: 102 }, { port: 5000, pid: 300 }, { port: 8080, pid: 200 }];
  assert.deepEqual(serversUnder(roots, processes, listeners), [{ key: 'a#1', port: 5173 }, { key: 'a#2', port: 8080 }]);
  assert.deepEqual(serversUnder(roots, processes, [{ port: 5000, pid: 300 }]), [], 'a program from elsewhere does not count');
  assert.deepEqual(serversUnder(roots, processes, []), [], 'a long-running terminal with no server does not count');
});

test('every action of the window is either offered to a browser or kept on the laptop, on purpose', () => {
  const preload = readFileSync(join(ROOT, 'src/main/preload.cjs'), 'utf8');
  const main = readFileSync(join(ROOT, 'src/main/main.js'), 'utf8');
  const used = [...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((m) => m[1]);
  for (const action of used) assert.ok(REMOTE.has(action) !== LOCAL.has(action), `${action} must be in exactly one list`);
  for (const action of REMOTE) {
    assert.ok(used.includes(action), `${action} is offered but the window never asks for it`);
    assert.ok(new RegExp(`(handle|fromPage)\\('${action}'`).test(main), `${action} has no handler`);
  }
  // Things that act on the laptop itself, or let a browser change who may use Brewhouse, are never offered.
  for (const never of ['copy', 'open-path', 'open-folder', 'choose-folder', 'sign-in', 'add-account', 'phone-on', 'phone-code', 'phone-remove', 'set-startup']) {
    assert.ok(!REMOTE.has(never) && LOCAL.has(never), never);
  }
  assert.deepEqual(channelsOf(preload).filter((m) => m.channel === 'shell-open'), [{ name: 'openShell', channel: 'shell-open' }]);
});

test('the browser script is made from the lists and is valid', () => {
  const preload = readFileSync(join(ROOT, 'src/main/preload.cjs'), 'utf8');
  const script = bridgeSource(readFileSync(join(ROOT, 'src/ui/bridge.js'), 'utf8'), preload);
  new vm.Script(script); // throws if it is not valid
  assert.ok(!script.includes('/*CHANNELS*/') && !script.includes('/*LOCAL*/'));
  const sent = [];
  const window = { relaydesk: null, alert: () => {}, open: () => {} };
  const fetch = async (url, options) => { sent.push([url, JSON.parse(options.body)]); return { status: 200, ok: true, json: async () => ({ value: 'v' }) }; };
  vm.runInNewContext(script, { window, fetch, document: { body: { append() {} }, createElement: () => ({}) }, EventSource: class { addEventListener() {} }, crypto: { getRandomValues: (a) => a.fill(7) }, btoa, setTimeout, console });
  const api = window.relaydesk;
  assert.equal(api.remote, true);
  return Promise.all([api.openShell('c', 2, 80, 24), api.readFile('c', 'a.txt')]).then(() => {
    assert.deepEqual(sent.map((s) => [s[0], s[1].channel, s[1].args]), [['/api/desk/rpc', 'shell-open', ['c', 2, 80, 24]], ['/api/desk/rpc', 'files-read', ['c', 'a.txt']]]);
    assert.equal(typeof api.copy, 'function');
    assert.equal(typeof api.openPath, 'function'); // kept on the laptop: it only says so
    assert.ok(Object.isFrozen(api));
  });
});

test('a browser is sent only what changed, with pictures from this server', () => {
  const s1 = { chatId: 'a'.repeat(32), messages: [{ text: 'hi' }], activity: [], projects: [{ id: 'p1', picture: 'file:///C:/data/pictures/p1-3.png' }, { id: 'p2', picture: null }] };
  const first = partsOf(deskState(s1));
  assert.equal(JSON.parse(first.imageBase), `/api/desk/img/${'a'.repeat(32)}/`);
  assert.deepEqual(JSON.parse(first.projects), [{ id: 'p1', picture: '/api/logo/p1?v=p1-3.png' }, { id: 'p2', picture: null }]);
  assert.ok(!first.projects.includes('C:'), 'no path on the laptop is sent');
  const second = partsOf(deskState({ ...s1, activity: ['x'] }));
  assert.deepEqual(changedParts(first, second), { activity: '["x"]' });
  assert.equal(messageOf(changedParts(first, second)), '{"activity":["x"]}');
  assert.deepEqual(changedParts(first, {}), Object.fromEntries(Object.keys(first).map((k) => [k, 'null'])), 'a part that is gone is cleared');
  assert.deepEqual(revive({ a: [{ __bytes: Buffer.from('hi').toString('base64') }], b: { __bytes: 'x', other: 1 } }).a[0], Buffer.from('hi'));
});

test('a browser can look at folders on the laptop, and only folders', () => {
  const dir = temp();
  mkdirSync(join(dir, 'beta'));
  mkdirSync(join(dir, 'Alpha'));
  mkdirSync(join(dir, '$Recycle'));
  writeFileSync(join(dir, 'file.txt'), 'x');
  const listed = browseFolders(dir);
  assert.deepEqual(listed.entries.map((e) => e.name), ['Alpha', 'beta']);
  assert.equal(listed.path, dir);
  assert.ok(browseFolders('').entries.length > 0, 'the starting places');
  assert.equal(browseFolders('').path, '');
  assert.throws(() => browseFolders(join(dir, 'file.txt')), /not a folder/);
  assert.throws(() => browseFolders('x\0y'), /not a folder/);
});

test('only a device paired with full access can use the whole window, and only for the listed actions', async () => {
  const calls = [];
  let current = { chatId: 'c'.repeat(32), messages: ['one'], activity: [], projects: [] };
  const desk = {
    call: async (action, args) => { calls.push([action, args]); return action === 'send' ? { state: true } : { value: { action } }; },
    state: () => current,
  };
  let busy = true;
  let restarts = 0;
  const phone = await phoneSetup({ desk, restart: async () => { if (busy) throw new Error('An AI is still working.'); restarts++; } });
  try {
    const post = (path, body, headers) => ask(phone, path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal((await post('/api/desk/rpc', { channel: 'search', args: ['x'] })).status, 401, 'not paired');
    assert.match((await ask(phone, '/desk')).text, /not paired/);
    assert.equal((await ask(phone, '/dist/app.js')).status, 401);
    phone.newCode();
    const cookie = (await pair(phone, phone.status().code)).cookie.split(';')[0];
    assert.equal(phone.status().devices[0].access, 'full');
    assert.match((await ask(phone, '/desk', { headers: { cookie } })).text, /bridge\.js/);
    assert.equal((await ask(phone, '/desk/bridge.js', { headers: { cookie } })).status, 200);
    assert.equal((await ask(phone, '/dist/app.js', { headers: { cookie } })).status, 200);
    assert.equal((await ask(phone, '/assets/icon.png', { headers: { cookie } })).status, 200);
    assert.equal((await ask(phone, '/assets/../package.json', { headers: { cookie } })).status, 404);
    assert.equal(JSON.parse((await ask(phone, '/api/me', { headers: { cookie } })).text).access, 'full');
    // Allowed and refused actions.
    const found = await post('/api/desk/rpc', { channel: 'search', args: ['x'] }, { cookie });
    assert.deepEqual(JSON.parse(found.text), { value: { action: 'search' } });
    for (const kept of ['open-path', 'phone-code', 'set-startup', 'choose-folder', 'anything-else']) {
      assert.equal((await post('/api/desk/rpc', { channel: kept, args: [] }, { cookie })).status, 403, kept);
    }
    assert.deepEqual(calls.map((c) => c[0]), ['search'], 'refused actions never reached the laptop');
    assert.equal((await post('/api/restart', {})).status, 401, 'not paired, no restart');
    assert.equal((await post('/api/restart', {}, { cookie })).status, 409, 'not while an AI works');
    busy = false;
    assert.equal((await post('/api/restart', {}, { cookie })).status, 200);
    assert.equal(restarts, 1);
    assert.equal((await post('/api/desk/rpc', { channel: 'search', args: [] }, { cookie, origin: 'http://evil.example' })).status, 403);
    // Files travel as text and arrive as bytes.
    await post('/api/desk/rpc', { channel: 'send', args: ['claude', 'hi', [{ name: 'a.png', data: { __bytes: Buffer.from('png').toString('base64') } }]] }, { cookie });
    assert.deepEqual(calls.at(-1)[1][2][0].data, Buffer.from('png'));
    // Live changes: the whole state first, then only what changed. A call that changes things is answered with the
    // number of the message that follows it.
    const seen = [];
    const starts = [];
    const stream = await new Promise((ok) => {
      const req = request({ host: '127.0.0.1', port: phone.port, path: '/api/desk/events?c=aabbccddeeff0011', headers: { host: `127.0.0.1:${phone.port}`, cookie } }, (res) => {
        res.setEncoding('utf8');
        let buffer = '';
        res.on('data', (d) => {
          buffer += d;
          for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
            const chunk = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = /^data: (.*)$/m.exec(chunk)?.[1];
            const event = data && /^event: (.*)$/m.exec(chunk)[1];
            if (event) (event === 'boot' ? starts : seen).push([event, JSON.parse(data)]);
          }
        });
        ok({ req, res });
      });
      req.end();
    });
    await settle(() => seen.length >= 1);
    assert.equal(seen[0][0], 'state');
    assert.equal(typeof starts[0]?.[1], 'string', 'each start has its own id, so an old page can tell');
    assert.equal(seen[0][1].seq, 1);
    assert.deepEqual(seen[0][1].messages, ['one']);
    current = { ...current, activity: ['working'] };
    phone.pushState();
    await settle(() => seen.length >= 2);
    assert.deepEqual(seen[1][1], { seq: 2, activity: ['working'] });
    const answered = await post('/api/desk/rpc', { channel: 'send', args: [], client: 'aabbccddeeff0011' }, { cookie });
    assert.equal(JSON.parse(answered.text).seq, 3);
    await settle(() => seen.length >= 3);
    assert.deepEqual(seen[2][1], { seq: 3 });
    phone.pushEvent('ask', { message: 'Close anyway?' });
    await settle(() => seen.length >= 4);
    assert.deepEqual(seen[3], ['ask', { message: 'Close anyway?' }]);
    // A device paired before this existed keeps the old limits.
    phone.data.devices[0].access = undefined;
    assert.equal(phone.status().devices[0].access, 'basic');
    assert.match((await ask(phone, '/desk', { headers: { cookie } })).text, /chat only/);
    assert.equal((await post('/api/desk/rpc', { channel: 'search', args: [] }, { cookie })).status, 401);
    assert.equal((await ask(phone, '/dist/app.js', { headers: { cookie } })).status, 403);
    assert.equal(JSON.parse((await ask(phone, '/api/me', { headers: { cookie } })).text).access, 'basic');
    stream.req.destroy();
  } finally { phone.close(); }
});

import { gitInfo, gitSet, githubAccounts, githubAddress, parseRemote } from '../src/core/github.js';

test('repository addresses: tokens are never shown, and only GitHub can be set', () => {
  assert.equal(parseRemote('https://me:secret@github.com/a/b.git').url, 'https://github.com/a/b');
  assert.equal(parseRemote('https://me:secret@github.com/a/b.git').user, '');
  assert.equal(parseRemote('git@github.com:a/b.git').repo, 'a/b');
  assert.equal(githubAddress('a/b'), 'https://github.com/a/b.git');
  assert.equal(githubAddress('https://github.com/a/b'), 'https://github.com/a/b.git');
  for (const bad of ['ext::sh -c calc', 'file:///c/x', 'https://evil.com/a/b', '--upload-pack=x', 'a/..', '']) assert.equal(githubAddress(bad), null);
});

test('a project shows its branch and changes, and takes its own account, address and commit name', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'repo-'));
  assert.deepEqual(await gitInfo(folder), { git: false });
  execFileSync('git', ['-C', folder, 'init', '-q', '-b', 'main']);
  writeFileSync(join(folder, 'a.txt'), 'a');
  let info = await gitInfo(folder);
  assert.equal(info.branch, 'main');
  assert.equal(info.changes, 1);
  assert.equal(info.remote, false);
  await gitSet(folder, { url: 'me/thing', account: 'work-me', name: 'Work Me', email: 'me@work.example' }, ['work-me']);
  info = await gitInfo(folder);
  assert.equal(info.repo, 'me/thing');
  assert.equal(info.account, 'work-me');
  assert.equal(info.ownName, 'Work Me');
  await assert.rejects(gitSet(folder, { account: 'someone' }, ['work-me']), /not signed in/);
  await assert.rejects(gitSet(folder, { url: 'ext::calc' }, []), /GitHub address/);
  await assert.rejects(gitSet(folder, { name: '--global' }, []), /one line/);
  await gitSet(folder, { account: '', name: '', email: '' }, []);
  info = await gitInfo(folder);
  assert.equal(info.account, '');
  assert.equal(info.ownName, '');
  assert.deepEqual(await githubAccounts(async () => 'one\r\ntwo-2\r\nwarning: not a name\r\n'), ['one', 'two-2']);
});

import { findFile } from '../src/core/fileRefs.js';
import { allFiles } from '../src/core/projectFiles.js';

test('a file named in a reply is found, with its line, and only if it exists', () => {
  const folder = mkdtempSync(join(tmpdir(), 'refs-'));
  for (const dir of ['src/core', 'node_modules/x', 'deep/er/src/core']) mkdirSync(join(folder, dir), { recursive: true });
  for (const file of ['src/core/desk.js', 'deep/er/src/core/desk.js', 'node_modules/x/index.js', 'README.md']) writeFileSync(join(folder, file), '');
  const files = allFiles(folder);
  assert.deepEqual([...files].sort(), ['README.md', 'deep/er/src/core/desk.js', 'src/core/desk.js']);
  const at = (text) => findFile(text, files, folder);
  assert.deepEqual(at('src/core/desk.js:353'), { path: 'src/core/desk.js', line: 353 });
  assert.deepEqual(at('desk.js'), { path: 'src/core/desk.js', line: null });
  assert.deepEqual(at('src\\core\\desk.js#L4-L9'), { path: 'src/core/desk.js', line: 4 });
  assert.deepEqual(at(join(folder, 'README.md')), { path: 'README.md', line: null });
  for (const none of ['missing.js', 'esk.js', 's.chatId', 'C:/elsewhere/README.md', 'https://x.test/README.md', '']) assert.equal(at(none), null);
});

test('in a browser, a button that hands over its click still sends the action', async () => {
  const sent = [];
  const window = { addEventListener() {} };
  const context = {
    window, console, btoa, setTimeout,
    document: { body: { append() {} }, createElement: () => ({ style: {}, append() {}, remove() {}, setAttribute() {} }) },
    crypto: { randomUUID: () => 'a'.repeat(32), getRandomValues: (a) => a },
    EventSource: class { addEventListener() {} },
    fetch: async (_path, options) => { sent.push(JSON.parse(options.body)); return { ok: true, status: 200, json: async () => ({ value: null }) }; },
  };
  const read = (file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
  vm.runInNewContext(bridgeSource(read('../src/ui/bridge.js'), read('../src/main/preload.cjs')), context);
  const click = { nativeEvent: {}, type: 'click' };
  click.target = click; // a real one cannot be turned into text either
  await window.relaydesk.newChat(click);
  await window.relaydesk.openChat('b'.repeat(32));
  assert.deepEqual(sent.map((c) => [c.channel, c.args]), [['new-chat', []], ['open-chat', ['b'.repeat(32)]]]);
});

import { isWebLink } from '../src/core/links.js';

test('only plain web addresses are opened', () => {
  for (const good of ['https://example.com/a?b=1', 'http://100.64.0.1:5173/', 'http://localhost:3000']) assert.equal(isWebLink(good), true, good);
  for (const bad of ['file:///c:/x', 'javascript:alert(1)', 'ms-settings:x', 'https://user:pw@example.com', 'example.com', '']) assert.equal(isWebLink(bad), false, bad);
});

import { searchFiles } from '../src/core/projectFiles.js';

test('search in files finds lines without minding capitals, and leaves built and binary files out', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'find-'));
  for (const dir of ['src', 'dist', 'node_modules/x']) mkdirSync(join(folder, dir), { recursive: true });
  writeFileSync(join(folder, 'src/a.js'), 'const one = 1;\r\n// The Needle is here\r\n');
  writeFileSync(join(folder, 'dist/app.js'), 'needle');
  writeFileSync(join(folder, 'node_modules/x/index.js'), 'needle');
  writeFileSync(join(folder, 'bin.dat'), Buffer.from('needle\0'));
  assert.deepEqual(await searchFiles(folder, 'needle'), { files: [{ path: 'src/a.js', lines: [{ line: 2, text: '// The Needle is here' }] }], more: false });
  assert.deepEqual(await searchFiles(folder, 'n'), { files: [], more: false });
  writeFileSync(join(folder, 'many.txt'), 'needle\n'.repeat(50));
  const capped = await searchFiles(folder, 'needle', { limit: 5 });
  assert.equal(capped.more, true);
  assert.equal(capped.files.reduce((n, f) => n + f.lines.length, 0), 5);
});

import { confirmOwner, helloScript } from '../src/core/hello.js';

test('a pairing code needs Windows to confirm it is you, and anything unclear is refused', async () => {
  const answers = (text) => confirmOwner(1234n, 'Pair a device.', async () => text);
  assert.equal(await answers('Verified\r\n'), true);
  assert.equal(await answers('Canceled'), false);
  await assert.rejects(answers('NotConfiguredForUser'), /Windows Hello PIN/);
  await assert.rejects(answers('RetriesExhausted'), /did not confirm/);
  await assert.rejects(answers(''), /did not confirm/);
  await assert.rejects(confirmOwner(1n, 'x', async () => { throw new Error('boom'); }), /could not ask/);
  assert.match(helloScript(1234n, "it's me"), /Ask\(\$factory, 1234, 'it''s me'/);
});

test('new chats start with what the Defaults page says, and only listed models are kept', async () => {
  const { c } = setup();
  c.openFolder(temp());
  c.trust();
  assert.equal(c.state().defaults.agent, 'claude');
  c.chooseEffort('claude', 'low');
  await c.send('claude', 'first');
  c.saveDefaults({ agent: 'codex', models: { claude: c.state().models.claude.models[0].id }, efforts: { claude: 'high' }, helpers: true });
  assert.equal(c.project.chat.helpers, false); // a chat with messages is left as it was
  c.newChat();
  assert.equal(c.project.chat.agents.claude.effort, 'high');
  assert.equal(c.project.chat.helpers, true);
  assert.equal(c.state().model.claude, c.state().models.claude.models[0].id);
  assert.equal(c.state().defaults.agent, 'codex');
  assert.throws(() => c.saveDefaults({ models: { claude: 'x & calc' } }), /not on the list/);
  c.saveDefaults({ agent: 'claude' }); // back to the same as last chat
  await c.send('claude', 'second');
  c.newChat();
  assert.equal(c.project.chat.agents.claude.effort, 'high');
});

test('new chats start on Auto only when the Defaults page says so', () => {
  const { c } = setup();
  c.openFolder(temp());
  c.trust();
  assert.equal(c.state().auto, false);
  c.saveDefaults({ ...c.defaults, auto: true });
  assert.equal(c.project.chat.auto, true); // the empty chat that is open takes it
  c.setAuto(false);
  c.saveDefaults({ ...c.defaults, helpers: true });
  assert.equal(c.project.chat.auto, false); // another setting leaves your choice alone
  c.project.chat.messages.push({ from: 'user', text: 'hello', at: Date.now() });
  c.newChat();
  assert.equal(c.state().auto, true);
  c.saveDefaults({ ...c.defaults, auto: false });
  assert.equal(c.state().auto, false);
});

test('picked answer styles, rules and routines go to the AIs in front of your writing', async () => {
  const { c, prompts } = setup();
  project(c);
  c.savePreferences('My own words.');
  c.savePreferenceCards({ choices: { length: 'short', tone: 'nonsense' }, cards: { commit: { on: true }, delete: { say: 'Ask first.' }, wrapup: { on: true, steps: ['Tidy up.'] } },
    own: [{ id: 'own-1', kind: 'action', title: 'Names', say: 'Use short names.', on: true }, { id: 'bad id', title: 'x', say: 'y' }] });
  assert.equal(c.state().preferences, 'My own words.');
  assert.deepEqual(c.state().prefs.choices, { length: 'short' });
  assert.equal(c.state().prefs.own.length, 1);
  await c.send('codex', 'one');
  const sent = prompts().at(-1).prompt;
  assert.match(sent, /Keep answers short[\s\S]*Don’t commit unless I ask\.[\s\S]*Use short names\.[\s\S]*When I say "wrap up":\n1\. Tidy up\.[\s\S]*My own words\./);
  assert.doesNotMatch(sent, /Ask first/); // switched off
  c.savePreferenceCards({ ...c.state().prefs, cards: { ...c.state().prefs.cards, delete: { say: 'Ask twice.' } } });
  await c.send('codex', 'two');
  assert.equal(prompts().at(-1).prompt, 'two'); // nothing that is sent changed
  c.savePreferences('');
  await c.send('codex', 'three');
  assert.match(prompts().at(-1).prompt, /Use short names/);
});

test('a reply that follows a background job reaches the chat', async () => {
  const { c, log } = setup({ mode: () => 'background' });
  project(c);
  await c.send('claude', 'run the tests');
  assert.deepEqual(c.state().background.labels, ['Run all tests']);
  assert.equal(c.state().messages.at(-1).text, 'started it');
  writeFileSync(log + '.go', '');
  await waitFor(() => c.state().messages.at(-1).text === 'all tests pass');
  assert.equal(c.state().messages.at(-1).from, 'claude');
  assert.equal(c.state().background, null);
});

test('closing Claude’s window says the background job was stopped', async () => {
  const { c } = setup({ mode: () => 'background' });
  project(c);
  await c.send('claude', 'run the tests');
  await c.stopBackground();
  assert.equal(c.state().background, null);
  assert.match(c.state().messages.at(-1).text, /background work was stopped/);
});

test('a message starting with @Name goes to that AI, also from the queue', async () => {
  const { c, prompts, log } = setup({ mode: () => 'steer-stop' });
  project(c);
  await c.send('claude', '@Mocha look at this');
  assert.equal(prompts().at(-1).name, 'codex');
  assert.equal(c.state().messages.find((m) => m.from === 'user').to, 'codex');
  const done = c.send('claude', 'ask @Mocha about it'); // a name further in is only words
  await waitFor(() => prompts().at(-1).name === 'claude');
  c.queue('claude', '@macha you next');
  assert.equal(c.state().queued.agent, 'agy');
  assert.equal(c.state().queued.text, '@Matcha you next');
  c.sendQueuedNow(); // Matcha cannot be given it in the middle of Latte's reply
  assert.match(c.state().error, /Matcha gets it/);
  writeFileSync(log + '.go', '');
  await done;
  await waitFor(() => c.state().messages.some((m) => m.from === 'user' && m.to === 'agy'));
  await waitFor(() => !c.state().running);
});

test('names are capitalised, while typing only once something follows', () => {
  assert.equal(capitalNames('@latte and @MOCHA, @macha'), '@Latte and @Mocha, @Matcha');
  assert.equal(capitalNames('ask @latte', true), 'ask @latte');
  assert.equal(capitalNames('ask @latte ', true), 'ask @Latte ');
  assert.equal(capitalNames('me@latte.com `@mocha` @lattes'), 'me@latte.com `@mocha` @lattes');
});

test('the phone shows your message as sending before it is saved', async () => {
  const { c: w } = setup({ App: Workspace });
  w.openFolder(temp());
  w.active.trust();
  await w.active.send('claude', 'first');
  const chat = w.active.project.id;
  const done = w.active.send('claude', 'a long one');
  const last = w.chat(chat).messages.at(-1);
  assert.deepEqual([last.from, last.text, last.sending], ['user', 'a long one', true]);
  await done;
  assert.equal(w.chat(chat).messages.filter((m) => m.text === 'a long one').length, 1);
  assert.equal(w.chat(chat).messages.some((m) => m.sending), false);
});

test('only videos inside the project are offered for watching', () => {
  const dir = temp();
  const out = temp();
  mkdirSync(join(dir, 'edits'));
  writeFileSync(join(dir, 'edits', 'cut-v1.mp4'), 'video');
  writeFileSync(join(dir, 'edits', 'empty.mp4'), '');
  writeFileSync(join(out, 'private.mp4'), 'video');
  const names = (text) => videosIn(text, dir).map((v) => v.name);
  assert.deepEqual(names('Ready: `cut-v1.mp4`, also edits\\cut-v1.mp4.'), ['cut-v1.mp4']);
  assert.deepEqual(names(`![v](<${join(dir, 'edits', 'cut-v1.mp4')}>)`), ['cut-v1.mp4']);
  assert.deepEqual(names('[watch](edits/cut-v1.mp4)'), ['cut-v1.mp4']);
  assert.deepEqual(names('empty.mp4 is still rendering, and missing.mp4 is not there'), []);
  assert.deepEqual(names(`"${join(out, 'private.mp4')}" and https://example.com/a.mp4 and \\\\host\\share\\a.mp4`), []);
});

test('a paired device can watch a video a reply names, a piece at a time', async () => {
  const { c: w } = setup({ App: Workspace });
  const dir = temp();
  writeFileSync(join(dir, 'clip.mp4'), '0123456789');
  w.openFolder(dir);
  w.active.trust();
  await w.active.send('claude', 'hello');
  w.active.add('claude', 'Here is `clip.mp4`');
  w.active.project.save();
  const chat = w.active.project.id;
  const last = w.chat(chat).messages.at(-1);
  assert.deepEqual(last.videos, [{ name: 'clip.mp4', size: 10 }]);
  assert.equal(w.video(chat, last.index, 0), realpathSync(join(dir, 'clip.mp4')));
  assert.equal(w.video(chat, last.index, 1), null);
  assert.equal(w.video(chat, 0, 0), null);
  assert.equal(w.state().messages.at(-1).videos[0].name, 'clip.mp4');
  const phone = PhoneAccess.prototype;
  const got = [];
  const res = new Writable({ write(chunk, _, done) { got.push(chunk); done(); } });
  let head;
  res.writeHead = (status, headers) => { head = { status, headers }; };
  phone.sendVideo(join(dir, 'clip.mp4'), { headers: { range: 'bytes=2-5' } }, res, () => {});
  await new Promise((r) => res.on('finish', r));
  assert.equal(head.status, 206);
  assert.equal(head.headers['Content-Range'], 'bytes 2-5/10');
  assert.equal(Buffer.concat(got).toString(), '2345');
});

test('the file menu renames, pastes and describes files without writing over anything', async () => {
  const dir = temp();
  mkdirSync(join(dir, 'a'));
  mkdirSync(join(dir, 'b'));
  writeFileSync(join(dir, 'a', 'one.txt'), 'hello');
  assert.deepEqual(await renameEntry(dir, 'a/one.txt', 'two.txt'), { path: 'a/two.txt' });
  assert.deepEqual(await renameEntry(dir, 'a/two.txt', 'Two.txt'), { path: 'a/Two.txt' }, 'only the capitals');
  writeFileSync(join(dir, 'a', 'other.txt'), 'x');
  await assert.rejects(renameEntry(dir, 'a/Two.txt', 'other.txt'), /already/);
  for (const bad of ['', '..', 'x/y', 'x\\y', 'con.txt', '.git', 'end.']) await assert.rejects(renameEntry(dir, 'a/Two.txt', bad), Error, bad);
  await assert.rejects(renameEntry(dir, '../x', 'y'));

  const source = join(dir, 'a', 'Two.txt');
  await pasteEntries(dir, 'a', [source], false);
  await pasteEntries(dir, 'a', [source], false);
  assert.ok(existsSync(join(dir, 'a', 'Two - Copy.txt')) && existsSync(join(dir, 'a', 'Two - Copy (2).txt')));
  assert.deepEqual(await pasteEntries(dir, 'a', [source], true), { count: 0, moved: [], kept: [], made: [] }, 'cut and paste in place');
  assert.deepEqual((await pasteEntries(dir, 'b', [source], true)).moved, [{ from: 'a/Two.txt', to: 'b/Two.txt' }]);
  assert.ok(!existsSync(source));
  await assert.rejects(pasteEntries(dir, 'a', [join(dir, 'a')], false), /inside itself/);
  await assert.rejects(pasteEntries(dir, 'b/Two.txt', [join(dir, 'a')], false), /folder/);
  await pasteEntries(dir, '', [join(dir, 'a')], false);
  assert.ok(existsSync(join(dir, 'a - Copy', 'other.txt')));

  const file = await entryInfo(dir, 'b/Two.txt');
  assert.deepEqual([file.name, file.dir, file.size], ['Two.txt', false, 5]);
  const folder = await entryInfo(dir, 'b');
  assert.deepEqual([folder.dir, folder.size, folder.files, folder.folders, folder.partial], [true, 5, 1, 0, false]);

  assert.equal(movedPath('a/x/y.js', 'a', 'b'), 'b/x/y.js');
  assert.equal(movedPath('ab/y.js', 'a', 'b'), 'ab/y.js');
  assert.equal(movedPath('a/y.js', 'a/y.js', null), null);
});

test('the file list creates and moves without writing over anything', async () => {
  const dir = temp();
  assert.deepEqual(await createEntry(dir, '', 'sub', true), { path: 'sub' });
  assert.deepEqual(await createEntry(dir, 'sub', 'a.txt', false), { path: 'sub/a.txt' });
  writeFileSync(join(dir, 'a.txt'), 'keep me');
  await assert.rejects(createEntry(dir, '', 'a.txt', false), /already/);
  await assert.rejects(createEntry(dir, '', '../out', false));
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'keep me');

  writeFileSync(join(dir, 'b.txt'), 'b');
  await assert.rejects(moveEntries(dir, ['b.txt', 'a.txt'], 'sub'), /already/);
  assert.ok(existsSync(join(dir, 'b.txt')), 'nothing moves when one of them cannot');
  assert.deepEqual((await moveEntries(dir, ['b.txt'], 'sub')).moved, [{ from: 'b.txt', to: 'sub/b.txt' }]);
  await assert.rejects(moveEntries(dir, ['sub'], 'sub'), /inside itself/);
  assert.deepEqual(topmost(['sub', 'sub/a.txt', 'subway', 'a.txt']), ['sub', 'subway', 'a.txt']);
});

test('undo moves things back and restores from the Recycle Bin without writing over anything', async () => {
  const dir = temp();
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, 'a.txt'), 'a');
  const { moved } = await moveEntries(dir, ['a.txt'], 'sub');
  writeFileSync(join(dir, 'a.txt'), 'new one');
  await assert.rejects(moveBack(dir, moved), /already/);
  await renameEntry(dir, 'a.txt', 'other.txt');
  assert.deepEqual((await moveBack(dir, moved)).moved, [{ from: 'sub/a.txt', to: 'a.txt' }]);
  assert.equal(readFileSync(join(dir, 'a.txt'), 'utf8'), 'a');

  // A Recycle Bin made by hand, in the shape Windows writes it.
  const bin = temp();
  const user = join(bin, 'S-1-5-21');
  mkdirSync(user);
  const gone = join(dir, 'sub', 'gone.txt');
  const record = (id, at, text) => {
    const name = Buffer.from(gone + '\0', 'utf16le');
    const head = Buffer.alloc(28);
    head.writeBigInt64LE(2n, 0);
    head.writeBigInt64LE((BigInt(at) + 11644473600000n) * 10000n, 16);
    head.writeInt32LE(name.length / 2, 24);
    writeFileSync(join(user, `$I${id}.txt`), Buffer.concat([head, name]));
    writeFileSync(join(user, `$R${id}.txt`), text);
  };
  record('OLD', 1000, 'older');
  record('NEW', 5000, 'newer');
  await assert.rejects(restoreFromBin([gone], 9000, () => bin), /no longer/);
  await restoreFromBin([gone], 500, () => bin);
  assert.equal(readFileSync(gone, 'utf8'), 'newer');
  assert.deepEqual(readdirSync(user).sort(), ['$IOLD.txt', '$ROLD.txt']);
  await assert.rejects(restoreFromBin([gone], 500, () => bin), /already/);
});

test('a usage limit is recorded, and "continue" can be scheduled for its reset', async () => {
  let mode = 'limit';
  const s = setup({ mode: () => mode });
  project(s.c);
  await s.c.send('claude', 'one');
  const index = s.c.state().messages.findIndex((m) => m.limit);
  const { limit, text } = s.c.state().messages[index];
  assert.equal(text, 'Latte reached a usage limit. The reply stopped partway.');
  assert.equal(limit.agent, 'claude');
  assert.equal(limit.label, '5 hour limit');
  s.c.sendLater(index);
  assert.deepEqual(s.c.state().later, { agent: 'claude', text: 'Continue where you left off.', at: limit.resets + 30 });
  s.c.editLater('carry on');
  assert.equal(s.c.state().later.text, 'carry on');
  assert.equal(s.c.state().queued, null);
  mode = 'ok';
  await s.c.sendLaterNow();
  assert.equal(s.c.state().later, null);
  assert.match(s.prompts()[1].prompt, /carry on$/);
});

test('only limit errors count as limits, and the one that resets last is picked', () => {
  assert.ok(isLimitError('Claude could not finish: rate_limit'));
  assert.ok(isLimitError("You've hit your usage limit."));
  assert.ok(!isLimitError('Codex ended without a result.'));
  assert.deepEqual(usedUp([['a', 100, 200], ['b', 100, 300], ['c', 50, 400]], 100000), { label: 'b', resets: 300 });
  assert.equal(usedUp([['a', 100, 50]], 100000), null);
});

test('a scheduled message sends at its time, and waits for you if long overdue', async () => {
  let mode = 'limit';
  const s = setup({ App: Workspace, mode: () => mode });
  const w = s.c;
  project(w.active);
  await w.active.send('claude', 'one');
  w.active.sendLater(w.active.state().messages.findIndex((m) => m.limit));
  const { at } = w.active.state().later;
  w.sendDue(at * 1000 - 1000);
  assert.equal(s.prompts().length, 1);
  w.sendDue(at * 1000 + 3600000);
  assert.equal(w.active.state().later.at, null);
  assert.equal(s.prompts().length, 1);
  w.active.later.set(w.active.project.id, { agent: 'claude', text: 'on time', at });
  mode = 'ok';
  w.sendDue(at * 1000 + 1000);
  await waitFor(() => s.prompts().length === 2 && !w.running);
  assert.match(s.prompts()[1].prompt, /on time$/);
  assert.equal(w.active.state().later, null);
});

test('saved messages are cleaned, kept across restarts, and only a / with part of a name lists them', () => {
  const { c, data } = setup();
  c.saveSaved([{ name: ' /wrap  up ', text: ' Update the notes. ' }, { name: 'Wrap Up', text: 'again' }, { name: '', text: 'x' }, { name: 'empty', text: ' ' }]);
  assert.deepEqual(c.state().saved, [{ name: 'wrap up', text: 'Update the notes.' }]);
  assert.deepEqual(cleanSaved(JSON.parse(readFileSync(join(data, 'saved.json'), 'utf8'))), c.state().saved);
  assert.equal(savedFor(c.state().saved, '/wrap').length, 1);
  assert.equal(savedFor(c.state().saved, '/').length, 1);
  for (const typed of ['hello', '/compact', '/wrap\nup']) assert.equal(savedFor(c.state().saved, typed), null);
});

test('a /name shows as typed in the chat, and the AI is sent the saved message', async () => {
  const { c, prompts } = setup();
  project(c);
  c.saveSaved([{ name: 'Wrap Up', text: 'Update the notes.' }]);
  await c.send('codex', '/wrap up');
  assert.equal(prompts().at(-1).prompt, 'Update the notes.');
  assert.equal(c.state().messages.find((m) => m.from === 'user').text, '/wrap up');
  await c.send('codex', '/wrap up\nand the log');
  assert.equal(prompts().at(-1).prompt, 'Update the notes.\nand the log');
  assert.equal(expandSaved(c.state().saved, 'say /wrap up'), 'say /wrap up');
  assert.equal(savedFor(c.state().saved, '/wrap up'), null);
});

test('the phone is given a limit card and can schedule, change and cancel the message', async () => {
  const s = setup({ mode: () => 'limit', App: Workspace });
  const w = s.c;
  project(w.active);
  await w.active.send('claude', 'one');
  const id = w.active.project.id;
  const projectId = w.home().projects[0].id;
  const card = () => w.chat(id).messages.find((m) => m.limit);
  assert.equal(card().limit.live, true);
  const to = { project: projectId, chat: id };
  await w.phoneLater({ ...to, action: 'set', index: card().index });
  assert.ok(w.chat(id).later.at > Date.now() / 1000);
  assert.equal(card().limit.live, false);
  await w.phoneLater({ ...to, action: 'edit', text: 'carry on' });
  assert.equal(w.chat(id).later.text, 'carry on');
  await w.phoneLater({ ...to, action: 'cancel' });
  assert.equal(w.chat(id).later, null);
  await assert.rejects(w.phoneLater({ ...to, action: 'delete' }));
});

test('a project can set what its new chats start with, over the Defaults, and other chats are left alone', () => {
  const { c, data } = setup();
  project(c);
  const before = c.state().chatId;
  c.saveDefaults({ ...c.state().defaults, models: { claude: 'sonnet' } });
  c.saveNotes(before, 'keep this chat');
  c.saveProjectSettings({ models: { claude: 'opus' }, efforts: { claude: 'high' }, accounts: { claude: 'gone' }, auto: true });
  assert.equal(c.state().model.claude, 'opus'); // the open chat has no messages yet
  c.newChat();
  assert.deepEqual([c.state().model.claude, c.state().effort.claude, c.state().auto, c.state().chosen.claude], ['opus', 'high', true, 'default']);
  assert.ok(existsSync(join(data, 'project-settings.json')));
  assert.throws(() => c.saveProjectSettings({ models: { claude: 'nonsense' } }), /not on the list/);
  project(c); // another folder follows the Defaults only
  assert.deepEqual([c.state().model.claude, c.state().auto, c.state().projectSettings], ['sonnet', false, null]);
});

test('the preview opens only plain web addresses, and fills in the rest', () => {
  assert.equal(previewAddress('localhost:5173'), 'http://localhost:5173/');
  assert.equal(previewAddress('127.0.0.1:3000/app'), 'http://127.0.0.1:3000/app');
  assert.equal(previewAddress('5173'), 'http://localhost:5173/');
  assert.equal(previewAddress(':8080'), 'http://localhost:8080/');
  assert.equal(previewAddress('example.com'), 'https://example.com/');
  assert.equal(previewAddress('example.com:8443/x'), 'https://example.com:8443/x');
  assert.equal(previewAddress('  http://localhost:3000  '), 'http://localhost:3000/');
  for (const bad of ['', '   ', 'javascript:alert(1)', 'file:///C:/secret.txt', 'data:text/html,hi', 'mailto:a@b.c', 'ftp://example.com',
    'https://user:pass@example.com', 'two words', 'chrome://settings', null, undefined]) assert.equal(previewAddress(bad), null, String(bad));
});

test('the preview page is placed inside the window in whole pixels', () => {
  assert.deepEqual(previewBounds({ x: 10.4, y: 20.6, width: 300.2, height: 200 }), { x: 10, y: 21, width: 300, height: 200 });
  assert.deepEqual(previewBounds({ x: 100, y: 50, width: 400, height: 300 }, 1.5), { x: 150, y: 75, width: 600, height: 450 });
  assert.deepEqual(previewBounds({ x: 900, y: 0, width: 500, height: 300 }, 1, { width: 1000, height: 700 }), { x: 900, y: 0, width: 100, height: 300 }, 'cut off at the window edge');
  assert.deepEqual(previewBounds({ x: -5, y: -5, width: 50, height: 50 }), { x: 0, y: 0, width: 50, height: 50 });
  for (const bad of [null, {}, { x: 0, y: 0, width: 0, height: 10 }, { x: 2000, y: 0, width: 10, height: 10 }, { x: NaN, y: 0, width: 5, height: 5 }]) assert.equal(previewBounds(bad, 1, { width: 1000, height: 700 }), null);
});

test('the preview lists each server port once, in order', () => {
  assert.deepEqual(serverPorts([{ key: 'a#1', port: 8080 }, { key: 'a#2', port: 5173 }, { key: 'a#1', port: 5173 }]), [5173, 8080]);
  assert.deepEqual(serverPorts([]), []);
});

test('the browser part has its own keys, and Ctrl+Shift+Q is not taken by anything else', () => {
  const press = (key, mods = {}) => previewKey({ key, type: 'keyDown', control: false, shift: false, alt: false, meta: false, ...mods });
  assert.equal(press('Q', { control: true, shift: true }), 'toggle');
  assert.equal(press('q', { control: true, shift: true }), 'toggle');
  assert.equal(press('q', { control: true }), null, 'Ctrl+Q stays the quick chat');
  assert.equal(press('l', { control: true }), 'address');
  assert.equal(press('r', { control: true }), 'reload');
  assert.equal(press('F5'), 'reload');
  assert.equal(press('ArrowLeft', { alt: true }), 'back');
  assert.equal(press('ArrowRight', { alt: true }), 'forward');
  assert.equal(press('q', { control: true, shift: true, alt: true }), null);
  assert.equal(previewKey({ key: 'q', ctrlKey: true }), null);
  assert.equal(previewKey({ key: 'Q', control: true, shift: true, type: 'keyUp' }), null, 'only a press counts');
  assert.equal(previewKey({ key: 'Q', control: true, shift: true }), 'toggle', 'a page key event has no type');
  // No other shortcut in the window uses Ctrl+Shift+Q.
  const app = readFileSync(join(ROOT, 'src/ui/app.jsx'), 'utf8');
  assert.equal([...app.matchAll(/key: 'Ctrl\+Shift\+Q'/g)].length, 1);
});

test('an HTML file opens over localhost with only its own folder, and only with its key', async () => {
  const outer = temp();
  writeFileSync(join(outer, 'secret.txt'), 'secret');
  const dir = join(outer, 'mockups');
  mkdirSync(join(dir, '.git'), { recursive: true });
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'a page.html'), '<title>mockup</title>');
  writeFileSync(join(dir, 'assets', 'style.css'), 'body{}');
  writeFileSync(join(dir, '.env'), 'KEY=1');
  writeFileSync(join(dir, '.git', 'config'), 'x');
  symlinkSync(outer, join(dir, 'out'), 'junction');
  const servers = new PageServers();
  try {
    await assert.rejects(servers.address(join(outer, 'secret.txt')), /Only HTML/);
    const first = new URL(await servers.address(join(dir, 'a page.html')));
    const get = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: first.port, path, method, headers }, (res) => {
        let text = '';
        res.on('data', (d) => { text += d; });
        res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal((await get('/a%20page.html')).status, 403, 'no key');
    assert.equal((await get('/a%20page.html?brewhouse-key=wrong')).status, 403);
    const opened = await get(first.pathname + first.search);
    assert.deepEqual([opened.status, opened.headers.location], [302, '/a%20page.html']);
    const cookie = opened.headers['set-cookie'][0].split(';')[0];
    assert.equal((await get('/a%20page.html', { cookie })).text, '<title>mockup</title>');
    const style = await get('/assets/style.css', { cookie });
    assert.deepEqual([style.status, style.headers['content-type']], [200, 'text/css; charset=utf-8']);
    for (const path of ['/.env', '/.git/config', '/../secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/out/secret.txt', '/nothing.html']) {
      assert.equal((await get(path, { cookie })).status, 404, path);
    }
    assert.equal((await get('/a%20page.html', { cookie, host: 'evil.example' })).status, 403);
    assert.equal((await get('/a%20page.html', { cookie }, 'POST')).status, 405);
    writeFileSync(join(outer, 'other.html'), 'x');
    assert.notEqual(new URL(await servers.address(join(outer, 'other.html'))).port, first.port, 'each folder has its own');
  } finally { servers.closeAll(); }
});

test('the editor and the browser have different keys, as React repeats siblings that share one', () => {
  const app = readFileSync(new URL('../src/ui/app.jsx', import.meta.url), 'utf8');
  const keys = ['Editor', 'Browser'].map((part) => app.match(new RegExp(`<${part} key=\\{([^ ]+)\\}`))?.[1]);
  assert.ok(keys[0] && keys[1]);
  assert.notEqual(keys[0], keys[1]);
});

test('the music player reads only expected fields, and puts nothing but numbers into the page', () => {
  assert.equal(cleanMusic(null), null);
  for (const [raw, repeat] of [["NONE", ""], ["ONE", "one"], ["ALL", "all"], ["REPEAT_MODE_NONE", ""], ["REPEAT_MODE_ONE", "one"]]) assert.equal(cleanMusic({ title: "x", repeat: raw }).repeat, repeat, raw);
  assert.deepEqual(cleanMusic({ title: 'Song', artist: 7, playing: 'yes', time: 12.7, duration: NaN, volume: 9, extra: 'x' }),
    { videoId: '', album: '', rating: '', shuffle: false, repeat: '', title: 'Song', artist: '', playing: false, muted: false, ad: false, time: 12, duration: 0, volume: 1 });
  for (const [action, value] of [['seek', '1; alert(1)'], ['seek', -1], ['seek', Infinity], ['volume', 2], ['constructor', 1], ['alert', 1]]) assert.equal(actionScript(action, value), null, action);
  assert.match(actionScript('seek', 42), /currentTime = 42/);
  assert.ok(actionScript('next') && actionScript('mute'));
  assert.ok(isMusicPage('https://music.youtube.com/watch?v=x') && !isMusicPage('https://music.youtube.com.evil.example/') && !isMusicPage('https://accounts.google.com/'));
  assert.ok(isArt('https://lh3.googleusercontent.com/abc') && !isArt('https://evil.example/a.png') && !isArt('file:///C:/x.png'));
});

test('music: requests to the page are built only from checked values', () => {
  const bad = "x'); alert(1); ('";
  for (const [op, args] of [['browse', { browseId: bad }], ['tabs', { videoId: bad }], ['play', { videoId: bad }], ['move', { from: bad, to: 1 }], ['jump', { index: -1 }], ['enqueue', { videoId: bad }], ['rate', { videoId: 'abc', rating: 'constructor?' }], ['add', { videoId: 'abc', playlistId: bad }], ['eval', {}]]) assert.equal(pageScript(op, args), null, op);
  assert.match(pageScript('search', { query: bad }), /"query":"x'\); alert\(1\); \('"/);
  assert.match(pageScript('play', { videoId: 'abc' }), /"playlistId":"RDAMVMabc"/);
  assert.match(pageScript('add', { videoId: 'abc', playlistId: 'VLPL1' }), /"playlistId":"PL1".*ACTION_ADD_VIDEO/);
  assert.match(pageScript('enqueue', { videoId: 'abc', next: true }), /selectedItemIndex \+ 1/);
  assert.match(pageScript('jump', { index: 4 }), /payload: 3/);
});

test('music: songs, albums, artists and categories are read out of a response', () => {
  const run = (text, browseId) => ({ text, ...(browseId && { navigationEndpoint: { browseEndpoint: { browseId } } }) });
  const column = (...runs) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } });
  const page = parsePage({ contents: [
    { musicShelfRenderer: { title: { runs: [run('Songs')] }, contents: [{ musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: 'v1' }, flexColumns: [column(run('One')), column(run('Band', 'UCband'), run(' • '), run('Record', 'MPREb_1'))],
      fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [run('3:05')] } } }] } }], continuations: [{ nextContinuationData: { continuation: 'tok' } }] } },
    { musicCarouselShelfRenderer: { header: { h: { title: { runs: [run('Albums')] } } }, contents: [
      { musicTwoRowItemRenderer: { title: { runs: [run('Record')] }, navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_1' } } } },
      { musicNavigationButtonRenderer: { buttonText: { runs: [run('Chill')] }, clickCommand: { browseEndpoint: { browseId: 'FEcat', params: 'p1' } } } }] } },
  ] });
  assert.deepEqual(page.sections.map((s) => [s.title, s.items.map((x) => x.kind)]), [['Songs', ['song']], ['Albums', ['album', 'category']]]);
  assert.deepEqual(page.sections[0].items[0], { title: 'One', subtitle: 'Band · Record', duration: '3:05', art: '', artistId: 'UCband', albumId: 'MPREb_1', kind: 'song', videoId: 'v1', play: { videoId: 'v1' } });
  assert.equal(page.more, 'tok');
  assert.deepEqual(parsePage(null).sections, []);
  const album = parsePage({ header: { musicResponsiveHeaderRenderer: { title: { runs: [run('Vanity')] }, thumbnail: { thumbnails: [{ url: 'https://lh3.googleusercontent.com/cover' }] } } },
    contents: { musicShelfRenderer: { contents: [{ musicResponsiveListItemRenderer: { playlistItemData: { videoId: 'v3' }, flexColumns: [column(run('Universe'))] } }] } } });
  assert.equal(album.sections[0].items[0].art, 'https://lh3.googleusercontent.com/cover');
  assert.equal(queueItem({ playlistPanelVideoRenderer: { videoId: 'v2', title: { runs: [run('Two')] } } }).title, 'Two');
  assert.equal(queueItem({}), null);
  const tab = (id, pageType) => ({ tabRenderer: { endpoint: { browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } } } });
  assert.deepEqual(parseTabs({ a: { tabs: [tab('L', 'MUSIC_PAGE_TYPE_TRACK_LYRICS'), tab('R', 'MUSIC_PAGE_TYPE_TRACK_RELATED')] } }), { lyrics: 'L', related: 'R' });
  assert.equal(parsePlainLyrics({ x: { musicDescriptionShelfRenderer: { description: { runs: [run('la la')] } } } }), 'la la');
});

test('music: timed lyrics are used only from a version as long as the song', async () => {
  assert.deepEqual(parseLrc('[00:12.50] second\n[00:03.10] first\n[ar:x]\n[00:20.00][00:40.00] again'), [{ at: 3.1, text: 'first' }, { at: 12.5, text: 'second' }, { at: 20, text: 'again' }, { at: 40, text: 'again' }]);
  const song = { title: 'Song', artist: 'Band', duration: 200 };
  const answer = (get, search) => async (url) => {
    const body = String(url).includes('/search') ? search : get;
    return body === null ? { status: 404, ok: false } : { status: 200, ok: true, json: async () => body };
  };
  assert.equal((await findLyrics(song, answer({ duration: 201, syncedLyrics: '[00:01.00] hi' }, []))).lines.length, 1);
  assert.deepEqual(await findLyrics(song, answer(null, [{ duration: 230, syncedLyrics: '[00:01.00] video cut', plainLyrics: 'words' }])), { lines: [], plain: 'words' });
  assert.equal((await findLyrics(song, answer(null, [{ duration: 230, syncedLyrics: '[00:01.00] no' }, { duration: 199, syncedLyrics: '[00:01.00] yes' }]))).lines[0].text, 'yes');
  await assert.rejects(findLyrics(song, async () => ({ status: 500, ok: false })));
});

test('deleting a project takes it out of Brewhouse, keeps its folder, and keeps its chats unless asked', async () => {
  const { c: w } = setup({ App: Workspace });
  const keep = temp();
  const other = temp();
  w.openFolder(other);
  w.active.trust();
  await w.active.send('claude', 'stay');
  w.openFolder(keep);
  w.active.trust();
  await w.active.send('claude', 'hello');
  const chat = w.active.project.id;
  const id = w.state().projects.find((p) => p.folder === keep).id;
  const has = () => w.state().projects.some((p) => p.id === id);
  assert.equal(w.state().projects.find((p) => p.id === id).chatCount, 1);

  await w.removeProject(id, false);
  assert.ok(!has());
  assert.equal(w.state().folder, other, 'another project is shown');
  assert.ok(existsSync(keep));
  assert.ok(!w.home().projects.some((p) => p.id === id), 'gone from the phone too');
  assert.equal(w.project(id), null);
  assert.ok(!setup({ App: Workspace, data: w.options.dataDir }).c.state().projects.some((p) => p.id === id), 'still gone after a restart');

  w.openFolder(keep);
  assert.ok(has());
  assert.ok(w.state().chats.some((x) => x.id === chat), 'its chats come back');

  await w.removeProject(id, true);
  assert.ok(!has());
  assert.ok(existsSync(keep));
  w.openFolder(keep);
  assert.ok(!w.state().chats.some((x) => !x.empty), 'its chats are gone for good');
  assert.equal(w.active.project.chat.messages.length, 0);
  assert.equal(w.state().projects.find((p) => p.folder === other).chatCount, 1, 'other projects keep theirs');
});

test('a project cannot be deleted while an AI is working in it', async () => {
  const { c: w } = setup({ App: Workspace });
  w.openFolder(temp());
  const id = w.state().projects[0].id;
  w.active.run = { agent: 'claude' };
  await assert.rejects(w.removeProject(id, true), /still working/);
  w.active.run = null;
  assert.ok(w.state().projects.some((p) => p.id === id));
});

test('other computers are listed only when they answer as Brewhouse, at the address that answered', async () => {
  const { findComputers } = await import('../src/core/companion.js');
  const node = (HostName, ip, more = {}) => ({ HostName, DNSName: `${HostName.toLowerCase()}.tail1.ts.net.`, TailscaleIPs: [ip], OS: 'windows', Online: true, ...more });
  const status = async () => ({
    Self: node('DESKTOP-AB12', '100.64.0.1'),
    Peer: { a: node('MSI', '100.64.0.2'), b: node('Office', '100.64.0.3'), c: node('Asleep', '100.64.0.4', { Online: false }), d: node('pixel', '100.64.0.5', { OS: 'android' }) },
  });
  const asked = [];
  const ask = async (url) => {
    asked.push(url);
    if (url.startsWith('http://100.64.0.2:')) return { ok: true, json: async () => ({ id: '/desk' }) };
    if (url.includes('100.64.0.3')) return { ok: true, json: async () => ({ name: 'something else' }) };
    throw new Error('refused');
  };
  assert.deepEqual(await findComputers({ status, ask, port: 1234 }), [{ id: 'msi', label: 'MSI', url: 'http://100.64.0.2:1234' }]);
  assert.ok(!asked.some((u) => /asleep|pixel|100\.64\.0\.[145]|desktop-ab12/i.test(u)), 'not itself, not one that is off, not a phone');
  assert.deepEqual(await findComputers({ status: async () => { throw new Error('no tailscale'); } }), []);
});

test('paired computers are remembered, with the one last used', async () => {
  const { Paired } = await import('../src/core/companion.js');
  const dir = temp();
  const p = new Paired(dir);
  assert.equal(p.last, 'local');
  assert.deepEqual(p.list([{ id: 'msi', label: 'Laptop', url: 'http://100.64.0.2:1' }]), [{ id: 'msi', label: 'Laptop', online: true, paired: false }]);
  p.add({ id: 'msi', label: 'Laptop', url: 'http://100.64.0.2:1' });
  p.use('msi');
  const again = new Paired(dir);
  assert.equal(again.last, 'msi');
  assert.deepEqual(again.list([]), [{ id: 'msi', label: 'Laptop', online: false, paired: true }]);
  writeFileSync(join(dir, 'companion.json'), '{ damaged');
  assert.deepEqual(new Paired(dir).computers, []);
});

test('a phone paired for music gets the music and nothing else', async () => {
  const music = { now: async () => ({ title: 'Universe' }), picture: async () => '', act: async () => {}, call: async () => 'found' };
  const phone = await phoneSetup({ music, listComputers: async () => [] });
  try {
    phone.newCode();
    const paired = await ask(phone, '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: phone.status().code, music: true }) });
    assert.equal(paired.status, 200);
    const cookie = /phone=[^;]+/.exec(JSON.stringify(paired))[0];
    assert.equal(phone.status().devices[0].access, 'music');
    const get = (path) => ask(phone, path, { headers: { cookie } });
    const post = (path, body) => ask(phone, path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    assert.equal(JSON.parse((await get('/api/me')).text).access, 'music');
    assert.match((await get('/api/music')).text, /Universe/);
    assert.equal((await get('/api/music/computers')).status, 200);
    assert.equal((await post('/api/music', { op: 'toggle' })).status, 200);
    for (const path of ['/api/home', '/api/project/abc', '/api/chat/abc', '/api/logo/abc', '/api/push-key', '/api/desk/events']) assert.equal((await get(path)).status, 403, path);
    for (const path of ['/api/send', '/api/answer', '/api/stop', '/api/board', '/api/checkin', '/api/later', '/api/push', '/api/restart', '/api/desk/rpc']) assert.equal((await post(path, {})).status, 403, path);
    assert.equal((await get('/dist/app.js')).status, 403);
  } finally { phone.close(); }
});

test('another computer can be switched to only when Brewhouse answers there', async () => {
  const { withReady } = await import('../src/core/phoneMusic.js');
  const list = [{ here: true, online: true, url: 'a' }, { here: false, online: true, url: 'b' }, { here: false, online: true, url: 'c' }, { here: false, online: false, url: 'd' }];
  const ask = async (url) => { if (url.startsWith('b/')) return { ok: true, json: async () => ({ id: '/desk' }) }; throw new Error('timeout'); };
  assert.deepEqual((await withReady(list, ask)).map((c) => c.ready), [true, true, false, false]);
});

async function publishSetup(misbehave = () => null) {
  const { Publisher, github } = await import('../src/core/publish.js');
  const folder = temp();
  mkdirSync(join(folder, 'release'));
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ build: { publish: [{ provider: 'github', owner: 'me', repo: 'app-releases' }] } }));
  writeFileSync(join(folder, 'release', '.progress.json'), JSON.stringify({ state: 'done', stage: 'check', version: '1.2.3', previous: '1.2.2', startedAt: 1 }));
  writeFileSync(join(folder, 'release', 'Brewhouse-Setup.exe'), Buffer.alloc(300000, 7));
  writeFileSync(join(folder, 'release', 'Brewhouse-Setup.exe.blockmap'), 'blocks');
  writeFileSync(join(folder, 'release', 'latest.yml'), 'version: 1.2.3\nsize: 300000\n');
  const calls = [];
  let release = null;
  const server = (await import('node:http')).createServer((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const body = Buffer.concat(parts);
      const url = new URL(req.url, 'http://x');
      const name = url.searchParams.get('name');
      const what = name ? `upload ${name}` : `${req.method} ${url.pathname.replace('/repos/me/app-releases', '')}`;
      calls.push(what);
      assert.equal(req.headers.authorization, 'Bearer test-token');
      const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(value === undefined ? '' : JSON.stringify(value)); };
      const json = !name && body.length ? JSON.parse(body) : null;
      if (what === 'PATCH /releases/5') release = { ...release, draft: false };
      const bad = misbehave(what, { res, send });
      if (bad) return;
      if (what === 'GET /releases') return send(200, release ? [release] : []);
      if (what === 'POST /releases') { release = { id: 5, ...json }; return send(201, release); }
      if (name) return send(201, { size: body.length });
      if (what === 'DELETE /releases/5') { release = null; return send(204); }
      return send(200, release);
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const before = { ...github };
  const at = `http://127.0.0.1:${server.address().port}`;
  Object.assign(github, { api: at, uploads: at, accounts: async () => ['someone-else', 'me'], token: async () => 'test-token' });
  const p = new Publisher();
  return { p, folder, calls, github, release: () => release, set: (r) => { release = r; },
    status: () => p.status(folder, releaseStatus(folder)),
    close: () => { Object.assign(github, before); server.closeAllConnections(); server.close(); } };
}

test('publishing makes a draft, uploads latest.yml last, and only then goes public', async () => {
  const t = await publishSetup();
  try {
    assert.equal(t.status().state, 'ready');
    await t.p.publish(t.folder, 'My notes');
    assert.deepEqual(t.calls, ['GET /releases', 'POST /releases', 'upload Brewhouse-Setup.exe.blockmap', 'upload Brewhouse-Setup.exe', 'upload latest.yml', 'PATCH /releases/5']);
    assert.equal(t.release().draft, false);
    assert.equal(t.release().body, 'My notes');
    assert.equal(t.release().tag_name, 'v1.2.3');
    assert.equal(t.status().state, 'published');
    assert.ok(!JSON.stringify(t.status()).includes('test-token'));
    const { Publisher } = await import('../src/core/publish.js');
    assert.equal(new Publisher().status(t.folder, releaseStatus(t.folder)).state, 'published', 'remembered after a restart');
  } finally { t.close(); }
});

test('a failed upload removes the draft and never goes public', async () => {
  const t = await publishSetup((what, { send }) => what === 'upload Brewhouse-Setup.exe' && (send(500, {}), true));
  try {
    await t.p.publish(t.folder, 'Notes');
    assert.equal(t.status().state, 'failed');
    assert.ok(t.calls.includes('DELETE /releases/5'));
    assert.ok(!t.calls.some((c) => c.startsWith('PATCH') || c === 'upload latest.yml'));
  } finally { t.close(); }
});

test('cancelling during an upload removes the draft', async () => {
  let t;
  t = await publishSetup((what) => { if (what !== 'upload Brewhouse-Setup.exe') return false; t.p.cancel(t.folder); return true; });
  try {
    await t.p.publish(t.folder, 'Notes');
    assert.equal(t.status().state, 'ready');
    assert.equal(t.release(), null);
  } finally { t.close(); }
});

test('if the answer to going public is lost, a release that did go public is not deleted', async () => {
  const t = await publishSetup((what, { res }) => what === 'PATCH /releases/5' && (res.socket.destroy(), true));
  try {
    await t.p.publish(t.folder, 'Notes');
    assert.equal(t.status().state, 'published');
    assert.ok(!t.calls.includes('DELETE /releases/5'));
  } finally { t.close(); }
});

test('a version that is already on GitHub is left alone, and so are files from another build', async () => {
  const t = await publishSetup();
  try {
    t.set({ id: 9, tag_name: 'v1.2.3', draft: false });
    await t.p.publish(t.folder, 'Notes');
    assert.match(t.status().error, /already published/);
    assert.deepEqual(t.calls, ['GET /releases']);
    t.set(null);
    writeFileSync(join(t.folder, 'release', 'latest.yml'), 'version: 1.2.2\nsize: 300000\n');
    await t.p.publish(t.folder, 'Notes');
    assert.match(t.status().error, /not the 1.2.3 build/);
    assert.deepEqual(t.calls, ['GET /releases']);
  } finally { t.close(); }
});

test('nothing is published for an account that is not signed in here', async () => {
  const t = await publishSetup();
  try {
    t.github.accounts = async () => ['someone-else'];
    await t.p.publish(t.folder, 'Notes');
    assert.match(t.status().error, /not signed in/);
    assert.deepEqual(t.calls, []);
  } finally { t.close(); }
});

test('the browser keeps at least one tab, at most eight, and closing the front one picks its neighbour', () => {
  let n = 0; const id = () => 't' + ++n;
  let s = savedTabs(null, id, 'http://localhost:5173/');
  assert.deepEqual(s, { tabs: [{ id: 't1', url: 'http://localhost:5173/', title: '' }], active: 't1' });
  s = addTab(addTab(s, id), id);
  assert.equal(s.active, 't3');
  assert.equal(dropTab({ ...s, active: 't2' }, 't2', id).active, 't3');
  assert.equal(dropTab(s, 't3', id).active, 't2');
  assert.equal(dropTab(s, 't1', id).active, 't3');
  assert.equal(dropTab(savedTabs(null, id), 't4', id).tabs.length, 1);
  while (s.tabs.length < MAX_TABS) s = addTab(s, id);
  assert.equal(addTab(s, id), s);
  assert.equal(savedTabs({ tabs: [{ id: '../x' }, { id: 'ok', url: 5 }, { id: 'ok' }], active: 'gone' }, id).tabs.length, 1);
});

test('a clicked link reuses the tab that has it or an empty one, and otherwise opens a new tab', () => {
  let n = 0; const id = () => 'n' + ++n;
  const s = { tabs: [{ id: 'a', url: 'http://a/', title: '' }, { id: 'b', url: 'http://b/', title: '' }], active: 'a' };
  assert.equal(tabFor(s, 'http://b/', id).active, 'b');
  assert.equal(tabFor(s, 'http://c/', id).tabs.length, 3);
  assert.equal(tabFor({ ...s, tabs: [...s.tabs, { id: 'e', url: '', title: '' }] }, 'http://c/', id).active, 'e');
});

test('Ctrl+T and Ctrl+W are the browser’s tab keys, and Ctrl+Shift+W still goes to the chat', () => {
  assert.equal(previewKey({ key: 't', control: true }), 'newtab');
  assert.equal(previewKey({ key: 'w', control: true }), 'closetab');
  assert.equal(previewKey({ key: 'W', control: true, shift: true }), 'chat');
});

// YouTube Music can join the next song onto the same stream, so the <video> clock counts all of them. The player's is per song.
async function musicPage({ ad = false, player = true } = {}) {
  const { READ, actionScript, pageScript } = await import('../src/core/music.js');
  const { runInNewContext } = await import('node:vm');
  const video = { currentTime: 1758, duration: 1802, paused: false, volume: 1, muted: false };
  const sought = [];
  const movie = player ? { getVideoData: () => ({ video_id: 'abc' }), getCurrentTime: () => 38.4, getDuration: () => 215.2, seekTo: (t) => sought.push(t), isMuted: () => false } : null;
  const store = { dispatch() {} };
  const document = { querySelector: (q) => ({ video, '#movie_player': movie, '.ad-showing': ad ? {} : null,
    'ytmusic-player-queue': { queue: { store: { store: { ...store, getState: () => ({ queue: {} }) } } } },
    'ytmusic-player-bar .previous-button': { click() {} } }[q] ?? null) };
  const run = (code) => runInNewContext(code, { document, navigator: { mediaSession: { metadata: { title: 'Song', artist: 'A', album: '', artwork: [] } } } });
  return { video, sought, read: () => run(READ), act: (name, value) => run(actionScript(name, value)), ask: (op, args) => run(pageScript(op, args)) };
}

test('music: time and length are those of the song, not of everything played so far', async () => {
  const now = (await musicPage()).read();
  assert.deepEqual([now.time, now.duration], [38.4, 215.2]);
});

test('music: without the player, and during an ad, time and length come from the video', async () => {
  for (const how of [{ player: false }, { ad: true }]) {
    const now = (await musicPage(how)).read();
    assert.deepEqual([now.time, now.duration], [1758, 1802]);
  }
});

test('music: seeking goes to a time in the song', async () => {
  const page = await musicPage();
  page.act('seek', 90);
  assert.deepEqual([page.sought, page.video.currentTime], [[90], 1758]);
  const bare = await musicPage({ player: false });
  bare.act('seek', 90);
  assert.equal(bare.video.currentTime, 90);
});

test('music: starting the first song in the queue again goes to the start of the song', async () => {
  const page = await musicPage();
  page.ask('jump', { index: 0 });
  assert.deepEqual([page.sought, page.video.currentTime], [[0], 1758]);
});

test('zoom: steps like a browser, stops at 50% and 200%, and knows its keys', async () => {
  const { zoomed, zoomKey, zoomFactor } = await import('../src/core/zoom.js');
  assert.deepEqual([zoomed(1, 'in'), zoomed(1.1, 'in'), zoomed(2, 'in')], [1.1, 1.25, 2]);
  assert.deepEqual([zoomed(1, 'out'), zoomed(0.5, 'out'), zoomed(1.75, 'reset')], [0.9, 0.5, 1]);
  assert.deepEqual([zoomFactor(9), zoomFactor(0.1), zoomFactor(NaN), zoomFactor(1.25)], [2, 0.5, 1, 1.25]);
  const press = (key, more = {}) => zoomKey({ key, control: true, ...more });
  assert.deepEqual(['=', '+', '-', '_', '0', 'a'].map((k) => press(k)), ['in', 'in', 'out', 'out', 'reset', null]);
  assert.equal(press('-', { control: false }), null);
  assert.equal(press('-', { alt: true }), null);
  assert.equal(press('=', { type: 'keyUp' }), null);
});

test('tray: only a plain press of X hides the window', async () => {
  const { hidesOnClose } = await import('../src/core/tray.js');
  const x = { keep: true, quitting: false, restarting: false, updating: false, exiting: false };
  assert.equal(hidesOnClose(x), true);
  assert.equal(hidesOnClose({ ...x, keep: false }), false);
  for (const why of ['quitting', 'restarting', 'updating', 'exiting']) assert.equal(hidesOnClose({ ...x, [why]: true }), false, why);
});

test('tray: on unless turned off, and remembered', async () => {
  const { TraySettings } = await import('../src/core/tray.js');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'brewhouse-tray-'));
  assert.deepEqual([new TraySettings(dir).keep, new TraySettings(dir).told], [true, false]);
  new TraySettings(dir).set({ keep: false });
  new TraySettings(dir).set({ told: true });
  assert.deepEqual([new TraySettings(dir).keep, new TraySettings(dir).told], [false, true]);
});

test('tray: the menu offers music only when there is some', async () => {
  const { trayItems } = await import('../src/core/tray.js');
  const names = (music) => trayItems(music, {}).map((i) => i.label ?? '-');
  assert.deepEqual(names(null), ['Open Brewhouse', '-', 'Quit Brewhouse']);
  assert.deepEqual(names({ playing: true }), ['Open Brewhouse', '-', 'Pause', 'Next song', '-', 'Quit Brewhouse']);
  assert.equal(names({ playing: false })[2], 'Play');
});

test('outside files: only a .md or .txt that Windows handed over can be read or saved', async () => {
  const { OutsideFiles } = await import('../src/core/outsideFiles.js');
  const { mkdtempSync, writeFileSync, readFileSync, realpathSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'brewhouse-outside-')));
  const md = join(dir, 'Log book.md'), txt = join(dir, 'b.TXT'), other = join(dir, 'other.md'), js = join(dir, 'c.js');
  for (const f of [md, txt, other, js]) writeFileSync(f, 'one');
  const files = new OutsideFiles(dir);
  assert.equal(files.handed(['--flag', '.', js, md, 'b.TXT', join(dir, 'missing.md')], dir), 2);
  assert.deepEqual(files.take(), [md, txt]);
  assert.deepEqual(files.take(), []);
  const open = files.read(md);
  assert.equal(open.text, 'one');
  assert.ok(files.write(md, { ...open, text: 'two' }).stamp);
  assert.equal(readFileSync(md, 'utf8'), 'two');
  assert.deepEqual(files.write(md, { ...open, text: 'three' }), { conflict: true });
  for (const p of [other, js]) {
    assert.ok(files.read(p).error);
    assert.ok(files.write(p, { text: 'no', stamp: 'x' }).error);
    assert.equal(files.stamp(p), null);
    assert.equal(readFileSync(p, 'utf8'), 'one');
  }
  assert.equal(new OutsideFiles(dir).read(txt).text, 'one', 'remembered after a restart');
});

test("publishing without release notes is refused before anything reaches GitHub", async () => {
  const { Publisher, github } = await import("../src/core/publish.js");
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const folder = mkdtempSync(join(tmpdir(), "brewhouse-nonotes-"));
  mkdirSync(join(folder, "release"));
  writeFileSync(join(folder, "package.json"), JSON.stringify({ build: { publish: [{ provider: "github", owner: "someone", repo: "app" }] } }));
  writeFileSync(join(folder, "release", ".progress.json"), JSON.stringify({ state: "done", stage: "check", version: "1.2.3", previous: "1.2.2", startedAt: Date.now() }));
  const before = github.accounts;
  let asked = false;
  github.accounts = async () => { asked = true; return []; };
  try {
    for (const notes of ["", "  \n ", undefined]) {
      const p = new Publisher();
      await p.publish(folder, notes);
      assert.equal(p.jobs.get(folder).state, "failed");
      assert.match(p.jobs.get(folder).error, /no release notes/);
    }
    assert.equal(asked, false);
  } finally { github.accounts = before; }
});

test('discord: the status says what is playing, and nothing when paused or during an ad', async () => {
  const { activityFor, same } = await import('../src/core/discord.js');
  const song = { playing: true, ad: false, title: 'Song', artist: 'Artist', time: 10, duration: 200, videoId: 'abc123', artUrl: 'https://i.ytimg.com/a.jpg' };
  assert.deepEqual(activityFor(song, 100000), { type: 2, details: 'Song', state: 'Artist', assets: { large_image: 'https://i.ytimg.com/a.jpg' }, timestamps: { start: 90000, end: 290000 }, buttons: [{ label: 'Listen on YouTube Music', url: 'https://music.youtube.com/watch?v=abc123' }] });
  for (const now of [null, { ...song, playing: false }, { ...song, ad: true }]) assert.equal(activityFor(now, 0), null);
  assert.equal(activityFor({ ...song, title: 'x' }, 0).details.length, 2);
  assert.equal(activityFor({ ...song, title: 'x'.repeat(300) }, 0).details.length, 128);
  assert.ok(same(activityFor(song, 100000), activityFor(song, 101200)), 'clock wobble');
  assert.ok(!same(activityFor(song, 100000), activityFor({ ...song, time: 90 }, 100000)), 'a seek');
  assert.ok(!same(activityFor(song, 100000), null));
});

test('discord: off by default; on, it shows the song and clears it on pause; off again, it disconnects', async () => {
  const { DiscordPresence } = await import('../src/core/discord.js');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const net = (await import('node:net')).default;
  const path = '\\\\.\\pipe\\brewhouse-discord-test-' + process.pid;
  const got = [];
  let connections = 0, closed = 0;
  const reply = (socket, data) => { const body = Buffer.from(JSON.stringify(data)); const head = Buffer.alloc(8); head.writeInt32LE(1, 0); head.writeInt32LE(body.length, 4); socket.write(Buffer.concat([head, body])); };
  const server = net.createServer((socket) => {
    connections++;
    socket.on('close', () => { closed++; });
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 8 && buffer.length >= 8 + buffer.readInt32LE(4)) {
        const op = buffer.readInt32LE(0), end = 8 + buffer.readInt32LE(4);
        const message = JSON.parse(buffer.subarray(8, end).toString());
        buffer = buffer.subarray(end);
        if (op === 0) reply(socket, { evt: 'READY' }); else got.push(message.args.activity);
      }
    });
  });
  await new Promise((ok) => server.listen(path, ok));
  const dir = mkdtempSync(join(tmpdir(), 'brewhouse-discord-'));
  let now = { playing: true, title: 'First', artist: 'A', time: 1, duration: 100 };
  const d = new DiscordPresence({ dir, read: async () => now, paths: () => [path], every: 1000000, gap: 0, retry: 0 });
  const settle = () => new Promise((ok) => setTimeout(ok, 250));
  try {
    assert.equal(d.on, false);
    await d.tick(); await settle();
    assert.equal(connections, 0, 'nothing is contacted while it is off');
    d.set(true);
    await d.tick(); await settle();
    assert.equal(got.at(-1).details, 'First');
    now = { ...now, playing: false };
    await d.tick(); await settle();
    assert.equal(got.at(-1), null);
    d.set(false); await settle();
    assert.equal(closed, 1);
    const again = new DiscordPresence({ dir, read: async () => null });
    assert.equal(again.on, false);
  } finally { d.stop(); server.close(); }
});

test('release notes: published versions only, newest first, with a summary from the bold headings', async () => {
  const { cleanReleases, summaryOf } = await import('../src/core/releaseNotes.js');
  const found = cleanReleases([
    { tag_name: 'v0.5.9', published_at: '2026-12-17T16:14:21Z', body: 'nine' }, { tag_name: 'v0.5.10', published_at: '2026-12-18T10:00:00Z', body: null },
    { tag_name: '0.5.1', published_at: '2026-12-16T06:14:21Z', body: 'one' }, { tag_name: 'v0.6.0', draft: true }, { tag_name: 'v0.7.0', prerelease: true }, { tag_name: 'nightly' },
  ]);
  assert.deepEqual(found.map((r) => r.version), ['0.5.10', '0.5.9', '0.5.1']);
  assert.equal(found[0].body, '');
  assert.deepEqual(cleanReleases({ message: 'rate limited' }), []);
  assert.equal(summaryOf('## Fixed\n- **Zoom in.** text\n- **Themes.** more\n- **A third:** x\n- **A fourth.** y'), 'Zoom in, Themes, A third');
  assert.equal(summaryOf('## Intro\n\nThe first release.'), 'The first release.');
  assert.equal(summaryOf(''), '');
});

test('release notes: the last answer is kept for when GitHub cannot be reached', async () => {
  const { ReleaseNotes } = await import('../src/core/releaseNotes.js');
  let saved = null;
  const io = { read: () => { if (saved === null) throw new Error('none'); return saved; }, write: (t) => { saved = t; } };
  let calls = 0;
  const online = new ReleaseNotes({ ...io, get: async () => { calls++; return { ok: true, json: async () => [{ tag_name: 'v1.2.3', published_at: '2026-01-01T00:00:00Z', body: 'hi' }] }; } });
  assert.equal((await online.list())[0].body, 'hi');
  await online.list();
  assert.equal(calls, 1, 'not asked again within five minutes');
  for (const get of [async () => { throw new Error('offline'); }, async () => ({ ok: false, status: 403 })]) {
    assert.deepEqual(await new ReleaseNotes({ ...io, get }).list(), [{ version: '1.2.3', date: Date.parse('2026-01-01T00:00:00Z'), body: 'hi' }]);
  }
  saved = null;
  assert.deepEqual(await new ReleaseNotes({ ...io, get: async () => { throw new Error('offline'); } }).list(), []);
});

test('a run that was not ended on purpose is found at the next start', async () => {
  const { startRun, beat, endRun, logTail } = await import('../src/core/lastExit.js');
  const dir = temp();
  assert.equal(startRun(dir, 1000), null); // the first start: nothing before it
  beat(dir, 2000);
  assert.equal(startRun(dir, 3000), 2000); // cut off: last seen alive at 2000
  endRun(dir);
  assert.equal(startRun(dir, 4000), null); // ended on purpose
  writeFileSync(join(dir, 'running.json'), 'not json');
  assert.equal(startRun(dir, 5000), null); // a damaged file claims nothing
});

test('the end of crash.log is read for the details', async () => {
  const { logTail } = await import('../src/core/lastExit.js');
  const dir = temp();
  assert.deepEqual(logTail(dir), []);
  writeFileSync(join(dir, 'crash.log'), Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n') + '\n');
  assert.deepEqual(logTail(dir, 3), ['line 10', 'line 11', 'line 12']);
});

// ---- Claude's browser
import { localAddress, TOOLS, TOOL_NAMES, browserStep, cleanInput, keyName, readText, ALLOW_RULE, SERVER_NAME } from '../src/core/browserTools.js';
import { openClaude } from '../src/core/claude.js';
import { spawn as spawnProcess } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';

test('claude browser: only pages on this computer can be opened', () => {
  for (const ok of ['localhost:5173', 'http://localhost:3000/a?b=1', 'http://127.0.0.1:8080', 'https://127.0.0.1/x', 'http://[::1]:5173/', 'http://app.localhost:3000', '  localhost:5173  ', 'HTTP://LOCALHOST:5173'])
    assert.ok(localAddress(ok), ok);
  assert.equal(localAddress('localhost:5173'), 'http://localhost:5173/');
  for (const no of ['', '   ', null, undefined, 'https://example.com', 'example.com', 'http://localhost.evil.com', 'http://evil.com/#localhost', 'http://127.0.0.1.evil.com', 'http://localhost@evil.com',
    'http://user:pass@localhost:3000', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://localhost', 'chrome://settings', 'http://192.168.1.5:3000', 'http://10.0.0.1', 'http://0.0.0.0:5173', 'http://[::ffff:8.8.8.8]'])
    assert.equal(localAddress(no), null, String(no));
});

test('claude browser: every tool has a name, a schema and a plain step, and none can be used under another name', () => {
  assert.equal(TOOLS.length, TOOL_NAMES.size);
  for (const t of TOOLS) {
    assert.match(t.name, /^[a-z_]+$/);
    assert.ok(t.description.length > 10 && t.description.length < 260, t.name);
    assert.equal(t.inputSchema.type, 'object');
    for (const need of t.inputSchema.required ?? []) assert.ok(t.inputSchema.properties[need], `${t.name} needs ${need}`);
    assert.ok(browserStep(`mcp__${SERVER_NAME}__${t.name}`), t.name);
    assert.equal(plainStep(`mcp__${SERVER_NAME}__${t.name}`, ''), browserStep(`mcp__${SERVER_NAME}__${t.name}`));
  }
  assert.equal(browserStep('click'), null, 'a tool of the same name from elsewhere is not the browser');
  assert.equal(browserStep('mcp__other__click'), null);
  assert.equal(ALLOW_RULE, `mcp__${SERVER_NAME}`);
});

test('claude browser: input from the browser part is cleaned before it reaches the page', () => {
  assert.deepEqual(cleanInput({ type: 'mouseDown', x: 99999, y: -5, button: 'evil', clickCount: 9, modifiers: ['shift', 'hack'] }), { type: 'mouseDown', x: 1279, y: 0, button: 'left', clickCount: 3, modifiers: ['shift'] });
  assert.deepEqual(cleanInput({ type: 'mouseWheel', x: 10.6, y: 20, deltaY: 99999 }), { type: 'mouseWheel', x: 11, y: 20, deltaX: 0, deltaY: 3000 });
  assert.deepEqual(cleanInput({ type: 'keyDown', keyCode: 'a' }), { type: 'keyDown', keyCode: 'a' });
  assert.equal(cleanInput({ type: 'keyDown', keyCode: 'x'.repeat(40) }), null);
  assert.equal(cleanInput({ type: 'keyDown' }), null);
  for (const bad of [null, {}, { type: 'evil' }, { type: 'loadURL', url: 'https://example.com' }, 'mouseDown']) assert.equal(cleanInput(bad), null);
  assert.equal(keyName('Enter'), 'Enter'); assert.equal(keyName(' escape '), 'Escape'); assert.equal(keyName('F13'), null); assert.equal(keyName('Control+C'), null);
});

test('claude browser: what the page lists is plain text, with a note when there is more', () => {
  const text = readText({ url: 'http://localhost:5173/', title: 'Claims', text: 'Staff Claims', rows: ['[1] button "Save"', '[2] link "Home" -> /'], more: 3 });
  assert.match(text, /Page: Claims/); assert.match(text, /\[1\] button "Save"/); assert.match(text, /3 more are not listed/);
  assert.match(readText({ url: 'x', title: '', text: '', rows: [], more: 0 }), /\(none found\)/);
});

// Runs src/core/browserServer.js as Claude Code would, against a stand-in for Brewhouse.
async function withBrowserServer(answer, run) {
  const seen = [];
  const backend = createHttpServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => { seen.push({ url: req.url, token: req.headers['x-rd-token'], body: JSON.parse(body || '{}') }); res.setHeader('content-type', 'application/json'); if (answer === 'fail') { res.writeHead(500); return res.end(); } res.end(JSON.stringify(answer(JSON.parse(body)))); });
  });
  await new Promise((ok) => backend.listen(0, '127.0.0.1', ok));
  const child = spawnProcess(process.execPath, [fileURLToPath(new URL('../src/core/browserServer.js', import.meta.url))], { env: { ...process.env, BH_URL: `http://127.0.0.1:${backend.address().port}/`, BH_TOKEN: 'secret-token' } });
  let buffer = ''; const waiting = new Map();
  child.stdout.on('data', (d) => { buffer += d; let at; while ((at = buffer.indexOf('\n')) >= 0) { const msg = JSON.parse(buffer.slice(0, at)); buffer = buffer.slice(at + 1); waiting.get(msg.id)?.(msg); } });
  let id = 0;
  const ask = (method, params) => new Promise((ok) => { const n = ++id; waiting.set(n, ok); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  try { await run({ ask, seen, notify: (method) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n') }); } finally { child.kill(); backend.close(); backend.closeAllConnections(); }
}

test('claude browser: the tool server lists the tools and passes each call to Brewhouse with the session token', async () => {
  await withBrowserServer((b) => (b.tool === 'screenshot' ? { text: 'a picture', image: { data: 'QUJD', mime: 'image/jpeg' } } : b.tool === 'click' ? { error: 'There is no element [9]' } : { text: `ran ${b.tool}` }), async ({ ask, seen, notify }) => {
    const init = await ask('initialize', { protocolVersion: '2025-03-26' });
    assert.equal(init.result.protocolVersion, '2025-03-26'); assert.equal(init.result.serverInfo.name, SERVER_NAME); assert.ok(init.result.capabilities.tools);
    notify('notifications/initialized'); // no answer is expected, and none may come back as the next one
    const list = await ask('tools/list');
    assert.deepEqual(list.result.tools.map((t) => t.name), TOOLS.map((t) => t.name));
    const read = await ask('tools/call', { name: 'read_page', arguments: { more_text: true } });
    assert.deepEqual(read.result, { isError: false, content: [{ type: 'text', text: 'ran read_page' }] });
    assert.deepEqual(seen[0], { url: '/browser', token: 'secret-token', body: { tool: 'read_page', args: { more_text: true } } });
    const shot = await ask('tools/call', { name: 'screenshot', arguments: {} });
    assert.deepEqual(shot.result.content, [{ type: 'text', text: 'a picture' }, { type: 'image', data: 'QUJD', mimeType: 'image/jpeg' }]);
    const bad = await ask('tools/call', { name: 'click', arguments: { ref: 9 } });
    assert.equal(bad.result.isError, true); assert.match(bad.result.content[0].text, /no element \[9\]/);
    const unknown = await ask('tools/call', { name: 'delete_everything', arguments: {} });
    assert.equal(unknown.error.code, -32602); assert.equal(seen.length, 3, 'an unknown tool never reaches Brewhouse');
    assert.equal((await ask('ping')).result && 'ok', 'ok');
    assert.equal((await ask('resources/list')).error.code, -32601);
  });
});

test('claude browser: the tool server says so when Brewhouse cannot be reached or refuses', async () => {
  await withBrowserServer('fail', async ({ ask }) => {
    const r = await ask('tools/call', { name: 'read_page', arguments: {} });
    assert.equal(r.result.isError, true); assert.match(r.result.content[0].text, /did not answer/);
  });
  const child = spawnProcess(process.execPath, [fileURLToPath(new URL('../src/core/browserServer.js', import.meta.url))], { env: { ...process.env, BH_URL: 'http://127.0.0.1:1/', BH_TOKEN: 'x' } });
  const reply = await new Promise((ok) => { child.stdout.once('data', (d) => ok(JSON.parse(String(d)))); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_page', arguments: {} } }) + '\n'); });
  child.kill();
  assert.equal(reply.result.isError, true); assert.match(reply.result.content[0].text, /could not be reached/);
});

// A Claude terminal that is not real: it records the command it was started with.
function fakeTerminal() {
  const seen = {}; let end;
  const term = { onData() {}, write() {}, resize() {}, stop() { end({ jobEmpty: true }); }, closed: new Promise((ok) => { end = ok; }) };
  return { seen, launchTerminal: (command, cwd, env) => { Object.assign(seen, { command, cwd, env }); return term; } };
}
const quoted = (command, flag) => new RegExp(`${flag} "([^"]+)"`).exec(command)?.[1];

test('claude browser: with it on, Claude is given the tool server, allowed to use it, and the page ends with the session', async () => {
  const { seen, launchTerminal } = fakeTerminal();
  const calls = []; let ended = 0;
  const session = await openClaude({ launchTerminal, cwd: process.cwd(), browser: { call: async (tool, args) => { calls.push([tool, args]); return { text: `did ${tool}` }; }, end: () => { ended++; } } });
  const config = quoted(seen.command, '--mcp-config');
  assert.ok(config && existsSync(config), 'a config file for the tool server was written');
  const server = JSON.parse(readFileSync(config, 'utf8')).mcpServers[SERVER_NAME];
  assert.ok(server.args[0].endsWith('browserServer.js')); assert.match(server.env.BH_URL, /^http:\/\/127\.0\.0\.1:\d+\/$/); assert.ok(server.env.BH_TOKEN);
  assert.deepEqual(JSON.parse(readFileSync(quoted(seen.command, '--settings'), 'utf8')).permissions.allow, [ALLOW_RULE], 'no approval card for every click');
  assert.match(seen.command, /--tools "Read,Glob,Grep,Write,Edit,Bash,PowerShell,WebSearch,WebFetch"/, 'the built-in tools are unchanged');
  const post = (url, token, body) => fetch(url + 'browser', { method: 'POST', headers: token ? { 'x-rd-token': token } : {}, body: JSON.stringify(body) });
  const ok = await post(server.env.BH_URL, server.env.BH_TOKEN, { tool: 'click', args: { ref: 2 } });
  assert.deepEqual(await ok.json(), { text: 'did click' }); assert.deepEqual(calls, [['click', { ref: 2 }]]);
  assert.equal((await post(server.env.BH_URL, 'wrong', { tool: 'click', args: {} })).status, 403, 'only this session may use it');
  assert.equal((await post(server.env.BH_URL, null, { tool: 'click', args: {} })).status, 403);
  assert.equal((await post(server.env.BH_URL, server.env.BH_TOKEN, { tool: 'format_disk', args: {} })).status, 404, 'a tool that is not on the list is refused');
  assert.equal(calls.length, 1);
  await session.close();
  assert.equal(ended, 1, 'the page goes when the session does'); assert.ok(!existsSync(config), 'the temporary files are removed');
});

test('claude browser: with it off, nothing about it is added', async () => {
  const { seen, launchTerminal } = fakeTerminal();
  const session = await openClaude({ launchTerminal, cwd: process.cwd() });
  assert.ok(!/mcp-config/.test(seen.command));
  assert.equal(JSON.parse(readFileSync(quoted(seen.command, '--settings'), 'utf8')).permissions, undefined);
  await session.close();
});

test('claude browser: the switch is per project, off by default, and ending it ends the page', async () => {
  const begun = []; const ended = [];
  const pages = { begin: (key) => { begun.push(key); return { call: async () => ({ text: 'ok' }), end: () => ended.push('session:' + key) }; }, end: (key) => ended.push('page:' + key) };
  const { c, prompts } = setup({ App: class extends Controller { constructor(o) { super({ ...o, browserPages: pages }); } } });
  project(c);
  const id = c.state().chatId;
  assert.deepEqual([c.state().browserAvailable, c.state().browserAllowed], [true, false]);
  await c.send('claude', 'one');
  assert.ok(!prompts().at(-1).command.includes('--mcp-config'), 'off: no tool server');
  assert.deepEqual(begun, []);
  c.setBrowser(true);
  assert.equal(c.state().browserAllowed, true);
  await c.send('claude', 'two');
  assert.ok(prompts().at(-1).command.includes('--mcp-config'), 'on: the next session has it');
  assert.deepEqual(begun, [id]);
  c.setBrowser(false);
  await waitFor(() => ended.includes(`page:${id}`) && ended.includes(`session:${id}`));
  assert.equal(c.state().browserAllowed, false);
  await c.send('claude', 'three');
  assert.ok(!prompts().at(-1).command.includes('--mcp-config'), 'off again: gone from the next session');
  assert.throws(() => { c.run = {}; c.setBrowser(true); }, /Stop the current run first/);
  c.run = null;
});

test('claude browser: where there is no browser part, the switch is not offered and does nothing', () => {
  const { c } = setup();
  project(c);
  assert.deepEqual([c.state().browserAvailable, c.state().browserAllowed], [false, false]);
  c.setBrowser(true);
  assert.equal(c.state().browserAllowed, false);
});

test('steps: only the last 30 are kept, but the count goes on, and each run starts it again', async () => {
  const { c } = setup({ mode: () => 'many' });
  project(c);
  assert.deepEqual([c.state().activity.length, c.state().activityDropped], [0, 0]);
  await c.send('claude', 'go');
  const first = c.state();
  assert.equal(first.activity.length, 30, 'the list stays short');
  assert.equal(first.activity.length + first.activityDropped, 35, 'the count is the real one');
  assert.match(first.activity.at(-1).text, /file35/); assert.match(first.activity[0].text, /file6\./, 'the oldest are the ones that go');
  await c.send('claude', 'again');
  assert.equal(c.state().activityDropped, 5, 'a new run does not add to the last one');
  assert.equal(c.state().activity.length + c.state().activityDropped, 35);
});

test('steps: a short run drops nothing', async () => {
  const { c } = setup();
  project(c);
  await c.send('claude', 'hello');
  assert.equal(c.state().activityDropped, 0);
});
