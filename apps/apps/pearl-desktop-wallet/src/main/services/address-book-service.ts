/**
 * Address book storage and lookup.
 *
 * There is intentionally no per-wallet split: a contact is a person or a
 * service the user pays, not a wallet-owned address, so it stays valid when the
 * user switches wallets. Network scoping prevents a testnet address from being
 * offered while spending real funds.
 */
import { randomUUID } from 'crypto';
import { getCurrentNetwork } from '../config/network-config';
import { stores } from './metadata-store';
import type { AddressBookContact, ContactInput } from '../../types/address-book';

function sortContacts(contacts: AddressBookContact[]): AddressBookContact[] {
  return [...contacts].sort((a, b) => {
    const used = (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0);
    return used !== 0 ? used : a.name.localeCompare(b.name);
  });
}

export class AddressBookService {
  list(): AddressBookContact[] {
    const network = getCurrentNetwork();
    const contacts = stores.addressBook.get().contacts.filter(
      c => !c.network || c.network === network,
    );
    return sortContacts(contacts);
  }

  find(address: string): AddressBookContact | undefined {
    const normalized = address.trim();
    return this.list().find(c => c.address === normalized);
  }

  save(input: ContactInput): AddressBookContact {
    const name = input.name.trim();
    const address = input.address.trim();
    if (!name) {
      throw new Error('Contact name is required');
    }
    if (!address) {
      throw new Error('Contact address is required');
    }

    const network = getCurrentNetwork();
    const stored = stores.addressBook.get().contacts;
    const duplicate = stored.find(
      c =>
        c.id !== input.id &&
        c.address === address &&
        (!c.network || c.network === network),
    );
    if (duplicate) {
      throw new Error(`This address is already saved as "${duplicate.name}"`);
    }

    const now = Date.now();
    const existing = input.id ? stored.find(c => c.id === input.id) : undefined;
    if (input.id && !existing) {
      throw new Error('Contact not found');
    }

    const contact: AddressBookContact = existing
      ? {
          ...existing,
          name,
          address,
          note: input.note?.trim() || undefined,
          network: existing.network ?? network,
        }
      : {
          id: randomUUID(),
          name,
          address,
          note: input.note?.trim() || undefined,
          network,
          createdAt: now,
        };

    stores.addressBook.update(store => {
      store.contacts = existing
        ? store.contacts.map(c => (c.id === contact.id ? contact : c))
        : [...store.contacts, contact];
      return store;
    });
    return contact;
  }

  remove(id: string): void {
    const stored = stores.addressBook.get().contacts;
    if (!stored.some(c => c.id === id)) {
      throw new Error('Contact not found');
    }
    stores.addressBook.update(store => {
      store.contacts = store.contacts.filter(c => c.id !== id);
      return store;
    });
  }

  /** Mark the contact owning `address` as recently used so it sorts first. */
  touch(address: string): void {
    const normalized = address.trim();
    const network = getCurrentNetwork();
    stores.addressBook.update(store => {
      store.contacts = store.contacts.map(c =>
        c.address === normalized && (!c.network || c.network === network)
          ? { ...c, lastUsedAt: Date.now() }
          : c,
      );
      return store;
    });
  }
}
