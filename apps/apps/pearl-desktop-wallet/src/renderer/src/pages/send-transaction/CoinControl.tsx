import {formatPearlAmount, shortenAddress} from '../../lib/crypto';
import {useI18n} from '../../i18n';
import type {WalletUtxo} from '../../../../types/app-bridge';

type CoinControlProps = {
  utxos: WalletUtxo[];
  selected: Array<{txid: string; vout: number}>;
  auto?: boolean;
  onToggle: (utxo: WalletUtxo) => void;
  onClear: () => void;
};

function keyOf(utxo: {txid: string; vout: number}): string {
  return `${utxo.txid}:${utxo.vout}`;
}

/**
 * Manual input selection. When at least one coin is checked, the send screen
 * locks every other spendable output for the duration of the send so the
 * daemon can only choose the checked ones.
 */
export default function CoinControl({utxos, selected, auto, onToggle, onClear}: CoinControlProps) {
  const {t} = useI18n();
  const selectedKeys = new Set(selected.map(keyOf));
  const selectedTotal = utxos
    .filter(u => selectedKeys.has(keyOf(u)))
    .reduce((sum, u) => sum + u.amount, 0);
  const allTotal = utxos.reduce((sum, u) => sum + u.amount, 0);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm text-gray-600">{t('send.coinControl')}</label>
        <span className="text-xs text-neutral-500">
          {selected.length > 0
            ? auto
              ? t('send.autoSelected', {count: selected.length, amount: formatPearlAmount(selectedTotal)})
              : t('send.selectedCount', {count: selected.length})
            : t('common.optional')}
        </span>
      </div>
      <div className="rounded-lg border border-gray-300 bg-white p-3 shadow-sm">
        {utxos.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('send.noCoins')}</p>
        ) : (
          <>
            <ul className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {utxos.map(utxo => {
                const isChecked = selectedKeys.has(keyOf(utxo));
                return (
                  <li key={keyOf(utxo)}>
                    <label
                      className={`flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm ${
                        isChecked ? 'bg-neutral-100' : 'hover:bg-neutral-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-neutral-900"
                        checked={isChecked}
                        onChange={() => onToggle(utxo)}
                      />
                      <span className="flex-1 font-medium text-neutral-900">
                        {formatPearlAmount(utxo.amount)} PRL
                      </span>
                      <span className="text-xs text-neutral-500">
                        {utxo.confirmations > 0 ? `${utxo.confirmations} conf` : 'unconfirmed'}
                      </span>
                      <span className="w-24 truncate text-right font-mono text-xs text-neutral-500">
                        {shortenAddress(utxo.address, 8, 6)}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex items-center justify-between border-t border-neutral-200 pt-2 text-xs">
              <span className="text-neutral-600">
                {t('send.selected', {
                  amount: formatPearlAmount(selectedTotal),
                  total: formatPearlAmount(allTotal),
                })}
              </span>
              <button
                type="button"
                onClick={onClear}
                disabled={selected.length === 0}
                className="rounded px-2 py-1 text-neutral-600 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t('send.clear')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
