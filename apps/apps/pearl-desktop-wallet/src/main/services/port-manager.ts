/**
 * Cross-platform helpers for the wallet daemon's RPC port.
 *
 * The previous implementation shelled out to `lsof`/`kill`, which do not exist
 * on Windows, so a wedged `oyster` daemon holding the RPC port was never
 * reaped and the next launch failed to bind. Everything here works on both
 * Windows (netstat/tasklist/taskkill) and POSIX (lsof/ps/kill).
 */
import { execFile } from 'child_process';
import { promisify } from 'util';
import * as net from 'net';
import log from 'electron-log';

const execFileAsync = promisify(execFile);

const IS_WINDOWS = process.platform === 'win32';

export interface PortProbe {
  port: number;
  inUse: boolean;
  pids: number[];
  /** Image names of the processes that hold the port (best effort). */
  owners: string[];
}

function isOysterOwner(imageName: string): boolean {
  return imageName.toLowerCase().includes('oyster');
}

async function windowsPidsForPort(port: number): Promise<number[]> {
  try {
    const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'TCP'], {
      windowsHide: true,
      timeout: 10_000,
    });
    const pids = new Set<number>();
    for (const line of stdout.split(/\r?\n/)) {
      // "  TCP    127.0.0.1:8335    0.0.0.0:0    LISTENING    1234"
      const match = line.match(
        /^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i,
      );
      if (match && Number(match[1]) === port) {
        pids.add(Number(match[2]));
      }
    }
    return [...pids].filter(pid => pid > 0);
  } catch (error) {
    log.warn('[port] netstat failed:', (error as Error).message);
    return [];
  }
}

async function posixPidsForPort(port: number): Promise<number[]> {
  try {
    const { stdout } = await execFileAsync(
      'lsof',
      ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'],
      { timeout: 10_000 },
    );
    return stdout
      .split(/\s+/)
      .map(value => Number(value))
      .filter(pid => Number.isInteger(pid) && pid > 0);
  } catch {
    // lsof returns exit code 1 when nothing matches; that is not an error.
    return [];
  }
}

async function windowsImageName(pid: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 10_000 },
    );
    // "oyster-windows-x64.exe","1234","Console","1","50,000 K"
    const match = stdout.match(/^"([^"]+)","(\d+)"/m);
    return match && Number(match[2]) === pid ? match[1] : null;
  } catch {
    return null;
  }
}

async function posixImageName(pid: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'comm='], {
      timeout: 10_000,
    });
    const name = stdout.trim();
    return name || null;
  } catch {
    return null;
  }
}

/** Full command line of a process, used to prove which installation it belongs to. */
async function windowsCommandLine(pid: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NoLogo',
        '-NonInteractive',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
      ],
      { windowsHide: true, timeout: 15_000 },
    );
    const value = stdout.trim();
    return value || null;
  } catch {
    return null;
  }
}

async function posixCommandLine(pid: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('ps', ['-p', String(pid), '-o', 'args='], {
      timeout: 10_000,
    });
    const value = stdout.trim();
    return value || null;
  } catch {
    return null;
  }
}

async function commandLineOf(pid: number): Promise<string | null> {
  return IS_WINDOWS ? windowsCommandLine(pid) : posixCommandLine(pid);
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/').toLowerCase();
}

export interface OysterProcess {
  pid: number;
  commandLine: string;
}

async function windowsOysterProcesses(): Promise<OysterProcess[]> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NoLogo',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name LIKE 'oyster%'" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress`,
      ],
      { windowsHide: true, timeout: 15_000 },
    );
    const text = stdout.trim();
    if (!text) {
      return [];
    }
    const parsed = JSON.parse(text) as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
      .filter(
        (row): row is { ProcessId: number; CommandLine: string } =>
          !!row &&
          typeof (row as { ProcessId?: unknown }).ProcessId === 'number' &&
          typeof (row as { CommandLine?: unknown }).CommandLine === 'string',
      )
      .map(row => ({ pid: row.ProcessId, commandLine: row.CommandLine }));
  } catch (error) {
    log.warn('[port] process scan failed:', (error as Error).message);
    return [];
  }
}

async function posixOysterProcesses(): Promise<OysterProcess[]> {
  try {
    const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,args='], { timeout: 10_000 });
    return stdout
      .split(/\r?\n/)
      .map(line => {
        const match = line.match(/^\s*(\d+)\s+(.*)$/);
        return match ? { pid: Number(match[1]), commandLine: match[2] } : null;
      })
      .filter((item): item is OysterProcess => !!item && /oyster/i.test(item.commandLine));
  } catch {
    return [];
  }
}

