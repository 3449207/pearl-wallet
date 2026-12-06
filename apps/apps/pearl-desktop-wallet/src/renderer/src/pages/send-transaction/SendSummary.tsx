import {formatPearlAmount} from '@/lib/crypto';
import {useI18n} from '../../i18n';

type SendSummaryProps = {
  amount: number;
  fee: number;
};

/**
 * Always-visible total under the send form: what leaves the wallet, what the
 * fee is expected to cost, and the sum. Prevents the "I typed 5 but only 1
 * went out" class of mistakes by making all three numbers explicit.
 */
export default function SendSummary({amount, fee}: SendSummaryProps) {
  const {t} = useI18n();
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const safeFee = Number.isFinite(fee) && fee > 0 ? fee : 0;
  const total = safeAmount + safeFee;

  return (
    <div className="rounded-lg border border-gray-300 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-center justify-between text-sm text-neutral-600">
        <span>{t('send.summaryAmount')}</span>
        <span className="font-mono tabular-nums text-neutral-900">{formatPearlAmount(safeAmount)} PRL</span>
      </div>
      <div className="mt-1 flex items-center justify-between text-sm text-neutral-600">
        <span>{t('send.summaryFee')}</span>
        <span className="font-mono tabular-nums text-neutral-900">{formatPearlAmount(safeFee)} PRL</span>
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-neutral-200 pt-2 text-sm font-semibold text-neutral-900">
        <span>{t('send.summaryTotal')}</span>
        <span className="font-mono tabular-nums">{formatPearlAmount(total)} PRL</span>
      </div>
    </div>
  );
}
