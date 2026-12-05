/**
 * Per-wallet transaction notes and tags.
 *
 * Oyster has no RPC for annotating transactions, so notes/tags live in the
 * local metadata store keyed by network + wallet name. They are purely
 * presentational: deleting the app or the store loses the notes but never the
 * funds or the wallet history.
 */
import { stores, walletKey, type TxMeta } from './metadata-store';

export type TxMetaMap = Record<string, TxMeta>;

export class TxMetaService {
  constructor(private readonly deps: { walletName: string; network: string }) {}

  private get storeKey(): string {
    return walletKey(this.deps.network, this.deps.walletName);
  }

  list(): TxMetaMap {
    return stores.txMeta.get().txs[this.storeKey] ?? {};
  }

  setNote(txid: string, note: string): void {
    this.update(txid, { note });
  }

  setTags(txid: string, tags: string[]): void {
    const normalized = Array.from(
      new Set(tags.map(tag => tag.trim()).filter(tag => tag.length > 0))
    );
    this.update(txid, { tags: normalized });
  }

  remove(txid: string): void {
    stores.txMeta.update(store => {
      const wallet = store.txs[this.storeKey] ?? {};
      if (wallet[txid]) {
        delete wallet[txid];
        store.txs[this.storeKey] = wallet;
      }
      return store;
    });
  }

  private update(txid: string, patch: TxMeta): void {
    stores.txMeta.update(store => {
      const wallet = store.txs[this.storeKey] ?? {};
      const current: TxMeta = wallet[txid] ?? {};
      const merged: TxMeta = { ...current, ...patch };
      const note = merged.note?.trim();
      const tags = merged.tags?.map(tag => tag.trim()).filter(tag => tag.length > 0);

      if ((!note || note.length === 0) && (!tags || tags.length === 0)) {
        delete wallet[txid];
      } else {
        wallet[txid] = {
          ...(note && note.length > 0 ? { note } : {}),
          ...(tags && tags.length > 0 ? { tags } : {}),
        };
      }
      store.txs[this.storeKey] = wallet;
      return store;
    });
  }
}
