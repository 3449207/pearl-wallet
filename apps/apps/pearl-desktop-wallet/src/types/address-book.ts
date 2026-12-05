/**
 * A saved recipient, managed by the AddressBookService.
 *
 * Contacts are scoped to a network: a prl1… address saved on mainnet is not
 * offered while the wallet is on testnet2, and vice-versa.
 */
export interface AddressBookContact {
  id: string;
  name: string;
  address: string;
  note?: string;
  network?: string;
  createdAt: number;
  lastUsedAt?: number;
}

export interface ContactInput {
  id?: string;
  name: string;
  address: string;
  note?: string;
}
