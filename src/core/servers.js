// Finds local servers (programs listening on a port) that were started from your terminals, such as npm run dev.
import { execFile } from 'node:child_process';

// roots: [{ key, pid }] the terminals' shells. processes: [{ pid, parent }]. listeners: [{ port, pid }].
// A server counts when it is a shell or anything the shell started, however deep.
export function serversUnder(roots, processes, listeners) {
  const children = new Map();
  for (const p of processes) children.set(p.parent, [...(children.get(p.parent) ?? []), p.pid]);
  const owner = new Map(); // pid -> terminal key
  for (const { key, pid } of roots) {
    const todo = [pid];
    while (todo.length) {
      const next = todo.pop();
      if (owner.has(next)) continue;
      owner.set(next, key);
      todo.push(...(children.get(next) ?? []));
    }
  }
  const found = new Map();
  for (const l of listeners) {
    const key = owner.get(l.pid);
    if (key !== undefined) found.set(`${key}:${l.port}`, { key, port: l.port });
  }
  return [...found.values()].sort((a, b) => a.port - b.port);
}

const SCRIPT = '$ErrorActionPreference = "Stop"; @{ p = @(Get-CimInstance Win32_Process | ForEach-Object { @{ pid = [int]$_.ProcessId; parent = [int]$_.ParentProcessId } }); ' +
  'l = @(Get-NetTCPConnection -State Listen | ForEach-Object { @{ port = [int]$_.LocalPort; pid = [int]$_.OwningProcess } }) } | ConvertTo-Json -Compress -Depth 4';

export function findServers(roots) {
  const live = roots.filter((r) => Number.isInteger(r.pid));
  if (process.platform !== 'win32' || !live.length) return Promise.resolve([]);
  return new Promise((ok) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, timeout: 8000, maxBuffer: 20 * 1024 * 1024 }, (error, out) => {
      if (error) return ok([]); // if it cannot be found out, closing is not held up
      try {
        const data = JSON.parse(out);
        ok(serversUnder(live, [].concat(data.p ?? []), [].concat(data.l ?? [])));
      } catch { ok([]); }
    });
  });
}
