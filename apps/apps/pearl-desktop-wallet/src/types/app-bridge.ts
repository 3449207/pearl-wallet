import {
  MessageBoxOptions,
  MessageBoxReturnValue,
  OpenDialogOptions,
  OpenDialogReturnValue,
  SaveDialogOptions,
  SaveDialogReturnValue,
} from 'electron';
import type { Transaction } from './transaction';
import type { AddressBookContact, ContactInput } from './address-book';

type PromisifyInterface<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
  ? (...args: A) => Promise<Awaited<R>>
  : never;
};

type Ipc<T> = PromisifyInterface<T>;

interface WindowApi {
  getVersion: () => string;
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;
  isMaximized: () => boolean;
  showMessageBox: (options: MessageBoxOptions) => Promise<MessageBoxReturnValue>;
  showOpenDialog: (options: OpenDialogOptions) => Promise<OpenDialogReturnValue>;
  showSaveDialog: (options: SaveDialogOptions) => Promise<SaveDialogReturnValue>;
  openExternal: (url: string) => void;

  openPath: (path: string) => Promise<string>;
}

interface WalletAddress {
  address: string;
  account: string;
  label: string;
  used: boolean;
  received: number;
  createdAt?: number;
  updatedAt?: number;
}

/** A spendable transaction output as reported by the wallet daemon. */
interface WalletUtxo {
  txid: string;
  vout: number;
  address: string;
  account: string;
  amount: number;
  confirmations: number;
  spendable: boolean;
}

/** Local-only annotation for a transaction: a free-form note plus tags. */
interface TxMeta {
  note?: string;
  tags?: string[];
}

interface WalletApi {
  getNewAddress: () => Promise<string>;

  /** Current receive address; reuses the last unused address instead of deriving. */
  getReceiveAddress: () => Promise<string>;

  listAddresses: () => Promise<WalletAddress[]>;

  setAddressLabel: (address: string, label: string) => Promise<WalletAddress | null>;

  // Address book: saved recipients, scoped to the current network.
  listContacts: () => Promise<AddressBookContact[]>;

  saveContact: (input: ContactInput) => Promise<AddressBookContact>;

  removeContact: (id: string) => Promise<void>;

  touchContact: (address: string) => Promise<void>;

  unlockWallet: (passphrase: string, timeout?: number) => Promise<void>;

  lockWallet: () => Promise<void>;

  forceLockWallet: () => Promise<void>;

  changeWalletPassphrase: (currentPassword: string, newPassword: string) => Promise<void>;

  sendFromDefaultAccount: (
    toAddress: string,
    amount: number,
    feeRate: number,
    selectedUtxos?: Array<Pick<WalletUtxo, 'txid' | 'vout'>>,
  ) => Promise<string>;

  listUnspent: (minconf?: number) => Promise<WalletUtxo[]>;

  // Never call without the user's explicit confirmation: a peer may already
  // hold the transaction, so spending its freed inputs is a double spend.
  removeTransaction: (txid: string) => Promise<string[]>;

  rebroadcastTransaction: (txid: string) => Promise<string[]>;

  listAllTransactions: () => Promise<Transaction[]>;

  listTransactions: (count?: number, from?: number) => Promise<Transaction[]>;

  listRecentTransactions: (count: number) => Promise<Transaction[]>;

  getBalance: (account?: string, minconf?: number) => Promise<number>;

  validateAddress: (address: string) => Promise<{ isValid: boolean }>;

  estimateFee: (numBlocks: number) => Promise<number>;

  // Local annotations (notes/tags) keyed by txid, plus CSV export of the list.
  listTxMeta: () => Promise<Record<string, TxMeta>>;

  setTxNote: (txid: string, note: string) => Promise<void>;

  setTxTags: (txid: string, tags: string[]) => Promise<void>;

  removeTxMeta: (txid: string) => Promise<void>;

  exportTransactionsCsv: (csv: string, defaultName: string) => Promise<string | null>;
}

interface WalletSendError {
  code?: number;
  message: string;
}

type WalletSendResult = {ok: true; txid: string} | {ok: false; error: WalletSendError};

