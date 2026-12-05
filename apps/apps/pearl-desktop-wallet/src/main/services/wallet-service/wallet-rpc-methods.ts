import { RpcClient } from '../rpc-client';
import type { SyncProgress } from '../../../types/app-bridge';
import { MAX_UNLOCK_SECONDS } from '../../config/wallet-policy';

class WalletRpcMethods {
  constructor(private readonly rpc: RpcClient) { }

  getInfo() {
    return this.rpc.call<any>('getinfo', []);
  }

  getSyncProgress(): Promise<SyncProgress> {
    return this.rpc
      .call<{
        header_height: number;
        filter_header_height: number;
        block_height: number;
        best_peer_height: number;
        connections?: number;
        synced: boolean;
      }>('getsyncprogress', [])
      .then(r => ({
        headerHeight: r.header_height,
        filterHeaderHeight: r.filter_header_height,
        blockHeight: r.block_height,
        bestPeerHeight: r.best_peer_height,
        // The Go handler already reports peer count (btcjson GetSyncProgressResult
        // includes Connections); surface it so the UI can explain a stuck sync.
        connections: r.connections ?? 0,
        synced: r.synced,
      }));
  }

  chainSynced() {
    return this.rpc.call<boolean>('chainsynced', []);
  }

  getAddressesByAccount(account: string = 'default') {
    return this.rpc.call<string[]>('getaddressesbyaccount', [account]);
  }

  getAccountAddress(account: string = 'default') {
    return this.rpc.call<string>('getaccountaddress', [account]);
  }

  importPrivateKey(privateKey: string, label: string = '', rescan: boolean = false) {
    return this.rpc.call<void>('importprivkey', [privateKey, label, rescan]);
  }

  getNewAddress(account: string = 'default') {
    return this.rpc.call<string>('getnewaddress', [account]);
  }

  getBalance(account: string = 'default', minconf: number = 1) {
    return this.rpc.call<number>('getbalance', [account, minconf]);
  }

  getReceivedByAddress(address: string) {
    return this.rpc.call<number>('getreceivedbyaddress', [address]);
  }

  listAllTransactions() {
    return this.rpc.call<any>('listalltransactions', []);
  }

  listTransactions(count: number = 10, from: number = 0) {
    // Passing account gives an error: Transactions are not yet grouped by account
    return this.rpc.call<any>('listtransactions', [undefined, count, from]);
  }

  unlockWallet(passphrase: string, timeout: number = 3600) {
    // The daemon accepts 0 as "unlock until manually locked", which never
    // expires. Cap it so a wallet cannot stay spendable indefinitely.
    const requested = Number.isFinite(timeout) && timeout > 0 ? timeout : 3600;
    const capped = Math.min(requested, MAX_UNLOCK_SECONDS);
    return this.rpc.call<void>('walletpassphrase', [passphrase, capped]);
  }

  lockWallet() {
    return this.rpc.call<void>('walletlock', []);
  }

  changeWalletPassphrase(oldPassphrase: string, newPassphrase: string) {
    return this.rpc.call<void>('walletpassphrasechange', [oldPassphrase, newPassphrase]);
  }

  sendFromDefaultAccount(toAddress: string, amount: number, feeRate: number, minconf: number = 0) {
    const outputs = { [toAddress]: amount };
    // The UI works in PRL per virtual byte, but oyster's sendmany expects
    // FeeRatePerKb (PRL per 1000 bytes), so convert before calling it.
    const feeRatePerKb = feeRate * 1000;
    return this.rpc.call<string>('sendmany', ['default', outputs, feeRatePerKb, minconf]);
  }

  listUnspent(minconf: number = 0, maxconf: number = 9999999) {
    return this.rpc.call<
      Array<{
        txid: string;
        vout: number;
        address: string;
        account: string;
        amount: number;
        confirmations: number;
        spendable: boolean;
      }>
    >('listunspent', [minconf, maxconf]);
  }

  lockUnspent(unlock: boolean, outputs: Array<{txid: string; vout: number}>) {
    return this.rpc.call<boolean>('lockunspent', [unlock, outputs]);
  }

  removeTransaction(txid: string) {
    return this.rpc.call<{ removed: string[] }>('removetransaction', [txid]).then(r => r.removed);
  }

  rebroadcastTransaction(txid: string) {
    return this.rpc.call<{ announced: string[] }>('rebroadcasttransaction', [txid]).then(r => r.announced);
  }

  async validateAddress(address: string) {
    const validationResult = await this.rpc.call<{ isvalid: boolean }>('validateaddress', [address]);
    return { isValid: validationResult.isvalid };
  }
}

export { WalletRpcMethods };
