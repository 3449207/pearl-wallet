import { AlertCircle, BookUser } from 'lucide-react';
import type { AddressBookContact } from '../../../../types/address-book';
import { useI18n } from '../../i18n';

type AddressInputProps = {
  address: string;
  onChange: (value: string) => void;
  error?: string | null;
  onBlur?: () => void;
  contacts?: AddressBookContact[];
  onSelectContact?: (contact: AddressBookContact) => void;
  onManageContacts?: () => void;
};

export default function AddressInput({
  address,
  onChange,
  error,
  onBlur,
  contacts,
  onSelectContact,
  onManageContacts,
}: AddressInputProps) {
  const { t } = useI18n();
  const installed = !!onSelectContact && !!onManageContacts;
  const suggestions = (contacts ?? [])
    .filter(c => c.address !== address.trim())
    .slice(0, 4);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-sm text-neutral-400">{t('send.recipient')}</label>
        {installed && (
          <button
            type="button"
            onClick={onManageContacts}
            className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800"
          >
            <BookUser className="h-3.5 w-3.5" />
            {t('send.addressBook')}
          </button>
        )}
      </div>
      <input
        type="text"
        value={address}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={t('send.recipient')}
        spellCheck={false}
        className="focus:border-brand-green focus:ring-brand-green/20 w-full rounded-lg border border-gray-300 bg-white px-4 py-3 font-mono text-sm text-gray-900 placeholder-gray-400 shadow-sm focus:outline-none focus:ring-2"
      />
      {installed && suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-neutral-400">{t('send.saved')}</span>
          {suggestions.map(contact => (
            <button
              key={contact.id}
              type="button"
              onClick={() => onSelectContact?.(contact)}
              className="text-brand-green rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-xs font-medium hover:border-neutral-300 hover:bg-neutral-50"
              title={contact.address}
            >
              {contact.name}
            </button>
          ))}
        </div>
      )}
      {error && (
        <div className="mt-1 flex items-center gap-1 rounded border border-red-700/30 px-2 py-1 text-xs text-red-400">
          <AlertCircle className="h-3 w-3 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
