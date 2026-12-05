/** Wallet-wide policy constants shared by the manager, the RPC layer and the UI. */

/** Minimum passphrase length enforced by the wallet UI and the manager. */
export const MIN_WALLET_PASSWORD_LENGTH = 8;

/** Upper bound for how long an unlocked wallet stays spendable (8 hours). */
export const MAX_UNLOCK_SECONDS = 8 * 60 * 60;

export function assertWalletPassword(password: string | undefined): string {
  const trimmed = (password ?? '').trim();
  if (!trimmed) {
    throw new Error('A wallet passphrase is required to create or import a wallet.');
  }
  if (trimmed.length < MIN_WALLET_PASSWORD_LENGTH) {
    throw new Error(
      `The wallet passphrase must be at least ${MIN_WALLET_PASSWORD_LENGTH} characters long.`
    );
  }
  return trimmed;
}
