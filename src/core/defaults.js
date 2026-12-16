// What a new chat starts with, chosen on the Defaults page. An empty model or effort means "the same as the last
// chat", which is how Brewhouse behaves until you choose; "default" means leave it to the AI's own app.
const AGENTS = ['claude', 'codex', 'agy'];
const perAgent = (value) => Object.fromEntries(AGENTS.map((a) => [a, typeof value?.[a] === 'string' ? value[a].slice(0, 100) : '']));

export function cleanDefaults(value) {
  return {
    agent: AGENTS.includes(value?.agent) ? value.agent : 'claude',
    models: perAgent(value?.models),
    efforts: perAgent(value?.efforts),
    helpers: value?.helpers === true,
    auto: value?.auto === true,
  };
}

// Puts them on a chat that has just been made.
export function applyDefaults(chat, defaults) {
  for (const agent of AGENTS) {
    for (const [field, chosen] of [['model', defaults.models[agent]], ['effort', defaults.efforts[agent]]]) {
      if (chosen === 'default') delete chat.agents[agent][field];
      else if (chosen) chat.agents[agent][field] = chosen;
    }
  }
  chat.helpers = defaults.helpers;
  chat.auto = defaults.auto;
}

// A project's own settings, on top of the Defaults. An empty value leaves things as they would be without it:
// the account last used, and the Defaults' model, effort and mode.
export function cleanProject(value) {
  return {
    accounts: perAgent(value?.accounts),
    models: perAgent(value?.models),
    efforts: perAgent(value?.efforts),
    auto: typeof value?.auto === 'boolean' ? value.auto : null,
  };
}
export const emptyProject = (settings) => settings.auto === null && ['accounts', 'models', 'efforts'].every((field) => AGENTS.every((a) => !settings[field][a]));

// Puts them on a chat with nothing in it, after the Defaults. "exists" says whether an account is still there.
export function applyProject(chat, settings, exists) {
  if (!settings) return;
  for (const agent of AGENTS) {
    const account = settings.accounts[agent];
    // Another account starts another AI session, as when you switch by hand.
    if (account && exists(agent, account) && account !== (chat.agents[agent].profile ?? 'default')) {
      const { notice, model, effort } = chat.agents[agent];
      chat.agents[agent] = { sessionId: null, checkpoint: 0, notice, profile: account, ...(model && { model }), ...(effort && { effort }) };
    }
    for (const [field, chosen] of [['model', settings.models[agent]], ['effort', settings.efforts[agent]]]) {
      if (chosen === 'default') delete chat.agents[agent][field];
      else if (chosen) chat.agents[agent][field] = chosen;
    }
  }
  if (settings.auto !== null) chat.auto = settings.auto;
}
