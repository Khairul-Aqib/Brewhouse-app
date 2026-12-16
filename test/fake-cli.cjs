// Stand-in for the claude and codex commands, used only by the tests.
const fs = require('fs'), cp = require('child_process'), readline = require('readline');
const [name, command] = process.argv.slice(2);
const mode = process.env.FAKE_MODE;
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const log = (prompt) => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ name, command, prompt }) + '\n');

if (name === 'claude' && command.includes('auth status')) {
  out({ loggedIn: mode !== 'loggedout', authMethod: mode === 'loggedout' ? 'none' : 'claude.ai' });
} else if (name === 'agy' && command === 'agy usage') {
  process.stdout.write('Gemini Models\tWeekly Limit Remaining\t93%\t2026-12-18T07:22:27Z\n');
} else if (name === 'agy' && command === 'agy models') {
  process.stdout.write('Fetching available models...\ngemini-big\tGemini Big\ngemini-small\tGemini Small\n');
} else if (name === 'agy') {
  const id = '11111111-2222-3333-4444-555555555555';
  const step = (s) => out({ event: 'step_update', step_update: s });
  out({ event: 'init', conversation_id: id, init: { model: 'gemini-big', permission_mode: mode === 'badsettings' ? 'always-proceed' : 'request-review' } });
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    log(JSON.parse(line).message.content);
    fs.appendFileSync(process.env.FAKE_LOG + '.commands', command + '\n');
    step({ step_index: 1, state: 'ACTIVE', step_type: 'tool', tool_name: 'write_file', tool_info: { parameters: { Path: 'made.txt' } } });
    step({ step_index: 1, state: 'ERROR', step_type: 'tool', tool_name: 'write_file', tool_info: { error: { message: 'Permission denied' } } });
    step({ step_index: 2, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'reply from ' });
    step({ step_index: 2, state: 'DONE', step_type: 'agent_response', text_delta: '[note](file:///C:/x/note.txt)\n' });
    out({ event: 'result', result: { status: 'SUCCESS', response: 'reply from note', usage: { total_tokens: 42 } } });
  });
} else if (name === 'claude' && command.includes('/usage')) {
  const used = 'Current session: 47% used · resets Dec 11, 1:40pm\nCurrent week (all models): 54% used · resets Dec 15, 1am\n';
  // "billed" stands for a version that treats /usage as an ordinary message.
  out({ num_turns: mode === 'billed' ? 1 : 0, result: used });
} else {
  const done = (text) => {
    out({ method: 'item/completed', params: { item: { type: 'agentMessage', text } } });
    out({ method: 'turn/completed', params: { turn: { status: 'completed' } } });
  };
  let listed = false;
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const m = JSON.parse(line);
    const ok = (result) => out({ id: m.id, result });
    if (m.method === 'initialize') ok({});
    if (m.method === 'account/read') ok({ account: mode === 'loggedout' ? null : { type: 'chatgpt' } });
    if (m.method === 'account/rateLimits/read') ok({ rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300 } } });
    if (m.method === 'model/list') listed = true;
    if (m.method === 'model/list') ok({ data: [{ id: 'a', model: 'codex-big', displayName: 'Big', isDefault: true, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'high' }] }, { id: 'b', model: 'codex-small', displayName: 'Small', defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }, { id: 'c', model: 'secret', hidden: true }] });
    if (m.method === 'thread/start' || m.method === 'thread/resume') {
      ok({ thread: { id: 'codex-thread' }, model: mode === 'ignoremodel' ? 'fake-codex-model' : m.params.model ?? (listed ? 'codex-big' : 'fake-codex-model'), sandbox: { type: mode === 'badsettings' ? 'workspaceWrite' : 'readOnly' }, approvalPolicy: 'on-request' });
    }
    if (m.method === 'turn/start') {
      log(m.params.input[0].text);
      fs.writeFileSync(process.env.FAKE_LOG + '.input', JSON.stringify(m.params.input));
      fs.appendFileSync(process.env.FAKE_LOG + '.efforts', (m.params.effort ?? '-') + '\n');
      if (m.params.model) fs.appendFileSync(process.env.FAKE_LOG + '.models', m.params.model + '\n');
      ok({ turn: { id: 'turn-1' } });
      if (mode === 'steer') return;
      if (mode === 'approval') out({ method: 'item/started', params: { item: { id: 'i', type: 'commandExecution', command: 'dir' } } });
      if (mode === 'hang') out({ method: 'item/started', params: { item: { id: 'h', type: 'commandExecution', command: 'long' } } });
      if (mode === 'approval') out({ id: 77, method: 'item/commandExecution/requestApproval', params: { command: 'dir', itemId: 'i' } });
      else if (mode !== 'hang') done('reply from codex');
    }
    if (m.method === 'turn/steer') {
      fs.appendFileSync(process.env.FAKE_LOG + '.steer', JSON.stringify(m.params));
      ok({ turnId: 'turn-1' });
      done('reply after steer');
    }
    if (m.id === 77 && m.result) out({ method: 'item/completed', params: { item: { id: 'i', type: 'commandExecution', status: m.result.decision === 'accept' ? 'completed' : 'declined' } } });
    if (m.id === 77 && m.result) done(`decision:${m.result.decision === 'accept'}`);
  });
}
