import type {WalletUtxo} from '../../../types/app-bridge';

/**
 * Picks the smallest set of coins whose sum covers the requested amount plus
 * the fee reserve. Returns [] when the wallet cannot cover the request, which
 * lets the caller block the send instead of letting the daemon fund it from a
 * smaller selection.
 */
export function selectCoinsForAmount(
  utxos: WalletUtxo[],
  amount: number,
  feeReserve: number
): WalletUtxo[] {
  if (!Number.isFinite(amount) || amount <= 0) {
    return [];
  }
  const needed = amount + Math.max(0, feeReserve);
  const picked: WalletUtxo[] = [];
  let sum = 0;
  for (const utxo of [...utxos].sort((a, b) => a.amount - b.amount)) {
    if (sum >= needed) break;
    picked.push(utxo);
    sum += utxo.amount;
  }
  return sum >= needed ? picked : [];
}

/** Human-readable name of the amount/fee/selected triple used in errors. */
export function describeSelection(selectedTotal: number, amount: number, feeReserve: number): string {
  return `${selectedTotal} / ${amount} + ${feeReserve}`;
}
