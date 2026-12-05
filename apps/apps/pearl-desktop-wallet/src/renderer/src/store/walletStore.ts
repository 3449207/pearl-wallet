import { Transaction } from '../../../types/transaction';
import type { SyncPhase, SyncProgress } from '../../../types/app-bridge';
import { create } from 'zustand';

interface WalletState {
  walletName: string;
  balance?: number;
  availableBalance?: number;
  unconfirmedBalance?: number;
  activitiesPreview: Transaction[];
  isSyncing: boolean;
  headerHeight: number;
  filterHeaderHeight: number;
  blockHeight: number;
  bestPeerHeight: number;
  /** Peers the SPV client is actually connected to (0 with a stuck sync). */
  connections: number;
  syncPhase: SyncPhase;
  isBlockchainSynced: boolean;
  /** Last user-facing error from the sync/balance poll, cleared on success. */
  syncError: string | null;
  lastUpdated: number | null;
  syncWalletData: () => Promise<void>;
  updateSyncProgress: () => Promise<void>;
  clearWalletData: () => void;
  validateAddress: (address: string) => Promise<{ isValid: boolean }>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Derive the current phase from a raw progress response. The ordering mirrors how the
// node's SPV sync actually advances: headers first, then filter headers, then full blocks
// during birthday recovery. We trust the node's authoritative `synced` flag for the
// terminal state rather than re-deriving it from heights (headers can briefly equal the
// peer tip while block recovery is still outstanding).
export function derivePhase(p: SyncProgress): SyncPhase {
  if (p.synced) return 'synced';
  if (p.bestPeerHeight <= 0) return 'idle';
  if (p.headerHeight < p.bestPeerHeight) return 'headers';
  if (p.filterHeaderHeight < p.headerHeight) return 'filters';
  return 'blocks';
}

export const useWalletStore = create<WalletState>()((set, get) => ({
  isSyncing: false,
  walletName: 'Pearl Wallet',
  balance: undefined,
  availableBalance: undefined,
  unconfirmedBalance: undefined,
  activitiesPreview: [],
  headerHeight: 0,
  filterHeaderHeight: 0,
  blockHeight: 0,
  bestPeerHeight: 0,
  connections: 0,
  syncPhase: 'idle',
  isBlockchainSynced: false,
  syncError: null,
  lastUpdated: null,

  async syncWalletData() {
    const { isSyncing } = get();
    if (isSyncing) {
      return;
    }

    try {
      set({ isSyncing: true });
      const stats = await window.appBridge.manager.getWalletsStats();

      if (stats.name) {
        set({ walletName: stats.name });
      }
      if (typeof stats.balance === 'number') {
        set({
          balance: stats.balance,
          availableBalance: stats.availableBalance ?? stats.balance,
          unconfirmedBalance: stats.unconfirmedBalance ?? 0,
        });
      }
      if (typeof stats.synced === 'boolean') {
        set({ isBlockchainSynced: stats.synced });
      }

      // Activity is best effort: a wallet that has never synced still has a
      // balance of 0, which must not blank the screen with an error.
      try {
        const transactions = await window.appBridge.wallet.listRecentTransactions(3);
        set({ activitiesPreview: transactions });
      } catch (error) {
        console.error('❌ [useWalletStore] Failed to fetch recent transactions:', messageOf(error));
      }

      set({ syncError: null, lastUpdated: Date.now() });
    } catch (err) {
      // Surface the reason instead of leaving a permanent spinner.
      set({ syncError: messageOf(err) });
      console.error('❌ [useWalletStore] Failed to fetch wallet data:', err);
    } finally {
      set({ isSyncing: false });
    }
  },

  async updateSyncProgress() {
    try {
      const p = await window.appBridge.sync.getSyncProgress();
      set({
        headerHeight: p.headerHeight,
        filterHeaderHeight: p.filterHeaderHeight,
        blockHeight: p.blockHeight,
        bestPeerHeight: p.bestPeerHeight,
        connections: p.connections ?? 0,
        syncPhase: derivePhase(p),
        isBlockchainSynced: p.synced,
        syncError: null,
        lastUpdated: Date.now(),
      });
    } catch (error) {
      // The daemon can legitimately be busy (birthday recovery holds the
      // wallet lock); keep polling but tell the user why the UI is not moving.
      set({ syncError: messageOf(error) });
    }
  },

  clearWalletData: () => {
    set(useWalletStore.getInitialState());
  },

  validateAddress: async (address: string) => {
    const validationResult = await window.appBridge.wallet.validateAddress(address);
    return validationResult;
  },
}));
