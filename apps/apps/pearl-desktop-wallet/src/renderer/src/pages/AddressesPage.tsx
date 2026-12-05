import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Pencil, Plus, Users, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { shortenAddress } from '../lib/crypto';
import type { AddressBookContact, WalletAddress } from '../../../types/app-bridge';

export default function AddressesPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [addresses, setAddresses] = useState<WalletAddress[]>([]);
  const [contacts, setContacts] = useState<AddressBookContact[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [addressList, contactList] = await Promise.all([
        window.appBridge.wallet.listAddresses(),
        window.appBridge.wallet.listContacts(),
      ]);
      setAddresses(addressList);
      setContacts(contactList);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const copy = async (address: string) => {
    await navigator.clipboard.writeText(address);
    setCopied(address);
    setTimeout(() => setCopied(null), 1500);
  };

  const beginEdit = (address: WalletAddress) => {
    setEditing(address.address);
    setDraft(address.label ?? '');
    setError(null);
  };

  const saveLabel = async (address: string) => {
    setSaving(true);
    setError(null);
    try {
      await window.appBridge.wallet.setAddressLabel(address, draft.trim());
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const newAddress = async () => {
    setSaving(true);
    try {
      await window.appBridge.wallet.getNewAddress();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] px-8 py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t('addresses.title')}</h1>
          <p className="mt-0.5 text-xs text-neutral-500">{t('addresses.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={newAddress}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('addresses.newAddress')}
        </button>
      </header>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-neutral-200/80 bg-white">
        <div className="border-b border-neutral-100 px-6 py-4">
          <h2 className="text-sm font-semibold">{t('addresses.mine')}</h2>
          <p className="mt-0.5 text-xs text-neutral-500">{t('addresses.mineHint')}</p>
        </div>

        {addresses.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-neutral-500">{t('addresses.empty')}</div>
        ) : (
          <ul>
            {addresses.map(address => (
              <li
                key={address.address}
                className="flex items-center justify-between gap-4 border-t border-neutral-100 px-6 py-3 first:border-t-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-[13px] text-neutral-800" title={address.address}>
                      {shortenAddress(address.address, 14, 10)}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        address.used ? 'bg-green-100 text-green-800' : 'bg-neutral-100 text-neutral-600'
                      }`}
                    >
                      {address.used ? t('addresses.used') : t('addresses.unused')}
                    </span>
                  </div>

                  {editing === address.address ? (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <input
                        value={draft}
                        onChange={event => setDraft(event.target.value)}
                        onKeyDown={event => {
                          if (event.key === 'Enter') saveLabel(address.address);
                          if (event.key === 'Escape') setEditing(null);
                        }}
                        autoFocus
                        placeholder={t('addresses.labelPlaceholder')}
                        className="w-56 rounded-md border border-neutral-300 px-2 py-1 text-xs focus:border-neutral-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => saveLabel(address.address)}
                        disabled={saving}
                        className="rounded-md p-1 text-neutral-600 hover:bg-neutral-100"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="rounded-md p-1 text-neutral-600 hover:bg-neutral-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500">
                      <span>{address.label || t('addresses.noLabel')}</span>
                      {typeof address.received === 'number' && address.received > 0 && (
                        <span>
                          {t('addresses.receivedCount', {count: address.received})}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => beginEdit(address)}
                    className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                    title={t('addresses.editLabel')}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => copy(address.address)}
                    className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                    title={t('addresses.copy')}
                  >
                    {copied === address.address ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-2xl border border-neutral-200/80 bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4 text-neutral-500" />
              {t('addresses.contacts')}
            </h2>
            <p className="mt-1 text-xs text-neutral-500">
              {t('addresses.contactsCount', {count: contacts.length})}
            </p>
            {contacts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {contacts.slice(0, 8).map(contact => (
                  <span
                    key={contact.id}
                    className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs text-neutral-700"
                  >
                    {contact.name}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => navigate('/contacts')}
            className="flex-shrink-0 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            {t('addresses.openContacts')}
          </button>
        </div>
      </section>
    </div>
  );
}
