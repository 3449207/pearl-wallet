import { formatPearlAmount } from '../../lib/crypto';
import { useI18n } from '../../i18n';
import KeyValueRow from './KeyValueRow';

type WalletInfoProps = {
  walletName?: string;
  balance?: number;
};

export default function WalletInfo({ walletName, balance }: WalletInfoProps) {
  const { t } = useI18n();
  return (
    <div className="rounded-xl border border-gray-300 bg-white p-4 shadow-sm">
      <div className="space-y-1">
        <KeyValueRow label={t('send.from')} rightContent={walletName} />

        <KeyValueRow label={t('send.balance')} rightContent={`${formatPearlAmount(balance ?? 0)} PRL`} />
      </div>
    </div>
  );
}
