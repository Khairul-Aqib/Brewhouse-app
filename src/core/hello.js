// Asks Windows Hello (PIN, fingerprint, face or password) to confirm that the owner is at this PC. Windows shows
// the prompt and checks the answer; Brewhouse only hears whether it passed.
import { execFile } from 'node:child_process';

// The prompt has to belong to Brewhouse's window, or it can open behind it. Only this Windows interface takes one.
export function helloScript(window, message) {
  const text = String(message).replace(/'/g, "''");
  return `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("39E050C3-4E74-441A-8DC0-B81104DF949C"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
public interface IUserConsentVerifierInterop {
  [return: MarshalAs(UnmanagedType.IInspectable)]
  object RequestVerificationForWindowAsync(IntPtr window, [MarshalAs(UnmanagedType.HString)] string message, [In] ref Guid riid);
}
public static class Hello {
  public static object Ask(object factory, long window, string message, Guid riid) {
    return ((IUserConsentVerifierInterop)factory).RequestVerificationForWindowAsync(new IntPtr(window), message, ref riid);
  }
}
'@
$verifier = [Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$result = [Windows.Security.Credentials.UI.UserConsentVerificationResult,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$factory = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeMarshal]::GetActivationFactory($verifier)
$operation = [Windows.Foundation.IAsyncOperation\`1,Windows.Foundation,ContentType=WindowsRuntime].MakeGenericType($result)
$asked = [Hello]::Ask($factory, ${BigInt(window)}, '${text}', $operation.GUID)
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
$task = $asTask.MakeGenericMethod($result).Invoke($null, @($asked))
$task.Result.ToString()`;
}

function powershell(script) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 120000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

// True when confirmed, false when the prompt was closed. Anything else is an error, so nothing goes ahead unchecked.
export async function confirmOwner(window, message, run = powershell) {
  let answer;
  try { answer = String(await run(helloScript(window, message))).trim(); }
  catch { throw new Error('Windows could not ask for your PIN or password, so no code was made.'); }
  if (answer === 'Verified') return true;
  if (answer === 'Canceled') return false;
  if (['DeviceNotPresent', 'NotConfiguredForUser', 'DisabledByPolicy'].includes(answer)) {
    throw new Error('Set up a Windows Hello PIN first, under Settings → Accounts → Sign-in options. No code was made.');
  }
  throw new Error('Windows did not confirm it was you, so no code was made.');
}
