import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import { Socket } from 'net';
import { promisify } from 'util';
import dns from 'dns';
import { app } from 'electron';
import { AppInfo, ManagerApi } from '../../types/app-bridge.ts';
import { WalletService } from './wallet-service/wallet-service.ts';
import { WalletProcess } from './wallet-process.ts';
import { findProcessUsingWallet } from './port-manager.ts';
import { ensureDataDir, removeStaleSetupFiles } from './setup-file.ts';
import { displayToFs, fsToDisplay } from '../../utils/filename-utils.ts';
import { getCurrentNetworkConfig, getCurrentNetwork, setCurrentNetwork, getAllNetworks, type Network } from '../config/network-config';
import { getCustomPeer, getPeerSettings as getConfigPeerSettings, setCustomPeer, resetToDefaultPeer } from '../config/peer-settings';
import { randomBytes } from 'crypto';
import { stores } from './metadata-store.ts';
import { assertWalletPassword } from '../config/wallet-policy';


let sessionRpcCreds: { rpcUser: string; rpcPassword: string } | null = null;
function getSessionRpcCreds() {
  if (!sessionRpcCreds) {
    sessionRpcCreds = {
      rpcUser: randomBytes(16).toString('hex'),
      rpcPassword: randomBytes(32).toString('hex'),
    };
  }
  return sessionRpcCreds;
}


const dnsLookup = promisify(dns.lookup);
interface WalletData {
  name: string;
}

const baseWalletDir = path.join(os.homedir(), '.pearl-wallet', 'wallet-data');

