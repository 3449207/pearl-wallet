import { useI18n } from '../../i18n';

type TransactionPreviewProps = {
  amount: string;
  address: string;
  currentFee: number | string;
};

export default function TransactionPreview({ amount, address, currentFee }: TransactionPreviewProps) {
  const { t } = useI18n();
  return (
    <div className="space-y-2 rounded-lg border border-gray-300 bg-white p-4 shadow-sm">
      <div className="text-sm text-neutral-400">{t('preview.title')}</div>
      <div className="flex justify-between">
        <span className="text-neutral-400">{t('preview.amount')}</span>
        <span className="font-medium text-gray-900">{amount} PRL</span>
      </div>
      <div className="flex justify-between">
        <span className="text-neutral-400">{t('preview.to')}</span>
        <span className="font-mono text-sm text-gray-900">
          {address.slice(0, 8)}...{address.slice(-6)}
        </span>
      </div>
      <div className="flex justify-between">
        <span className="text-neutral-400">{t('send.feePerKb')}</span>
        <span className="text-gray-900">
          {typeof currentFee === 'number' ? currentFee : currentFee} PRL
        </span>
      </div>
    </div>
  );
}
