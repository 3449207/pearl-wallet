import { RpcClient, RpcConfig } from '../rpc-client.ts';
import { formatAndSortTransactions, formatTransaction, sortNewestFirst } from './transaction-formatter.ts';
import { WalletRpcMethods } from './wallet-rpc-methods.ts';
import { Transaction } from '../../../types/transaction.ts';

const RECENT_PAGE_SIZE = 20;

// THIS IS A HACK TO REMOVE THE SENT TRANSACTIONS WITH NO FEE AND TO HIDE ACTIVITIES THAT WAS CREATED
// BY CURRENT WALLET (TO HIDE USED UTXOS THAT WASNT SPENT TOTALLY)
function isShown({ type, fee }: Transaction) {
  return !(type === 'sent' && fee === 0);
}

class WalletService extends WalletRpcMethods {
  constructor(config: RpcConfig) {
    super(
      new RpcClient({
        rpcHost: config.rpcHost,
        rpcPort: config.rpcPort,
        rpcUser: config.rpcUser,
        rpcPassword: config.rpcPassword,
      })
    );
  }

  override async listAllTransactions() {
    const transactions = await super.listAllTransactions();
    return formatAndSortTransactions(transactions);
  }

  override async listTransactions(count: number = 10, from: number = 0) {
    // Activity pages by slicing one time-sorted list of shown rows; only the whole history keeps that order stable
    // from page to page.
    const allTransactions = await this.listAllTransactions();
    return allTransactions.filter(isShown).slice(from, from + count);
  }

  // The dashboard polls this, so it reads history newest first a page at a time rather than listing all of it.
  // Unmined transactions come first in no time order and the filter can hide whole pages (a miner's immature
  // coinbases), so read on until count shown rows are mined; every row after those is older.
  async listRecentTransactions(count: number) {
    const shown: Transaction[] = [];
    let shownMined = 0;
    for (let from = 0; shownMined < count; from += RECENT_PAGE_SIZE) {
      const page = await super.listTransactions(RECENT_PAGE_SIZE, from);
      if (page.length === 0) break;
      const rows: Transaction[] = page.map(formatTransaction).filter(isShown);
      shown.push(...rows);
      shownMined += rows.filter(tx => tx.blockhash).length;
    }
    return sortNewestFirst(shown).slice(0, count);
  }

  /**
   * Spend from selected outputs only. The daemon's sendmany has no input
   * selection parameter, so the wallet locks every other spendable output for
   * the duration of the send; lockunspent state is in-memory and never
   * persisted, and the finally block always unlocks again.
   */
  async sendFromDefaultAccountWithCoins(
    toAddress: string,
    amount: number,
    feeRate: number,
    selectedUtxos: Array<{txid: string; vout: number}>,
  ) {
    if (selectedUtxos.length === 0) {
      return super.sendFromDefaultAccount(toAddress, amount, feeRate, 0);
    }
    const key = (u: {txid: string; vout: number}) => `${u.txid}:${u.vout}`;
    const wanted = new Set(selectedUtxos.map(key));
    const all = await super.listUnspent(0);
    const toLock = all.filter(u => u.spendable && !wanted.has(key(u))).map(({txid, vout}) => ({txid, vout}));
    if (toLock.length > 0) {
      await super.lockUnspent(false, toLock);
    }
    try {
      return await super.sendFromDefaultAccount(toAddress, amount, feeRate, 0);
    } finally {
      if (toLock.length > 0) {
        try {
          await super.lockUnspent(true, toLock);
        } catch {
          // Locks are volatile; a restart also clears them.
        }
      }
    }
  }
}

export { WalletService };