function getBaseConfig() {
  const networkConfig = getCurrentNetworkConfig();
  const customPeer = getCustomPeer();
  return {
    rpcHost: 'http://127.0.0.1',
    ...getSessionRpcCreds(),
    rpcPort: networkConfig.rpcPort,
    network: networkConfig.name,
    peerAddress: customPeer?.address,
    peerPort: customPeer?.port,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `dataDir` of the wallet that is currently open, or null. */
export function currentWalletDataDir(walletName: string): string {
  return path.join(baseWalletDir, displayToFs(walletName));
}

class ManagerService implements ManagerApi {
  private walletService: WalletService | null = null;
  private currentWallet: WalletData | null = null;
  private walletProcess: WalletProcess | null = null;

  /** Static information for the settings screen (nothing secret). */
  async getAppInfo(): Promise<AppInfo> {
    const networkConfig = getCurrentNetworkConfig();
    return {
      version: app.getVersion(),
      platform: process.platform,
      isPackaged: app.isPackaged,
      userDataDir: app.getPath('userData'),
      walletDataDir: baseWalletDir,
      logFile: path.join(app.getPath('userData'), 'logs', 'main.log'),
      network: networkConfig.name,
      rpcPort: networkConfig.rpcPort,
    };
  }

  constructor() {
    try {
      ensureDataDir(path.dirname(baseWalletDir));
      ensureDataDir(baseWalletDir);
    } catch (error) {
      console.log('Failed to prepare wallet data directory:', error);
    }
    removeStaleSetupFiles(baseWalletDir);
    this.restoreNetwork();
  }

  /** Restore the network the user picked last session (defaults to mainnet). */
  private restoreNetwork() {
    try {
      const settings = stores.settings.get() as { network?: unknown };
      if (settings.network === 'mainnet' || settings.network === 'testnet') {
        setCurrentNetwork(settings.network);
      }
    } catch (error) {
      console.warn('[manager] failed to restore network:', errorMessage(error));
    }
  }

  private async loadWallet(walletName: string, mode: 'create' | 'open') {
    const walletDataDir = path.join(baseWalletDir, displayToFs(walletName));
    const existingWallets = await this.getExistingWallets();
    const isValidWalletExist = existingWallets.walletNames.includes(walletName);
    const isInvalidSeedWalletCreated = fs.existsSync(walletDataDir) && !isValidWalletExist;

    if (isValidWalletExist && mode === 'create') {
      throw new Error('Wallet data directory already exist, please use a different wallet name');
    } else if (!isValidWalletExist && mode === 'open') {
      throw new Error('Wallet data directory does not exist, please use a different wallet name');
    }

    try {
      ensureDataDir(walletDataDir);
    } catch (error) {
      if (isInvalidSeedWalletCreated) {
        console.log(
          'A wallet with invalid seed was created previously - hence only the wallet name dir was created - we should not throw'
        );
      } else {
        throw new Error(
          `Failed to create wallet data directory: ${errorMessage(error)}`
        );
      }
    }

    const config = {
      ...getBaseConfig(),
      dataDir: walletDataDir,
    };

    this.walletService = new WalletService(config);
    this.walletProcess = new WalletProcess(config, this.walletService);
  }

  /** Snapshot of the open wallet, used by the address service and IPC. */
  getCurrentWallet() {
    if (!this.currentWallet || !this.walletService) {
      return null;
    }
    return {
      name: this.currentWallet.name,
      network: getCurrentNetwork(),
      dataDir: currentWalletDataDir(this.currentWallet.name),
      walletService: this.walletService,
      walletProcess: this.walletProcess,
    };
  }

  /** PIDs of wallet daemons spawned by this instance (ownership proof for reaping). */
  getOwnedWalletPids(): number[] {
    return this.walletProcess?.getSpawnedPids() ?? [];
  }

  /** Directory of this installation's bundled oyster binary. */
  getWalletBinaryDir(): string | undefined {
    const dir = this.walletProcess?.getBinaryDir();
    return dir || undefined;
  }

  async stopWalletProcess(options: { force?: boolean } = {}) {
    if (!this.walletProcess) {
      return;
    }
    // Create and import spawn a child that is not the long-running daemon.
    // Stop it before will-quit wipes wallet-setup.json.
    await this.walletProcess.stopSetupChild();
    if (this.walletProcess.getStatus().isRunning) {
      await this.walletProcess.stop(options);
    }
  }

  async startWalletProcess() {
    if (!this.walletProcess) {
      throw new Error('Wallet process not initialized');
    }

    if (this.walletProcess.getStatus().isRunning === false) {
      const startResult = await this.walletProcess.start();
      if (!startResult.success) {
        throw new Error(`Failed to start wallet service: ${startResult.message}`);
      }
    }
  }

  async lockWallet() {
    if (this.walletService) {
      try {
        await this.walletService.lockWallet();
      } catch (error) {
        // During block recovery walletlock blocks on endRecovery; falling back
        // to the process stop below still releases the wallet and the port.
        console.warn('[manager] walletlock failed during lock, stopping process anyway:', errorMessage(error));
      }
    }
    await this.stopWalletProcess();
    this.currentWallet = null;
  }

  // Fast path for the Lock button while the wallet is mid-block-recovery. The
  // `walletlock` RPC would sit on Wallet.walletLocker -> `<-endRecovery()` for
  // up to a minute, so we skip it entirely and SIGKILL the child. Safe because
  // bbolt write txns are atomic at commit; a mid-batch kill just replays that
  // batch on the next open.
  async forceLockWallet() {
    await this.stopWalletProcess({ force: true });
    this.currentWallet = null;
  }

  ensureWalletService() {
    const ws = this.walletService;
    if (!ws) {
      throw new Error('Wallet service not initialized');
    }
    return ws;
  }

  async getWalletsStats() {
    const settings = stores.settings.get() as Record<string, unknown>;
    const opened = settings.lastOpenedWallet as Record<string, unknown> | undefined;
    const stats: {
      name?: string;
      lastOpenedAt?: number;
      balance?: number;
      availableBalance?: number;
      unconfirmedBalance?: number;
      synced?: boolean;
    } = {
      name: this.currentWallet?.name,
      lastOpenedAt: typeof opened?.lastOpenedAt === 'number' ? opened.lastOpenedAt : undefined,
    };

    const ws = this.walletService;
    if (ws && this.currentWallet) {
      try {
        // Use '*' so every account is included; the per-account spendable
        // balance hides pending receipts credited to other accounts.
        const confirmed = await ws.getBalance('*', 1);
        const includingPending = await ws.getBalance('*', 0);
        stats.balance = confirmed;
        stats.availableBalance = confirmed;
        stats.unconfirmedBalance = Math.max(0, includingPending - confirmed);
      } catch (error) {
        stats.synced = false;
        console.warn('[manager] balance unavailable while computing wallet stats:', errorMessage(error));
      }
      try {
        const progress = await ws.getSyncProgress();
        stats.synced = progress.synced;
      } catch {
        // sync progress is best effort here
      }
    }

    return stats;
  }

  /**
   * Which wallets are currently being served by an oyster process (ours or
   * another installation's). The official Pearl Wallet shares
   * ~/.pearl-wallet/wallet-data, so a wallet listed here may be open elsewhere.
   */
  async getWalletsUsage(): Promise<Record<string, { inUse: boolean; pid?: number }>> {
    const { walletNames } = await this.getExistingWallets();
    const usage: Record<string, { inUse: boolean; pid?: number }> = {};
    for (const name of walletNames) {
      const owner = await findProcessUsingWallet(currentWalletDataDir(name));
      usage[name] = owner ? { inUse: true, pid: owner.pid } : { inUse: false };
    }
    return usage;
  }

  async selectWallet(walletName: string) {
    // Validate custom peer before starting wallet (if one is configured).
    // When no custom peer is set the daemon falls back to DNS seeding, so
    // there is nothing to pre-validate here. If a custom peer is set but
    // unreachable, we warn and continue — the daemon still discovers peers
    // via DNS seeding.
    const customPeer = getCustomPeer();

    if (customPeer) {
      console.log(`[ManagerService] Validating custom peer before starting wallet: ${customPeer.address}:${customPeer.port}`);
      const validation = await this.validatePeerAddress(customPeer.address, customPeer.port);

      if (!validation.valid) {
        console.warn(`[ManagerService] ⚠️ Custom peer unreachable: ${validation.error}. Falling back to DNS seeders.`);
      } else {
        console.log(`[ManagerService] ✅ Peer validation passed, starting wallet...`);
      }
    } else {
      console.log(`[ManagerService] No custom peer configured — relying on DNS seeders for peer discovery`);
    }

    try {
      await this.stopWalletProcess();
      // Wallets live in the shared ~/.pearl-wallet/wallet-data directory, so the
      // official Pearl Wallet (or a second copy of this app) may already be
      // serving the same files. Opening it twice corrupts nothing (bbolt takes a
      // file lock), but the second daemon fails with an opaque error, so check
      // first and explain what to do.
      const inUse = await findProcessUsingWallet(currentWalletDataDir(walletName));
      if (inUse) {
        throw new Error(
          `This wallet is already open in another Pearl app (pid ${inUse.pid}). Close it there and try again — only one app can open a wallet at a time.`,
        );
      }
      await this.loadWallet(walletName, 'open');
      await this.startWalletProcess();
    } catch (error) {
      // BOOT-03: the UI must never be told a wallet opened when the daemon
      // failed to start. Clear state and surface the underlying reason.
      this.currentWallet = null;
      this.walletService = null;
      this.walletProcess = null;
      throw new Error(`Failed to open wallet "${walletName}": ${errorMessage(error)}`);
    }

    this.currentWallet = { name: walletName };
    this.recordLastOpened(walletName);
  }

  private recordLastOpened(walletName: string) {
    try {
      stores.settings.update(current => {
        const next = { ...current } as Record<string, unknown>;
        next.lastOpenedWallet = { name: walletName, lastOpenedAt: Date.now() };
        return next as typeof current;
      });
    } catch (error) {
      console.warn('[manager] failed to persist last opened wallet:', errorMessage(error));
    }
  }

  async restartWallet() {
    const walletName = this.currentWallet?.name;
    if (!walletName) {
      throw new Error('No wallet is currently open');
    }

    try {
      await this.stopWalletProcess({ force: true });
      await this.loadWallet(walletName, 'open');
      await this.startWalletProcess();
    } catch (error) {
      this.currentWallet = null;
      this.walletService = null;
      this.walletProcess = null;
      throw new Error(`Failed to restart wallet "${walletName}": ${errorMessage(error)}`);
    }

    this.currentWallet = { name: walletName };
    return { success: true as const };
  }

  async create(options: { name: string; password: string }) {
    const { name } = options;
    const password = assertWalletPassword(options.password);

    // Creating a wallet wipes the target directory before writing a new seed, so
    // reusing an existing name would destroy that wallet. Refuse instead.
    const { walletNames } = await this.getExistingWallets();
    if (walletNames.includes(name)) {
      throw new Error(
        `A wallet named "${name}" already exists. Choose a different name instead of overwriting it.`
      );
    }

    try {
      await this.stopWalletProcess();
      await this.loadWallet(name, 'create');

      const createResult = await this.walletProcess?.createWalletAndGetSeed(password);
      if (!createResult || !createResult.success || !createResult.seed) {
        throw new Error(
          `Failed to create wallet${createResult && 'error' in createResult ? `: ${createResult.error}` : ''}`
        );
      }

      const generatedSeed = createResult.seed;
      await this.startWalletProcess();
      this.currentWallet = { name };
      this.recordLastOpened(name);
      return { seed: generatedSeed };
    } catch (error) {
      this.currentWallet = null;
      this.walletService = null;
      this.walletProcess = null;
      throw new Error(`Failed to create wallet "${name}": ${errorMessage(error)}`);
    }
  }

  async import(options: { name: string; seed: string; password?: string }) {
    const { name, seed } = options;
    const finalPassword = assertWalletPassword(options.password);

    if (!name) {
      throw new Error('Wallet name is required');
    }
    if (!seed) {
      throw new Error('Seed phrase is required');
    }

    // Importing also wipes the target directory; never overwrite an existing wallet.
    const { walletNames } = await this.getExistingWallets();
    if (walletNames.includes(name)) {
      throw new Error(
        `A wallet named "${name}" already exists. Choose a different name instead of overwriting it.`
      );
    }

    try {
      await this.stopWalletProcess();
      await this.loadWallet(name, 'create');
      const importResult = await this.walletProcess?.importWalletFromSeed(seed, finalPassword);
      if (!importResult || !importResult.success) {
        throw new Error(
          `Failed to import wallet: ${importResult && 'error' in importResult ? importResult.error : 'Unknown error'}`
        );
      }

      await this.startWalletProcess();
      this.currentWallet = { name };
      this.recordLastOpened(name);
      return { name, seed };
    } catch (error) {
      this.currentWallet = null;
      this.walletService = null;
      this.walletProcess = null;
      throw new Error(`Failed to import wallet "${name}": ${errorMessage(error)}`);
    }
  }

  async getExistingWallets() {
    let walletNames: string[] = [];
    const networkConfig = getCurrentNetworkConfig();

    if (fs.existsSync(baseWalletDir)) {
      const entries = await fs.promises.readdir(baseWalletDir, { withFileTypes: true });
      walletNames = entries
        .filter(entry => entry.isDirectory())
        .filter(entry => {
          const walletDbPath = path.join(
            baseWalletDir,
            entry.name,
            networkConfig.dataSubdir,
            'wallet.db',
          );
          return fs.existsSync(walletDbPath);
        })
        .map(entry => fsToDisplay(entry.name));
    }

    return { walletNames, defaultWallet: walletNames.length > 0 ? walletNames[0] : undefined };
  }

  // Network management methods
  async getNetworkInfo() {
    const current = getCurrentNetwork();
    const networks = getAllNetworks();
    const config = getCurrentNetworkConfig();

    return {
      currentNetwork: current,
      availableNetworks: networks,
      networkConfig: config,
    };
  }

  async setNetwork(network: string) {
    // Validate network
    if (network !== 'mainnet' && network !== 'testnet') {
      throw new Error(`Invalid network: ${network}`);
    }

    // Stop wallet if running
    await this.stopWalletProcess();
    this.currentWallet = null;

    // Update network
    setCurrentNetwork(network as Network);
    try {
      stores.settings.update(current => ({ ...current, network }) as typeof current);
    } catch (error) {
      console.warn('[manager] failed to persist network:', errorMessage(error));
    }

    return { success: true, network };
  }

  // Peer settings management
  async getPeerSettings() {
    return getConfigPeerSettings();
  }

  async validatePeerAddress(address: string, port: number): Promise<{ valid: boolean; error?: string }> {
    try {
      // Step 1: Check if host resolves via DNS
      console.log(`[ManagerService] Validating peer: ${address}:${port}`);

      try {
        await dnsLookup(address);
        console.log(`[ManagerService] ✅ DNS lookup successful for ${address}`);
      } catch (dnsError) {
        console.error(`[ManagerService] ❌ DNS lookup failed for ${address}:`, dnsError);
        return {
          valid: false,
          error: `Please make sure your internet connection is stable and that ${address} is responsive`
        };
      }

      // Step 2: Try to connect to the port
      return new Promise((resolve) => {
        const socket = new Socket();
        const timeout = 5000; // 5 second timeout

        const cleanup = () => {
          socket.destroy();
        };

        socket.setTimeout(timeout);

        socket.on('connect', () => {
          console.log(`[ManagerService] ✅ Successfully connected to ${address}:${port}`);
          cleanup();
          resolve({ valid: true });
        });

        socket.on('timeout', () => {
          console.error(`[ManagerService] ❌ Connection timeout for ${address}:${port}`);
          cleanup();
          resolve({
            valid: false,
            error: `Connection timeout: ${address}:${port} is not responding. Please verify the address and port.`
          });
        });

        socket.on('error', (err) => {
          console.error(`[ManagerService] ❌ Connection error for ${address}:${port}:`, err.message);
          cleanup();
          resolve({
            valid: false,
            error: `Cannot connect to ${address}:${port}. Error: ${err.message}`
          });
        });

        socket.connect(port, address);
      });
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[ManagerService] ❌ Peer validation failed:`, message);
      return { valid: false, error: `Validation failed: ${message}` };
    }
  }

  async setCustomPeerAddress(address: string, port: number) {
    // Stop wallet if running
    await this.stopWalletProcess();
    this.currentWallet = null;

    // Update peer settings (don't validate here - validate when unlocking)
    setCustomPeer(address, port);

    return { success: true };
  }

  async resetPeerToDefault() {
    // Stop wallet if running
    await this.stopWalletProcess();
    this.currentWallet = null;

    // Reset to default
    resetToDefaultPeer();

    return { success: true };
  }
}

export { ManagerService };
