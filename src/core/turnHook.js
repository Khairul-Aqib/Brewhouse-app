// Run by Claude Code at points in a session. It reports to Brewhouse, and answers permission questions with Brewhouse's choice.
const [url, token, mode] = process.argv.slice(2);
let data = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { data += d; });
process.stdin.on('end', async () => {
  try {
    const input = JSON.parse(data);
    const post = (path, body) => fetch(new URL(path, url), { method: 'POST', headers: { 'x-rd-token': token }, body: JSON.stringify(body) });
    // Claude Code runs this for its status line, with usage figures for the session.
    if (mode === 'status') {
      process.stdout.write('Brewhouse');
      return void await post('status', input);
    }
    const event = input.hook_event_name;
    const tool = { id: input.tool_use_id, name: input.tool_name,
      detail: input.tool_input?.command ?? input.tool_input?.file_path ?? input.tool_input?.pattern ?? input.tool_input?.query ?? input.tool_input?.url ?? input.tool_input?.description ?? '',
      title: input.tool_input?.description ?? '', background: input.tool_input?.run_in_background === true };
    if (event === 'PreToolUse') {
      // A risky command waits here for your answer. If Brewhouse cannot be asked, Claude Code asks instead.
      const shell = /^(Bash|PowerShell)$/.test(input.tool_name);
      const edit = /^(Write|Edit|MultiEdit)$/.test(input.tool_name) ? input.tool_input : undefined;
      const said = await post('tool', { ...tool, edit })
        .then((res) => res.json().catch(() => ({})), () => (shell ? { decision: 'ask' } : {})); // an empty answer means carry on
      if (said.decision) {
        process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event,
          permissionDecision: said.decision, permissionDecisionReason: said.reason ?? 'Brewhouse held this command.' } }));
      }
    }
    else if (event === 'PostToolUse' || event === 'PostToolUseFailure') {
      // A queued message you chose to send now goes to Claude here, between two steps. Helper agents do not get it.
      const res = await post('tool', { id: tool.id, status: event === 'PostToolUse' ? 'finished' : 'failed', helper: Boolean(input.agent_id) });
      const { steer } = await res.json().catch(() => ({}));
      if (steer) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: steer } }));
    }
    else if (event === 'SubagentStart' || event === 'SubagentStop') await post('helper', { id: input.agent_id, type: input.agent_type, done: event === 'SubagentStop', transcript: input.agent_transcript_path });
    else if (event === 'SessionStart') await post('ready', {});
    // "auto" marks a turn Claude Code started itself, because a background job finished.
    else if (event === 'UserPromptSubmit') await post('received', { auto: String(input.prompt ?? '').includes('<task-notification>') });
    else if (event === 'Stop') {
      // If a message is still waiting, Claude carries on with it instead of finishing.
      // What is still running in the background, so Brewhouse knows to expect another reply.
      const background = (input.background_tasks ?? []).map((t) => String(t.description || t.command || t.type || 'a job').slice(0, 120));
      const res = await post('reply', { text: input.last_assistant_message ?? '', background });
      const { steer } = await res.json().catch(() => ({}));
      if (steer) process.stdout.write(JSON.stringify({ decision: 'block', reason: steer }));
    }
    else if (event === 'StopFailure') await post('reply', { error: `Claude could not finish: ${input.error ?? 'unknown error'}` });
    else if (event === 'PermissionRequest') {
      const res = await post('permission', { tool_name: input.tool_name, tool_input: input.tool_input });
      if (!res.ok) return; // Claude then asks in its own terminal
      const { allow } = await res.json();
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest',
        decision: allow ? { behavior: 'allow' } : { behavior: 'deny', message: 'The user denied this.' } } }));
    }
  } catch {} // never hold up Claude
});
