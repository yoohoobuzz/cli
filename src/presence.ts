// Whether someone is still at the computer with Claude Code in front of them. A finished alert is sent only when
// they aren't: Claude's app isn't the one in front, or nobody has touched the keyboard or mouse since it finished.
// Mac and Windows only. Anything that can't be checked counts as away, so an alert is never lost to a failed check.
import { execFile } from 'node:child_process';

function run(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 5000, windowsHide: true }, (error, stdout) => resolve(error ? null : stdout));
  });
}

export interface Presence {
  /** Milliseconds since the last keyboard, mouse or trackpad input, or null if unknown. */
  idleMs: number | null;
  /** Whether the app in front is the one Claude Code runs in, or null if unknown. */
  claudeInFront: boolean | null;
}

/**
 * The hook's parent processes, up to the app Claude Code runs in (Terminal, VS Code, Claude…). Taken when Claude
 * finishes, since the shell between the hook and Claude Code may be gone by the time the alert is due.
 * On Windows this would need a slow PowerShell call, so it keeps the parent alone and walks up later.
 */
export async function ancestors(pid: number): Promise<number[]> {
  if (process.platform !== 'darwin') return [pid];
  return (await psChain(pid)) ?? [pid];
}

async function psChain(pid: number): Promise<number[] | null> {
  const out = await run('ps', ['-axo', 'pid=,ppid=']);
  if (!out) return null;
  const parent = new Map<number, number>();
  for (const line of out.trim().split('\n')) {
    const [p, pp] = line.trim().split(/\s+/).map(Number);
    if (p) parent.set(p, pp);
  }
  const chain: number[] = [];
  for (let p: number | undefined = pid; p && p > 1 && chain.length < 64; p = parent.get(p)) chain.push(p);
  return chain;
}

async function mac(chain: number[]): Promise<Presence> {
  const [hid, front] = await Promise.all([run('ioreg', ['-c', 'IOHIDSystem', '-d', '4']), run('lsappinfo', ['front'])]);
  const idle = hid?.match(/"HIDIdleTime" = (\d+)/);
  let claudeInFront: boolean | null = null;
  const asn = front?.trim();
  if (asn && chain.length > 0) {
    const info = await run('lsappinfo', ['info', '-only', 'pid', asn]);
    const pid = info?.match(/pid\s*=\s*(\d+)/);
    if (pid) claudeInFront = chain.includes(Number(pid[1]));
  }
  return { idleMs: idle ? Number(idle[1]) / 1e6 : null, claudeInFront };
}

// One PowerShell call: idle time from GetLastInputInfo, and whether the front window's process is an ancestor.
const windowsScript = (pid: number) => `
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class YH {
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII i);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  public static long Idle() { var i = new LII(); i.cbSize = (uint)Marshal.SizeOf(i); GetLastInputInfo(ref i); return (long)(uint)(Environment.TickCount - (int)i.dwTime); }
  public static uint Front() { uint p; GetWindowThreadProcessId(GetForegroundWindow(), out p); return p; }
}
'@
$front = [YH]::Front()
$parents = @{}; Get-CimInstance Win32_Process | ForEach-Object { $parents[[uint32]$_.ProcessId] = [uint32]$_.ParentProcessId }
$p = [uint32]${pid}; $in = $false; $n = 0
while ($p -gt 0 -and $n -lt 64) { if ($p -eq $front) { $in = $true; break }; $p = $parents[$p]; $n++ }
"$([YH]::Idle()) $in"`;

async function windows(claudePid: number): Promise<Presence> {
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsScript(claudePid)]);
  const m = out?.trim().match(/^(\d+) (True|False)$/);
  return m ? { idleMs: Number(m[1]), claudeInFront: m[2] === 'True' } : { idleMs: null, claudeInFront: null };
}

/** The command lines of a process and its parents, nearest first. Mac and Linux only; empty elsewhere or on failure. */
export async function ancestorCommands(pid: number, depth = 6): Promise<string[]> {
  if (process.platform === 'win32') return [];
  const out = await run('ps', ['-A', '-o', 'pid=,ppid=,args=']);
  if (!out) return [];
  const rows = new Map<number, { ppid: number; args: string }>();
  for (const line of out.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (m) rows.set(Number(m[1]), { ppid: Number(m[2]), args: m[3] });
  }
  const commands: string[] = [];
  for (let p: number | undefined = pid; p && p > 1 && commands.length < depth; p = rows.get(p)?.ppid) {
    const row = rows.get(p);
    if (!row) break;
    commands.push(row.args);
  }
  return commands;
}

export async function checkPresence(chain: number[]): Promise<Presence> {
  try {
    if (process.platform === 'darwin') return await mac(chain);
    if (process.platform === 'win32' && chain[0]) return await windows(chain[0]);
  } catch {
    // Fall through: unknown.
  }
  return { idleMs: null, claudeInFront: null };
}

/** At the computer: Claude's app is in front and someone used the keyboard or mouse since `sinceMs` ago. */
export function isPresent(p: Presence, sinceMs: number): boolean {
  return p.claudeInFront === true && p.idleMs !== null && p.idleMs < sinceMs;
}
