import {Transaction} from '../../../types/transaction';

export type RawTransaction = {
  txid: string;
  category: string;
  amount: number;
  fee?: number;
  confirmations?: number;
  time: number;
  address?: string;
  account?: string;
  blockhash?: string;
  trusted?: boolean;
  generated?: boolean;
};

export function formatTransaction(tx: RawTransaction): Transaction {
  // 'immature' are coinbase rewards that are not yet spendable; they are still
  // credits to the wallet, so treat them as received rather than sent.
  const isReceived =
    tx.category === 'receive' || tx.category === 'generate' || tx.category === 'immature';

  return {
    txid: tx.txid,
    type: isReceived ? 'received' : 'sent',
    amount: Math.abs(tx.amount),
    fee: tx.fee ? Math.abs(tx.fee) : 0,
    confirmations: tx.confirmations || 0,
    time: tx.time * 1000,
    address: tx.address || '',
    account: tx.account || '',
    blockhash: tx.blockhash || '',
    trusted: tx.trusted || false,
    category: tx.category,
    // oyster's listtransactions omits the `generated` field (see
    // repo/wallet/rpc/jsonrpc/methods.go:800), so derive it from the category.
    generated:
      tx.generated || tx.category === 'generate' || tx.category === 'immature',
  };
}

export function sortNewestFirst(transactions: Transaction[]): Transaction[] {
  return transactions.sort((a: Transaction, b: Transaction) => b.time - a.time);
}

export function formatAndSortTransactions(transactions: any[]): Transaction[] {
  return sortNewestFirst(transactions.map((tx: any) => formatTransaction(tx)));
}
