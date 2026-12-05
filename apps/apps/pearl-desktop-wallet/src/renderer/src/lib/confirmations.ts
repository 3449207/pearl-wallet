// A payment is treated as settled once this many blocks have been mined on top of it.
export const CONFIRMATIONS_FOR_FINALITY = 6;

// Mined (coinbase) rewards become spendable only after this many confirmations.
// Every Pearl network uses the same value (node/chaincfg/params.go).
export const COINBASE_MATURITY = 100;

export function confirmationProgress(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.min(count / CONFIRMATIONS_FOR_FINALITY, 1);
}

export function isFinalized(count: number): boolean {
  return Number.isFinite(count) && count >= CONFIRMATIONS_FOR_FINALITY;
}

/** True while a mined reward can not be spent yet. */
export function isImmatureMiningReward(count: number): boolean {
  return Number.isFinite(count) && count < COINBASE_MATURITY;
}