type WalletBridgeApi = Omit<WalletApi, 'sendFromDefaultAccount'> & {
  sendFromDefaultAccount: (...args: Parameters<WalletApi['sendFromDefaultAccount']>) => Promise<WalletSendResult>;
};

interface AppInfo {
  version: string;
  platform: string;
  isPackaged: boolean;
  userDataDir: string;
  walletDataDir: string;
  logFile: string;
  network: string;
  rpcPort: number;
}

interface WalletStats {
  name?: string;
  lastOpenedAt?: number;
  balance?: number;
  availableBalance?: number;
  unconfirmedBalance?: number;
  synced?: boolean;
}

interface ManagerApi {
  getWalletsStats: () => Promise<WalletStats>;

  getAppInfo: () => Promise<AppInfo>;

  selectWallet: (walletName: string) => Promise<void>;

  restartWallet: () => Promise<{ success: boolean }>;

  create: (options: { name: string; password: string }) => Promise<{ seed: string }>;

  import: (options: {
    name: string;
    seed: string;
    password?: string;
  }) => Promise<{ name: string; seed: string }>;

  getExistingWallets: () => Promise<{
    walletNames: string[];
    defaultWallet: string | undefined;
  }>;

  /**
   * Whether each wallet is currently served by an oyster process. Wallets live
   * in the shared ~/.pearl-wallet/wallet-data directory, so `inUse` may mean the
   * official Pearl Wallet has it open.
   */
  getWalletsUsage: () => Promise<Record<string, { inUse: boolean; pid?: number }>>;

  // Network management
  getNetworkInfo: () => Promise<{
    currentNetwork: string;
    availableNetworks: string[];
    networkConfig: {
      name: string;
      displayName: string;
      addressPrefix: string;
    };
  }>;

  setNetwork: (network: string) => Promise<{ success: boolean; network: string }>;

  getPeerSettings: () => Promise<{
    network: string;
    customPeerAddress: string;
    customPeerPort?: number;
    isCustom: boolean;
  }>;

  validatePeerAddress: (address: string, port: number) => Promise<{ valid: boolean; error?: string }>;

  setCustomPeerAddress: (address: string, port: number) => Promise<{ success: boolean }>;

  resetPeerToDefault: () => Promise<{ success: boolean }>;
}

type UpdateSeverity = 'none' | 'patch' | 'minor' | 'major';

interface UpdateStatus {
  severity: UpdateSeverity;
  localVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  checkedAt: number | null;
  error: string | null;
}

interface UpdateApi {
  getStatus: () => Promise<UpdateStatus>;
  checkForUpdates: () => Promise<UpdateStatus>;
  openReleasePage: () => Promise<void>;
  onStatusChanged: (listener: (status: UpdateStatus) => void) => () => void;
}

type SyncPhase = 'idle' | 'headers' | 'filters' | 'blocks' | 'synced';

interface SyncProgress {
  headerHeight: number;
  filterHeaderHeight: number;
  blockHeight: number;
  bestPeerHeight: number;
  /** Number of connected peers; 0 with an unsynced wallet means no P2P path. */
  connections?: number;
  synced: boolean;
}

interface SyncApi {
  getSyncProgress: () => Promise<SyncProgress>;

  isSyncing: () => Promise<{
    syncing: boolean;
    walletHeight?: number;
    networkHeight?: number;
    error?: string;
  }>;

  waitForSync: () => Promise<
    | {
      success: true;
      synced: boolean;
      error?: undefined;
    }
    | {
      success: true;
      synced: boolean;
      error: string;
    }
  >;
}

interface AppBridge {
  window: Ipc<WindowApi>;
  wallet: Ipc<WalletBridgeApi>;
  manager: Ipc<ManagerApi>;
  sync: Ipc<SyncApi>;
  update: UpdateApi;
}

export type {
  AppBridge,
  WindowApi,
  WalletApi,
  WalletAddress,
  WalletUtxo,
  WalletBridgeApi,
  WalletSendError,
  WalletSendResult,
  WalletStats,
  AppInfo,
  ManagerApi,
  SyncApi,
  SyncProgress,
  SyncPhase,
  UpdateApi,
  UpdateStatus,
  UpdateSeverity,
  Ipc,
  AddressBookContact,
  ContactInput,
};
