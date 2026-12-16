// A clean environment for each CLI: no inherited API keys or provider settings, default profiles only.
export function cleanEnv(source = process.env) {
  const env = { ...source };
  for (const key of Object.keys(env)) {
    const k = key.toUpperCase();
    if (k === 'CLAUDE_CODE_GIT_BASH_PATH') continue;
    if (/^(ANTHROPIC_|CLAUDE_CODE_|OPENAI_|CODEX_|RD_)/.test(k) || k === 'CLAUDE_CONFIG_DIR' || k === 'ELECTRON_RUN_AS_NODE' || k === 'AGY_CLI_DISABLE_AUTO_UPDATE') delete env[key];
  }
  // Antigravity's background updater is a detached process, so it opens a console window even from a hidden launch.
  // It only reads the lowercase word "true".
  env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
  // Stops cmd.exe from running a claude.cmd or codex.bat placed inside the project folder.
  env.NoDefaultCurrentDirectoryInExePath = '1';
  return env;
}
