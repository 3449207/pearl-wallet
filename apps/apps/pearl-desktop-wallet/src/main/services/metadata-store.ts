/**
 * Small atomic JSON stores for wallet metadata that does not belong in the
 * wallet database (address labels, address book, transaction notes, settings).
 *
 * The oyster daemon has no address-label capability (waddrmgr only tracks
 * used addresses), so labels live here, keyed by wallet + network, and are
 * exported/imported alongside the encrypted backup.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import log from 'electron-log';
import type { AddressBookContact } from '../../types/address-book';

export type StoreName =
  | 'settings'
  | 'wallets'
  | 'address-labels'
  | 'address-book'
  | 'tx-meta'
  | 'utxo-meta';

export interface AddressLabel {
  label: string;
  account?: string;
  createdAt?: number;
  updatedAt?: number;
  source?: 'generated' | 'current' | 'imported' | 'manual';
}

export type { AddressBookContact };

export interface TxMeta {
  note?: string;
  tags?: string[];
}

export interface UtxoMeta {
  label?: string;
  frozen?: boolean;
}

interface StoreShapeMap {
  settings: Record<string, unknown>;
  wallets: { version: number; wallets: Record<string, unknown>[] };
  'address-labels': { version: number; labels: Record<string, Record<string, AddressLabel>> };
  'address-book': { version: number; contacts: AddressBookContact[] };
  'tx-meta': { version: number; txs: Record<string, Record<string, TxMeta>> };
  'utxo-meta': { version: number; utxos: Record<string, UtxoMeta> };
}

const DEFAULTS: StoreShapeMap = {
  settings: {},
  wallets: { version: 1, wallets: [] },
  'address-labels': { version: 1, labels: {} },
  'address-book': { version: 1, contacts: [] },
  'tx-meta': { version: 1, txs: {} },
  'utxo-meta': { version: 1, utxos: {} },
};

let baseDirOverride: string | null = null;

/** Test hook: point the stores at a temporary directory. */
export function setMetadataDirForTests(dir: string | null): void {
  baseDirOverride = dir;
}

export function metadataDir(): string {
  if (baseDirOverride) {
    return baseDirOverride;
  }
  try {
    // Lazily require electron so plain node tests can import this module.
    const { app } = require('electron') as typeof import('electron');
    return path.join(app.getPath('userData'), 'metadata');
  } catch {
    return path.join(os.homedir(), '.pearl-wallet', 'metadata');
  }
}

export class JsonStore<K extends StoreName> {
  private cache: StoreShapeMap[K] | null = null;

  constructor(private readonly name: K) {}

  /**
   * Resolve on every access instead of caching in the constructor: the stores
   * are instantiated at import time, which happens before main/index.ts calls
   * app.setPath('userData'). A constructor-time path would keep pointing at the
   * default userData directory (and fail with ENOENT on a fresh install where
   * that directory's metadata/ subfolder does not exist yet).
   */
  private get file(): string {
    return path.join(metadataDir(), `${this.name}.json`);
  }

  get(): StoreShapeMap[K] {
    if (this.cache) {
      return this.cache;
    }
    this.cache = this.read();
    return this.cache;
  }

  set(value: StoreShapeMap[K]): void {
    this.cache = value;
    this.write(value);
  }

  update(mutator: (current: StoreShapeMap[K]) => StoreShapeMap[K] | void): StoreShapeMap[K] {
    const current = this.get();
    const next = mutator(current) ?? current;
    this.set(next);
    return next;
  }

  /** Re-read from disk, e.g. after an import replaced the file. */
  reload(): StoreShapeMap[K] {
    this.cache = this.read();
    return this.cache;
  }

  private read(): StoreShapeMap[K] {
    try {
      if (!fs.existsSync(this.file)) {
        return structuredClone(DEFAULTS[this.name]);
      }
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
      if (parsed && typeof parsed === 'object' && parsed.version === undefined) {
        parsed.version = 1;
      }
      return parsed as StoreShapeMap[K];
    } catch (error) {
      log.warn(`[metadata] failed to read ${this.name}, starting empty:`, (error as Error).message);
      return structuredClone(DEFAULTS[this.name]);
    }
  }

  private write(value: StoreShapeMap[K]): void {
    const file = this.file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Write to a sibling temp file, fsync, then rename over the target. Rename
    // is atomic on the same volume, so a crash leaves either the old or the new
    // file, never a truncated one. Retry the rename: Windows occasionally
    // reports EPERM/EBUSY while an antivirus scanner holds the new file.
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8');
    let lastError: unknown;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (error) {
        lastError = error;
        try {
          fs.copyFileSync(tmp, file);
          fs.unlinkSync(tmp);
          return;
        } catch {
          // keep trying
        }
        if (attempt === 4) break;
        const until = Date.now() + 50 * (attempt + 1);
        while (Date.now() < until) {
          // tiny synchronous backoff; these files are small and writes are rare
        }
      }
    }
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
    throw lastError instanceof Error ? lastError : new Error(`failed to write ${this.name}`);
  }
}

export const stores = {
  settings: new JsonStore('settings'),
  wallets: new JsonStore('wallets'),
  addressLabels: new JsonStore('address-labels'),
  addressBook: new JsonStore('address-book'),
  txMeta: new JsonStore('tx-meta'),
  utxoMeta: new JsonStore('utxo-meta'),
};

/** `mainnet:wallet-name` key used by address labels. */
export function walletKey(network: string, walletName: string): string {
  return `${network}:${walletName}`;
}

export function getAddressLabels(network: string, walletName: string): Record<string, AddressLabel> {
  const store = stores.addressLabels.get();
  return store.labels[walletKey(network, walletName)] ?? {};
}

export function setAddressLabel(
  network: string,
  walletName: string,
  address: string,
  label: string,
): AddressLabel | null {
  const key = walletKey(network, walletName);
  let result: AddressLabel | null = null;
  stores.addressLabels.update(store => {
    const labels = store.labels[key] ?? {};
    if (!label.trim()) {
      const existing = labels[address];
      if (existing && existing.source === 'generated') {
        // Keep the "user generated this address" record so it stays visible in
        // the receive list after the label is cleared.
        result = {...existing, label: '', updatedAt: Date.now()};
        labels[address] = result;
      } else {
        delete labels[address];
        result = null;
      }
    } else {
      const now = Date.now();
      const existing = labels[address];
      result = {
        label: label.trim(),
        account: existing?.account,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        source: existing?.source ?? 'manual',
      };
      labels[address] = result;
    }
    store.labels[key] = labels;
    return store;
  });
  return result;
}

export function recordGeneratedAddress(
  network: string,
  walletName: string,
  address: string,
): void {
  const key = walletKey(network, walletName);
  stores.addressLabels.update(store => {
    const labels = store.labels[key] ?? {};
    if (!labels[address]) {
      labels[address] = {
        label: '',
        createdAt: Date.now(),
        source: 'generated',
      };
    }
    store.labels[key] = labels;
    return store;
  });
}
