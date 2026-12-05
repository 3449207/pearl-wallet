import { spawn, ChildProcess } from 'child_process';
import { join } from 'path';
import { app } from 'electron';
import log from 'electron-log';
import fs from 'fs';
import path from 'path';
import { WalletService } from './wallet-service/wallet-service';
import { getCurrentNetworkConfig } from '../config/network-config';
import { removeSetupFile, setupFileGeneration, untrackSetupFile, writeSetupFile } from './setup-file';
import {
  describePortState,
  isPortInUse,
  reapOrphanWalletProcesses,
  waitForPortFree,
} from './port-manager';

const binaryNameMap: Record<string, Record<string, string>> = {
  win32: {
    x64: 'oyster-windows-x64.exe',
    ia32: 'oyster-windows-ia32.exe',
  },
  linux: {
    x64: 'oyster-linux-x64',
    arm64: 'oyster-linux-arm64',
  },
  darwin: {
    x64: 'oyster-darwin-x64',
    arm64: 'oyster-darwin-arm64',
  },
};

/** Tail of the daemon's stderr, attached to startup failures for triage. */
const STDERR_TAIL_BYTES = 16 * 1024;

interface WalletProcessConfig {
  dataDir: string;
  rpcUser: string;
  rpcPassword: string;
  peerAddress?: string;
  peerPort?: number;
}

function maskArgs(args: string[]): string[] {
  return args.map(arg => (arg.startsWith('--password=') ? '--password=***' : arg));
}

function appendTail(current: string, chunk: string): string {
  const next = current + chunk;
  return next.length > STDERR_TAIL_BYTES ? next.slice(-STDERR_TAIL_BYTES) : next;
}

class WalletProcess {
  private process: ChildProcess | null = null;
  private setupChild: ChildProcess | null = null;
  private setupFile: string | null = null;
  private isProcessRunning = false;
  /** PIDs spawned by this instance, used to prove daemon ownership when reaping. */
  private spawnedPids = new Set<number>();
  private lastStderr = '';

  constructor(
    private readonly config: WalletProcessConfig,
    private readonly walletService: WalletService
  ) { }

  isRunning() {
    return this.isProcessRunning;
  }

  getStatus() {
    return {
      isRunning: this.isProcessRunning,
      pid: this.process?.pid,
    };
  }

  private rpcPort(): number {
    return getCurrentNetworkConfig().rpcPort;
  }

  private binDir(): string {
    return app.isPackaged ? join(process.resourcesPath, 'bin') : join(__dirname, '../../bin');
  }

