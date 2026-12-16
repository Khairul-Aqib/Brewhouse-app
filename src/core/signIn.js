// Windows only: runs the official sign-in command in its own visible window, so no typing is needed.
// Brewhouse does not read what that window shows or what is typed into it.
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { cleanEnv } from './env.js';

// Antigravity signs in when it first opens; close it with /exit.
export const SIGN_IN = { claude: 'claude auth login', codex: 'codex login', agy: 'agy' };

// Resolves when the sign-in window closes. The command is one of the fixed ones above;
// the account folder is passed through the environment, never inside the command line.
export function openSignInWindow(agent, accountEnv) {
  return new Promise((done, fail) => {
    const child = spawn('cmd.exe', ['/d', '/c', `start /wait "Brewhouse sign-in" cmd /d /c "${SIGN_IN[agent]} & echo. & pause"`], {
      cwd: homedir(), env: { ...cleanEnv(), ...accountEnv }, stdio: 'ignore', windowsVerbatimArguments: true,
    });
    child.on('error', fail);
    child.on('close', () => done());
  });
}