/**
 * Find an oyster process whose `--appdata` points at the given wallet directory.
 * Used to warn before opening a wallet that another Pearl installation (for
 * example the official desktop app, which shares ~/.pearl-wallet/wallet-data)
 * is already serving.
 */
export async function findProcessUsingWallet(dataDir: string): Promise<OysterProcess | null> {
  const target = normalizePath(dataDir);
  const processes = IS_WINDOWS ? await windowsOysterProcesses() : await posixOysterProcesses();
  for (const candidate of processes) {
    const haystack = normalizePath(candidate.commandLine);
    let index = haystack.indexOf(target);
    while (index >= 0) {
      const next = haystack[index + target.length];
      if (next === undefined || !/[a-z0-9_-]/.test(next)) {
        return candidate;
      }
      index = haystack.indexOf(target, index + 1);
    }
  }
  return null;
}

export async function probePort(port: number): Promise<PortProbe> {
  const pids = IS_WINDOWS ? await windowsPidsForPort(port) : await posixPidsForPort(port);
  const owners: string[] = [];
  for (const pid of pids) {
    const image = IS_WINDOWS ? await windowsImageName(pid) : await posixImageName(pid);
    if (image) {
      owners.push(image);
    }
  }
  return { port, inUse: pids.length > 0, pids, owners };
}

export async function isPortInUse(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ port, host });
    const finish = (inUse: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(1_000);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function killPid(pid: number): Promise<boolean> {
  try {
    if (IS_WINDOWS) {
      await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 10_000,
      });
    } else {
      await execFileAsync('kill', ['-9', String(pid)], { timeout: 10_000 });
    }
    return true;
  } catch (error) {
    log.warn(`[port] failed to kill pid ${pid}:`, (error as Error).message);
    return false;
  }
}

export interface ReapOptions {
  /**
   * Directory that contains THIS installation's bundled oyster binary. A daemon
   * whose command line points at that directory is ours even if its wallet data
   * dir is shared with another Pearl installation.
   */
  binaryDir?: string;
  /** PIDs spawned by this app instance; the strongest ownership proof. */
  pids?: number[];
}

/**
 * Kill only oyster daemons that this installation owns: either a PID we spawned
 * ourselves, or a process whose command line points at our bundled binary.
 *
 * Wallet data directories are deliberately NOT used as the proof of ownership:
 * a user's official Pearl Wallet and this build share `~/.pearl-wallet`, so a
 * path match would kill the other installation's daemon. Without ownership
 * information nothing is killed.
 */
export async function reapOrphanWalletProcesses(
  port: number,
  options: ReapOptions = {},
): Promise<number[]> {
  const allowed = new Set(options.pids ?? []);
  const binaryDir = options.binaryDir ? normalizePath(options.binaryDir) : '';
  if (allowed.size === 0 && !binaryDir) {
    log.info(`[port] no ownership information for port ${port}; skipping cleanup`);
    return [];
  }

  const probe = await probePort(port);
  if (!probe.inUse) {
    return [];
  }

  const killed: number[] = [];
  for (let i = 0; i < probe.pids.length; i++) {
    const pid = probe.pids[i];
    const owner = probe.owners[i] ?? '';
    if (!isOysterOwner(owner)) {
      log.warn(
        `[port] port ${port} is held by pid ${pid} (${owner || 'unknown image'}); leaving it alone`,
      );
      continue;
    }

    let owned = allowed.has(pid);
    if (!owned && binaryDir) {
      const cmdline = await commandLineOf(pid);
      owned = !!cmdline && normalizePath(cmdline).includes(binaryDir);
    }
    if (!owned) {
      log.warn(
        `[port] oyster pid ${pid} on port ${port} belongs to another installation; leaving it alone`,
      );
      continue;
    }

    log.info(`[port] killing stale oyster process pid ${pid} (${owner}) on port ${port}`);
    if (await killPid(pid)) {
      killed.push(pid);
    }
  }
  return killed;
}

export async function waitForPortFree(port: number, timeoutMs = 5_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isPortInUse(port))) {
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  return !(await isPortInUse(port));
}

/** Human-readable reason for a bind failure, used in user-facing errors. */
export async function describePortState(port: number): Promise<string> {
  const probe = await probePort(port);
  if (!probe.inUse) {
    return `port ${port} is free`;
  }
  const owners = probe.owners.length ? probe.owners.join(', ') : 'unknown process';
  return `port ${port} is already in use by ${owners} (pid ${probe.pids.join(', ')})`;
}
