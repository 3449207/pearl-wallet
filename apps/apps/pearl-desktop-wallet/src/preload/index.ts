import { contextBridge, ipcRenderer } from 'electron';
import {
  AppBridge,
  Ipc,
  WindowApi,
  WalletBridgeApi,
  ManagerApi,
  SyncApi,
  UpdateApi,
  UpdateStatus,
} from '../types/app-bridge';

const windowIpc: Ipc<WindowApi> = {
  getVersion: () => ipcRenderer.invoke('app-version'),
  minimizeWindow: () => ipcRenderer.invoke('window-minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window-maximize'),
  closeWindow: () => ipcRenderer.invoke('window-close'),
  isMaximized: () => ipcRenderer.invoke('window-is-maximized'),
  showMessageBox: options => ipcRenderer.invoke('show-message-box', options),
  showOpenDialog: options => ipcRenderer.invoke('show-open-dialog', options),
  showSaveDialog: options => ipcRenderer.invoke('show-save-dialog', options),
  openExternal: url => ipcRenderer.invoke('open-external', url),
  openPath: target => ipcRenderer.invoke('open-path', target),
};

const walletIpc: Ipc<WalletBridgeApi> = {
  getNewAddress: () => ipcRenderer.invoke('wallet-get-new-address'),
  getReceiveAddress: () => ipcRenderer.invoke('wallet-get-receive-address'),
  listAddresses: () => ipcRenderer.invoke('wallet-list-addresses'),
  setAddressLabel: (address, label) => ipcRenderer.invoke('wallet-set-address-label', address, label),
  listContacts: () => ipcRenderer.invoke('address-book-list'),
  saveContact: input => ipcRenderer.invoke('address-book-save', input),
  removeContact: id => ipcRenderer.invoke('address-book-remove', id),
  touchContact: address => ipcRenderer.invoke('address-book-touch', address),
  unlockWallet: (passphrase, timeout) => ipcRenderer.invoke('wallet-unlock', passphrase, timeout),
  lockWallet: () => ipcRenderer.invoke('wallet-lock'),
  forceLockWallet: () => ipcRenderer.invoke('wallet-force-lock'),
  changeWalletPassphrase: (currentPassword, newPassword) =>
    ipcRenderer.invoke('wallet-change-password', currentPassword, newPassword),
  sendFromDefaultAccount: (toAddress: string, amount: number, feeRate: number, selectedUtxos?: Array<{txid: string; vout: number}>) =>
    ipcRenderer.invoke('wallet-send-from-default-account', toAddress, amount, feeRate, selectedUtxos),
  listUnspent: (minconf?: number) => ipcRenderer.invoke('wallet-list-unspent', minconf),
  removeTransaction: txid => ipcRenderer.invoke('wallet-remove-transaction', txid),
  rebroadcastTransaction: txid => ipcRenderer.invoke('wallet-rebroadcast-transaction', txid),
  listAllTransactions: () => ipcRenderer.invoke('wallet-list-all-transactions'),
  listTransactions: (count, from) => ipcRenderer.invoke('wallet-list-transactions', count, from),
  listRecentTransactions: count => ipcRenderer.invoke('wallet-list-recent-transactions', count),
  getBalance: (account, minconf) => ipcRenderer.invoke('wallet-get-balance', account, minconf),
  validateAddress: address => ipcRenderer.invoke('wallet-validate-address', address),
  estimateFee: numBlocks => ipcRenderer.invoke('wallet-estimate-fee', numBlocks),
  listTxMeta: () => ipcRenderer.invoke('tx-meta-list'),
  setTxNote: (txid: string, note: string) => ipcRenderer.invoke('tx-meta-set-note', txid, note),
  setTxTags: (txid: string, tags: string[]) => ipcRenderer.invoke('tx-meta-set-tags', txid, tags),
  removeTxMeta: (txid: string) => ipcRenderer.invoke('tx-meta-remove', txid),
  exportTransactionsCsv: (csv: string, defaultName: string) =>
    ipcRenderer.invoke('wallet-export-transactions', csv, defaultName),
};

const managerIpc: Ipc<ManagerApi> = {
  getWalletsStats: () => ipcRenderer.invoke('get-wallets-stats'),
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  selectWallet: walletName => ipcRenderer.invoke('select-wallet', walletName),
  restartWallet: () => ipcRenderer.invoke('restart-wallet'),
  create: options => ipcRenderer.invoke('wallet-create', options),
  import: options => ipcRenderer.invoke('wallet-import', options),
  getExistingWallets: () => ipcRenderer.invoke('get-existing-wallets'),
  getWalletsUsage: () => ipcRenderer.invoke('get-wallets-usage'),
  getNetworkInfo: () => ipcRenderer.invoke('get-network-info'),
  setNetwork: network => ipcRenderer.invoke('set-network', network),
  getPeerSettings: () => ipcRenderer.invoke('get-peer-settings'),
  validatePeerAddress: (address, port) => ipcRenderer.invoke('validate-peer', address, port),
  setCustomPeerAddress: (address, port) => ipcRenderer.invoke('set-custom-peer', address, port),
  resetPeerToDefault: () => ipcRenderer.invoke('reset-peer-to-default'),
};

const syncIpc: Ipc<SyncApi> = {
  getSyncProgress: () => ipcRenderer.invoke('sync-get-progress'),
  isSyncing: () => ipcRenderer.invoke('sync-is-syncing'),
  waitForSync: () => ipcRenderer.invoke('sync-wait-for-sync'),
};

const updateIpc: UpdateApi = {
  getStatus: () => ipcRenderer.invoke('update-get-status'),
  checkForUpdates: () => ipcRenderer.invoke('update-check'),
  openReleasePage: () => ipcRenderer.invoke('update-open-release-page'),
  onStatusChanged: listener => {
    const handler = (_event: unknown, status: UpdateStatus) => listener(status);
    ipcRenderer.on('update-status-changed', handler);
    return () => {
      ipcRenderer.removeListener('update-status-changed', handler);
    };
  },
};

const appBridge: AppBridge = {
  window: windowIpc,
  wallet: walletIpc,
  manager: managerIpc,
  sync: syncIpc,
  update: updateIpc,
};

contextBridge.exposeInMainWorld('appBridge', appBridge);
