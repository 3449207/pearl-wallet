/**
 * Address bookkeeping for the receive flow.
 *
 * oyster (our btcwallet fork) has no address-level labels: `getaddressesbyaccount`
 * returns every derived address including internal change addresses, with no
 * usage flag. Labels therefore live in the local metadata store, and the
 * receive list only shows addresses that were handed out or have received
 * funds, so change addresses never leak into the UI.
 */
import { WalletService } from './wallet-service/wallet-service';
import {
  getAddressLabels,
  recordGeneratedAddress,
  setAddressLabel,
  type AddressLabel,
} from './metadata-store';

export interface WalletAddress {
  address: string;
  account: string;
  label: string;
  used: boolean;
  received: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface AddressServiceDeps {
  walletName: string;
  network: string;
  walletService: WalletService;
}

export class AddressService {
  constructor(private readonly deps: AddressServiceDeps) {}

  private labels(): Record<string, AddressLabel> {
    return getAddressLabels(this.deps.network, this.deps.walletName);
  }

  async listAddresses(): Promise<WalletAddress[]> {
    const labels = this.labels();
    let addresses: string[] = [];
    try {
      addresses = await this.deps.walletService.getAddressesByAccount('default');
    } catch (error) {
      console.warn('[address] getaddressesbyaccount failed:', error);
      return [];
    }

    const entries = await Promise.all(
      addresses.map(async (address): Promise<WalletAddress> => {
        let received = 0;
        try {
          received = Number(await this.deps.walletService.getReceivedByAddress(address)) || 0;
        } catch {
          // An address that never received funds can still fail to parse in
          // some daemon versions; treat it as unused.
        }
        return {
          address,
          account: 'default',
          label: labels[address]?.label ?? '',
          used: received > 0,
          received,
          createdAt: labels[address]?.createdAt,
          updatedAt: labels[address]?.updatedAt,
        };
      })
    );

    return entries
      // Change addresses are derived internally and never handed out, so they
      // have no metadata entry and no received funds: keep them out of the UI.
      .filter(entry => entry.used || entry.label.length > 0 || labels[entry.address])
      .sort((a, b) => {
        if (a.used !== b.used) return a.used ? -1 : 1;
        if (a.label !== b.label) return a.label.localeCompare(b.label);
        return (b.createdAt ?? 0) - (a.createdAt ?? 0);
      });
  }

  /** Derive a brand-new address (explicit user action only). */
  async newAddress(): Promise<string> {
    const address = await this.deps.walletService.getNewAddress('default');
    recordGeneratedAddress(this.deps.network, this.deps.walletName, address);
    return address;
  }

  /** The address currently shown for receiving; reuses the last unused one. */
  async currentAddress(): Promise<string> {
    const address = await this.deps.walletService.getAccountAddress('default');
    if (address) {
      recordGeneratedAddress(this.deps.network, this.deps.walletName, address);
    }
    return address;
  }

  async setLabel(address: string, label: string): Promise<WalletAddress | null> {
    const saved = setAddressLabel(this.deps.network, this.deps.walletName, address, label);
    if (!saved) {
      return null;
    }
    return {
      address,
      account: 'default',
      label: saved.label,
      used: false,
      received: 0,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
  }

  record(address: string): void {
    recordGeneratedAddress(this.deps.network, this.deps.walletName, address);
  }
}
