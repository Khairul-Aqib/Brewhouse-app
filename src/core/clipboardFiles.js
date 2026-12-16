// Files on the Windows clipboard, the same way File Explorer keeps them, so Cut, Copy and Paste work between the
// two. Electron cannot do this itself, so PowerShell's Windows Forms clipboard is used.
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const COPY = 5; // the "Preferred DropEffect" numbers File Explorer writes
const MOVE = 2;

// Paths travel as base64, so no character in a name is changed by the console or read as part of the script.
const WRITE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$given = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$list = New-Object System.Collections.Specialized.StringCollection
foreach ($path in $given.paths) { [void]$list.Add($path) }
$data = New-Object System.Windows.Forms.DataObject
$data.SetFileDropList($list)
$data.SetData('Preferred DropEffect', (New-Object System.IO.MemoryStream(, [byte[]]($given.effect, 0, 0, 0))))
[System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 5, 100)
`;

const READ = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$paths = @([System.Windows.Forms.Clipboard]::GetFileDropList() | ForEach-Object { $_ })
$effect = 0
$stream = [System.Windows.Forms.Clipboard]::GetData('Preferred DropEffect')
if ($stream) { $effect = $stream.ReadByte() }
$json = ConvertTo-Json -Compress @{ paths = $paths; effect = $effect }
[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
`;

const CLEAR = `
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Clipboard]::Clear()
`;

function run(script, input = '') {
  return new Promise((done, fail) => {
    // The clipboard needs a single-threaded apartment (-STA).
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 15000 });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.resume();
    child.on('error', () => fail(new Error('Could not reach the Windows clipboard.')));
    child.on('close', (code) => (code === 0 ? done(out.trim()) : fail(new Error('Could not reach the Windows clipboard.'))));
    child.stdin.end(input);
  });
}

export const writeClipboardFiles = (paths, cut) => run(WRITE, Buffer.from(JSON.stringify({ paths, effect: cut ? MOVE : COPY })).toString('base64'));

export async function readClipboardFiles() {
  const { paths, effect } = JSON.parse(Buffer.from(await run(READ), 'base64').toString('utf8'));
  return { paths, cut: (effect & MOVE) !== 0 && (effect & 1) === 0 };
}

export const clearClipboard = () => run(CLEAR);