  getBinaryPath(): string {
    const { platform, arch } = process;
    const binaryName = binaryNameMap[platform]?.[arch];
    if (!binaryName) {
      throw new Error(`Unsupported platform: ${platform} architecture: ${arch}`);
    }

    const basePath = this.binDir();
    const binaryPath = join(basePath, binaryName);

    try {
      if (!fs.existsSync(binaryPath)) {
        // Fall back to any bundled oyster binary so a differently named asset
        // (e.g. oyster.exe from a release zip) still works.
        const fallback = this.findFallbackBinary();
        if (fallback) {
          log.warn(`[wallet-process] expected ${binaryPath}, using ${fallback} instead`);
          return fallback;
        }
        throw new Error(`Binary not found at path: ${binaryPath}`);
      }

      fs.accessSync(binaryPath, fs.constants.F_OK | fs.constants.X_OK);
    } catch (error) {
      throw new Error(
        `Binary not accessible: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    }

    return binaryPath;
  }

  private findFallbackBinary(): string | null {
    try {
      const entries = fs.readdirSync(this.binDir());
      const candidate = entries
        .filter(name => name.toLowerCase().startsWith('oyster'))
        .map(name => join(this.binDir(), name))
        .find(candidate => fs.statSync(candidate).isFile());
      return candidate ?? null;
    } catch {
      return null;
    }
  }

  getWalletArgs(): string[] {
    const networkConfig = getCurrentNetworkConfig();
    const args = [
      '--usespv',
      `--appdata=${this.config.dataDir}`,
      `--username=${this.config.rpcUser}`,
      `--password=${this.config.rpcPassword}`,
      `--rpclisten=127.0.0.1:${networkConfig.rpcPort}`,
      '--noservertls',
    ];

    // Only pass --addpeer when the user has configured a custom peer.
    // Otherwise the daemon falls back to its built-in DNS seeding.
    if (this.config.peerAddress && this.config.peerPort) {
      args.push(`--addpeer=${this.config.peerAddress}:${this.config.peerPort}`);
    }

    // Add network flag if not mainnet
    if (networkConfig.walletFlag) {
      args.splice(1, 0, networkConfig.walletFlag);
    }

    return args;
  }

  createWalletAndGetSeed(passphrase: string) {
    return this.startWalletProcess(passphrase);
  }

  importWalletFromSeed(seed: string, passphrase: string) {
    return this.startWalletProcess(passphrase, seed);
  }

  private async startWalletProcess(
    passphrase: string,
    seed?: string
  ): Promise<{ success: true; message: string; seed?: string } | { success: false; error: string }> {
    // Never fall back to a well-known passphrase: an empty passphrase would make
    // the wallet file effectively unencrypted.
    if (!passphrase || !passphrase.trim()) {
      return { success: false, error: 'A wallet passphrase is required to create or import a wallet' };
    }
    const binaryPath = this.getBinaryPath();

    try {
      const networkConfig = getCurrentNetworkConfig();
      const networkDir = path.join(this.config.dataDir, networkConfig.dataSubdir);
      if (fs.existsSync(networkDir)) {
        fs.rmSync(networkDir, { recursive: true, force: true });
      }

      const walletDbPath = path.join(this.config.dataDir, 'wallet.db');
      if (fs.existsSync(walletDbPath)) {
        fs.unlinkSync(walletDbPath);
      }

      const isImport = !!seed;
      const walletConfig = {
        seed,
        privatepassphrase: passphrase,
        bday: isImport ? '1724644369' : undefined,
      };

      const walletConfigFile = writeSetupFile(this.config.dataDir, JSON.stringify(walletConfig, null, 2));
      const setupGeneration = setupFileGeneration(walletConfigFile);

      return new Promise<
        { success: true; message: string; seed?: string } | { success: false; error: string }
      >(resolve => {
        try {
          const args = this.getWalletArgs();

          args.push(`--createfromfile=${walletConfigFile}`);

          const childProcess = spawn(binaryPath, args, {
            stdio: isImport ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
          });
          this.setupChild = childProcess;
          this.setupFile = walletConfigFile;

          let output = '';
          let errorOutput = '';
          let hasResolved = false;
          let extractedSeed = '';

          childProcess.stdout?.on('data', data => {
            const text = data.toString();
            output += text;

            if (!isImport) {
              // Match a 12-word BIP39 mnemonic on a single line.
              let seedMatch = text.match(/^([a-z]+(?: [a-z]+){11})$/m);

              if (seedMatch) {
                extractedSeed = seedMatch[1] ? seedMatch[1].trim() : seedMatch[0].trim();
              }
            }
          });

          childProcess.stderr?.on('data', data => {
            const text = data.toString();
            errorOutput += text;
          });

          const cleanup = () => {
            // Ignore a close that arrives after a retry has rewritten this path.
            removeSetupFile(walletConfigFile, setupGeneration);
          };

          childProcess.on('close', code => {
            if (this.setupChild === childProcess) {
              this.setupChild = null;
              this.setupFile = null;
            }
            cleanup();

            if (!hasResolved) {
              hasResolved = true;
              if (code === 0) {
                if (isImport) {
                  resolve({ success: true, message: 'Wallet imported successfully' });
                } else if (extractedSeed) {
                  resolve({
                    success: true,
                    seed: extractedSeed,
                    message: 'Wallet created successfully',
                  });
                } else {
                  resolve({
                    success: false,
                    error: 'Wallet creation succeeded but no seed found in output',
                  });
                }
              } else {
                resolve({
                  success: false,
                  error: `Wallet ${isImport ? 'import' : 'creation'} failed with code: ${code}. Output: ${errorOutput || output}`,
                });
              }
            }
          });

          childProcess.on('error', error => {
            // A failed kill emits 'error' while the child is still alive. Wiping
            // here would publish zeros to a process that has not read the file.
            // Spawn failures already have an exit code; their close handler also
            // removes the file.
            if (childProcess.exitCode !== null || childProcess.signalCode !== null) {
              cleanup();
            }

            if (!hasResolved) {
              hasResolved = true;
              resolve({ success: false, error: (error as Error).message });
            }
          });

          setTimeout(() => {
            if (!hasResolved) {
              hasResolved = true;
              try {
                childProcess.kill('SIGTERM');
              } catch { }

              setTimeout(() => {
                if (childProcess.exitCode === null && childProcess.signalCode === null) {
                  try {
                    childProcess.kill('SIGKILL');
                  } catch { }
                }
              }, 2000);

              // Wipe only from the close handler, after the child has exited.
              resolve({
                success: false,
                error: `Wallet ${isImport ? 'import' : 'creation'} timed out after 30 seconds`,
              });
            }
          }, 30000);
        } catch (error) {
          removeSetupFile(walletConfigFile);
          const errorMessage = error instanceof Error ? error.message : 'Unknown error';
          resolve({ success: false, error: errorMessage });
        }
      });
    } catch (error) {
      return {
        success: false,
        error: `Failed to setup wallet process: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }

  private killChild(child: ChildProcess | null, signal: NodeJS.Signals): void {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    try {
      child.kill(signal);
    } catch (error) {
      log.warn('[wallet-process] failed to signal child:', (error as Error).message);
    }
  }

  /**
   * Ensure the RPC port is free before spawning. Only stale oyster daemons are
   * killed; if something else holds the port we fail with an actionable
   * message instead of letting the daemon exit with "Can't listen on ...".
   */
  private async ensurePortAvailable(
    binaryPath: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const port = this.rpcPort();
    try {
      const killed = await reapOrphanWalletProcesses(port, {
        binaryDir: path.dirname(binaryPath),
        pids: [...this.spawnedPids],
      });
      if (killed.length > 0) {
        log.info(`[wallet-process] reaped ${killed.length} stale daemon(s) on port ${port}`);
      }
      if (await waitForPortFree(port, 5_000)) {
        return { ok: true };
      }
      return { ok: false, error: `Cannot start the wallet daemon: ${await describePortState(port)}` };
    } catch (error) {
      log.warn('[wallet-process] port preflight failed:', (error as Error).message);
      return (await isPortInUse(port))
        ? { ok: false, error: `Cannot start the wallet daemon: ${await describePortState(port)}` }
        : { ok: true };
    }
  }

  async start() {
    if (this.isProcessRunning) {
      return { success: false as const, message: 'Wallet is already running' };
    }

    const binaryPath = this.getBinaryPath();
    if (!fs.existsSync(binaryPath)) {
      throw new Error(`Wallet binary not found at: ${binaryPath}`);
    }

    const preflight = await this.ensurePortAvailable(binaryPath);
    if (!preflight.ok) {
      throw new Error(preflight.error);
    }

    this.lastStderr = '';

    return new Promise<{ success: true; message: string }>((resolve, reject) => {
      try {
        const args = [...this.getWalletArgs()];
        log.info(`[wallet-process] starting ${path.basename(binaryPath)} ${maskArgs(args).join(' ')}`);

        const child = spawn(binaryPath, args, {
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        this.process = child;
        if (child.pid) {
          this.spawnedPids.add(child.pid);
        }

        let isResolved = false;
        let pollInterval: NodeJS.Timeout | null = null;
        let timeoutTimer: NodeJS.Timeout | null = null;

        const fail = (message: string) => {
          if (isResolved) {
            return;
          }
          isResolved = true;
          if (pollInterval) clearInterval(pollInterval);
          if (timeoutTimer) clearTimeout(timeoutTimer);
          // Always kill a daemon that never became ready: a rejected start used
          // to leave it holding the RPC port (BOOT-02).
          this.killChild(child, 'SIGKILL');
          this.isProcessRunning = false;
          if (this.process === child) {
            this.process = null;
          }
          reject(new Error(message));
        };

        const sanitized = (text: string) =>
          text
            .split(/\r?\n/)
            .filter(line => line.trim().length > 0)
            .slice(-8)
            .join(' | ');

        child.stdout?.on('data', data => {
          const output = data.toString();
          log.debug(`[oyster stdout] ${output.trim()}`);
        });

        child.stderr?.on('data', data => {
          const text = data.toString();
          this.lastStderr = appendTail(this.lastStderr, text);
          log.debug(`[oyster stderr] ${text.trim()}`);
        });

        const startPolling = () => {
          const maxWaitMs = 60_000;
          const intervalMs = 1_000;
          const startTime = Date.now();

          pollInterval = setInterval(async () => {
            if (isResolved) return;

            const elapsed = Date.now() - startTime;

            try {
              await this.walletService.getBalance('*', 0);
              if (!isResolved) {
                isResolved = true;
                this.isProcessRunning = true;
                if (pollInterval) clearInterval(pollInterval);
                if (timeoutTimer) clearTimeout(timeoutTimer);
                resolve({ success: true, message: 'Wallet started successfully' });
              }
            } catch (e) {
              // Wallet not ready yet, keep trying until the deadline.
              if (elapsed >= maxWaitMs) {
                fail(
                  `Wallet daemon did not become ready within ${maxWaitMs / 1000}s.` +
                    (this.lastStderr ? ` Daemon said: ${sanitized(this.lastStderr)}` : '')
                );
              }
            }
          }, intervalMs);

          timeoutTimer = setTimeout(() => {
            fail(
              'Timed out starting the wallet daemon.' +
                (this.lastStderr ? ` Daemon said: ${sanitized(this.lastStderr)}` : '')
            );
          }, maxWaitMs + 5_000);
        };

        startPolling();

        child.on('error', error => {
          fail(`Failed to start wallet daemon: ${error.message}`);
        });

        child.on('exit', (code, signal) => {
          this.isProcessRunning = false;
          if (child.pid) {
            this.spawnedPids.delete(child.pid);
          }
          if (this.process === child) {
            this.process = null;
          }
          if (!isResolved) {
            fail(
              `Wallet daemon exited before it was ready` +
                ` (code ${code ?? 'null'}, signal ${signal ?? 'none'}).` +
                (this.lastStderr ? ` Daemon said: ${sanitized(this.lastStderr)}` : '')
            );
          }
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async stopSetupChild(): Promise<void> {
    const child = this.setupChild;
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      this.setupChild = null;
      this.setupFile = null;
      return;
    }

    const file = this.setupFile;
    await new Promise<void>(resolve => {
      let settled = false;
      let killTimer: NodeJS.Timeout | undefined;
      let giveUpTimer: NodeJS.Timeout | undefined;
      const finish = (giveUp: boolean) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(killTimer);
        clearTimeout(giveUpTimer);
        if (giveUp && file && child.exitCode === null && child.signalCode === null) {
          // Quit is proceeding and the child is still alive. Drop the path so
          // will-quit does not zero a file oyster may still read.
          untrackSetupFile(file);
        }
        if (this.setupChild === child) {
          this.setupChild = null;
          this.setupFile = null;
        }
        resolve();
      };

      child.once('close', () => finish(false));
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGKILL');
          } catch { }
        }
      }, 2000);
      giveUpTimer = setTimeout(() => finish(true), 5000);
      try {
        child.kill('SIGTERM');
      } catch { }
    });
  }

  async stop(options: { force?: boolean } = {}) {
    if (!this.isProcessRunning || !this.process) {
      return { success: false as const, message: 'Wallet is not running' };
    }

    return new Promise<{ success: true; message: string }>(resolve => {
      if (!this.process) {
        resolve({ success: true, message: 'Wallet is not running' });
        return;
      }

      const proc = this.process;

      proc.once('exit', () => {
        this.isProcessRunning = false;
        this.process = null;
        resolve({
          success: true,
          message: options.force ? 'Wallet force stopped' : 'Wallet stopped successfully',
        });
      });

      // When `force` is set, skip the polite SIGTERM. The Go wallet's Stop()
      // waits for `<-endRecovery()`, which only returns after the current
      // 2000-block recovery batch completes; during block scanning that can
      // take a minute or more. bbolt commits are atomic at txn boundaries, so
      // a mid-batch SIGKILL is safe to replay on the next launch.
      if (options.force) {
        proc.kill('SIGKILL');
        return;
      }

      proc.kill('SIGTERM');

      // `ChildProcess.killed` flips to true as soon as *any* signal is
      // dispatched, regardless of whether the process actually died. Use our
      // own `isProcessRunning` flag (cleared in the 'exit' handler above) to
      // detect a process that ignored SIGTERM.
      setTimeout(() => {
        if (this.isProcessRunning && this.process === proc) {
          proc.kill('SIGKILL');
        }
      }, 5000);
    });
  }

  /**
   * Kept for backwards compatibility; delegates to the cross-platform reaper.
   * The old lsof/kill implementation was a silent no-op on Windows.
   */
  async killExistingWalletProcesses() {
    await reapOrphanWalletProcesses(this.rpcPort(), {
      binaryDir: path.dirname(this.getBinaryPath()),
      pids: [...this.spawnedPids],
    });
    await waitForPortFree(this.rpcPort(), 5_000);
  }

  /** PIDs of daemons spawned by this instance (empty when none are running). */
  getSpawnedPids(): number[] {
    return [...this.spawnedPids];
  }

  /** Directory that holds this installation's bundled oyster binary. */
  getBinaryDir(): string {
    try {
      return path.dirname(this.getBinaryPath());
    } catch {
      return '';
    }
  }
}

export { WalletProcess };
export type { WalletProcessConfig };
