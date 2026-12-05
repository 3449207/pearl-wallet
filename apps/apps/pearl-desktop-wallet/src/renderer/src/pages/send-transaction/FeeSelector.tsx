import { formatPearlAmount } from '../../lib/crypto';
import { useI18n } from '../../i18n';
import { Zap, Clock, Timer, SlidersHorizontal } from 'lucide-react';

export type FeeLevel = 'fast' | 'medium' | 'slow' | 'custom';

type FeeSelectorProps = {
  feeLevel: FeeLevel;
  isLoadingFees: boolean;
  currentFee: number | string;
  capped?: boolean;
  customFee: string;
  onCustomFeeChange: (value: string) => void;
  onSelect: (level: FeeLevel) => void;
};

export default function FeeSelector({
  feeLevel,
  isLoadingFees,
  currentFee,
  capped = false,
  customFee,
  onCustomFeeChange,
  onSelect,
}: FeeSelectorProps) {
  const { t } = useI18n();
  const presets: Array<{level: Exclude<FeeLevel, 'custom'>; label: string; eta: string; icon: typeof Zap; active: string}> = [
    {level: 'fast', label: t('fee.fast'), eta: t('fee.eta1'), icon: Zap, active: 'border-green-500 bg-green-500/10'},
    {level: 'medium', label: t('fee.medium'), eta: t('fee.eta10'), icon: Clock, active: 'border-blue-500 bg-blue-500/10'},
    {level: 'slow', label: t('fee.slow'), eta: t('fee.eta25'), icon: Timer, active: 'border-orange-500 bg-orange-500/10'},
  ];

  return (
    <div className="space-y-3">
      <label className="text-sm text-gray-600">{t('send.fee')}</label>
      <div className="rounded-lg border border-gray-300 bg-white p-4 shadow-sm">
        <div className="mb-4 grid grid-cols-4 gap-2">
          {presets.map(({level, label, eta, icon: Icon, active}) => (
            <button
              key={level}
              type="button"
              onClick={() => onSelect(level)}
              className={`rounded-lg border p-3 transition-all ${
                feeLevel === level ? active : 'border-gray-300 bg-gray-50 hover:border-gray-400'
              }`}
            >
              <div className="flex flex-col items-center gap-1">
                <Icon
                  className={`h-4 w-4 ${feeLevel === level ? 'text-green-700' : 'text-neutral-500'}`}
                />
                <span
                  className={`text-xs font-medium ${feeLevel === level ? 'text-green-700' : 'text-neutral-700'}`}
                >
                  {label}
                </span>
                <span className="text-xs text-neutral-500">{eta}</span>
              </div>
            </button>
          ))}

          <button
            type="button"
            onClick={() => onSelect('custom')}
            className={`rounded-lg border p-3 transition-all ${
              feeLevel === 'custom'
                ? 'border-purple-500 bg-purple-500/10'
                : 'border-gray-300 bg-gray-50 hover:border-gray-400'
            }`}
          >
            <div className="flex flex-col items-center gap-1">
              <SlidersHorizontal
                className={`h-4 w-4 ${feeLevel === 'custom' ? 'text-purple-700' : 'text-neutral-500'}`}
              />
              <span
                className={`text-xs font-medium ${feeLevel === 'custom' ? 'text-purple-700' : 'text-neutral-700'}`}
              >
                {t('send.custom')}
              </span>
              <span className="text-xs text-neutral-500">PRL / vB</span>
            </div>
          </button>
        </div>

        {feeLevel === 'custom' && (
          <div className="mb-3">
            <input
              type="number"
              inputMode="decimal"
              min={0.00001}
              max={0.01}
              step={0.00001}
              value={customFee}
              onChange={e => onCustomFeeChange(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-neutral-900 focus:outline-none"
              placeholder="0.0001"
              aria-label={t('send.custom')}
            />
            <p className="mt-1 text-xs text-neutral-500">{t('send.customHint')}</p>
          </div>
        )}

        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-600">{t('send.feePerKb')}</span>
          <span className="font-medium text-gray-900">
            {isLoadingFees ? (
              <div className="border-t-brand-green h-4 w-4 animate-spin rounded-full border-2 border-gray-300" />
            ) : (
              `${formatPearlAmount(currentFee)} PRL`
            )}
          </span>
        </div>
        {capped && !isLoadingFees && (
          <p className="mt-2 text-xs text-amber-700">{t('send.feeCapped')}</p>
        )}
      </div>
    </div>
  );
}
