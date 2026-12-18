// Stand-in for an interactive Claude session: it takes typed input and runs the hooks, like the real one.
const fs = require('fs'), cp = require('child_process');
const command = process.argv[2];
const mode = process.env.FAKE_MODE;
const dir = command.match(/--plugin-dir "([^"]+)"/)[1];
const hooks = JSON.parse(fs.readFileSync(dir + '/hooks/hooks.json')).hooks;
const run = (event, extra = {}) => new Promise((done) => {
  const child = cp.spawn(process.execPath, hooks[event][0].hooks[0].args, { stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.on('close', () => done(out));
  child.stdin.end(JSON.stringify({ hook_event_name: event, ...extra }));
});
let typed = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (d) => {
  typed += d;
  const message = typed.match(/\x1b\[200~([\s\S]*?)\x1b\[201~\r/);
  if (!message) return;
  typed = '';
  const { permissions } = JSON.parse(fs.readFileSync(command.match(/--settings "([^"]+)"/)[1]));
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ name: 'claude', command, allow: permissions?.allow, prompt: message[1].replace(/\r/g, '\n') }) + '\n');
  await run('UserPromptSubmit');
  const settings = JSON.parse(fs.readFileSync(command.match(/--settings "([^"]+)"/)[1]));
  const [, script, url, token] = settings.statusLine.command.match(/^node "([^"]+)" (\S+) (\S+) status$/);
  await new Promise((done) => cp.spawn(process.execPath, [script, url, token, 'status'], { stdio: ['pipe', 'ignore', 'inherit'] })
    .on('close', done).stdin.end(JSON.stringify({ model: { display_name: 'Haiku' }, effort: { level: 'medium' }, cost: { total_cost_usd: 0.02 },
      context_window: { used_percentage: 27, total_input_tokens: 33000, total_output_tokens: 1000 },
      rate_limits: { five_hour: mode === 'limit' ? { used_percentage: 100, resets_at: Math.floor(Date.now() / 1000) + 3600 } : { used_percentage: 68, resets_at: 1800000000 }, seven_day: { used_percentage: 38 } } })));
  if (mode === 'limit') return run('StopFailure', { error: 'rate_limit' });
  if (command.includes(',Agent"')) {
    await run('SubagentStart', { agent_id: 'h1', agent_type: 'general-purpose' });
    await run('SubagentStop', { agent_id: 'h1', agent_type: 'general-purpose' });
  }
  if (mode === 'hang') return;
  // Waits for the test, then runs one tool or tries to finish, and logs what the hooks said back.
  if (mode === 'steer-tool' || mode === 'steer-stop') {
    while (!fs.existsSync(process.env.FAKE_LOG + '.go')) await new Promise((r) => setTimeout(r, 20));
    const heard = (said) => fs.appendFileSync(process.env.FAKE_LOG + '.steer', said);
    if (mode === 'steer-tool') {
      await run('PreToolUse', { tool_use_id: 't1', tool_name: 'Read', tool_input: {} });
      heard(await run('PostToolUse', { tool_use_id: 't1', tool_name: 'Read' }));
      return run('Stop', { last_assistant_message: 'reply from claude' });
    }
    const said = await run('Stop', { last_assistant_message: 'first reply' });
    heard(said);
    if (said) await run('Stop', { last_assistant_message: 'second reply' });
    return;
  }
  // Stops with a job still running, then carries on by itself once the test lets it.
  if (mode === 'background') {
    await run('Stop', { last_assistant_message: 'started it', background_tasks: [{ description: 'Run all tests', status: 'running' }] });
    while (!fs.existsSync(process.env.FAKE_LOG + '.go')) await new Promise((r) => setTimeout(r, 20));
    await run('UserPromptSubmit', { prompt: '<task-notification>done</task-notification>' });
    return run('Stop', { last_assistant_message: 'all tests pass', background_tasks: [] });
  }
  if (mode === 'codex-job') {
    const job = { tool_use_id: 'j1', tool_name: 'Bash', tool_input: { command: 'cd x && codex exec --sandbox read-only "draw icons"', description: 'Draw the icons' } };
    await run('PreToolUse', job);
    await run('PostToolUse', job);
    return run('Stop', { last_assistant_message: 'reply from claude' });
  }
  if (mode === 'risky') {
    const said = [];
    for (const [id, command] of [['s1', 'dir'], ['r1', 'rm -rf build']]) {
      said.push(await run('PreToolUse', { tool_use_id: id, tool_name: 'Bash', tool_input: { command } }));
    }
    const answer = said[1] ? JSON.parse(said[1]).hookSpecificOutput.permissionDecision : 'none';
    return run('Stop', { last_assistant_message: `safe:${said[0] === ''} risky:${answer}` });
  }
  if (mode === 'many') { // a long job: 35 steps, one after another
    for (let i = 1; i <= 35; i++) {
      const tool = { tool_use_id: 'm' + i, tool_name: 'Read', tool_input: { file_path: `C:/x/file${i}.txt` } };
      await run('PreToolUse', tool);
      await run('PostToolUse', tool);
    }
    return run('Stop', { last_assistant_message: 'done' });
  }
  if (mode !== 'approval') return run('Stop', { last_assistant_message: 'reply from claude' });
  const tool = { tool_use_id: 't1', tool_name: 'Bash', tool_input: { command: 'dir' } };
  await run('PreToolUse', tool);
  const answer = JSON.parse(await run('PermissionRequest', tool));
  if (answer.hookSpecificOutput.decision.behavior === 'allow') await run('PostToolUse', tool);
  run('Stop', { last_assistant_message: `decision:${answer.hookSpecificOutput.decision.behavior === 'allow'}` });
});
run('SessionStart');
