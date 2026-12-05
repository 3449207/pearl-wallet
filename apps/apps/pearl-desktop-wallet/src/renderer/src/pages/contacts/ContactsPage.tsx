import {useCallback, useEffect, useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {ArrowLeft, BookUser, Pencil, Plus, Trash2} from 'lucide-react';
import type {AddressBookContact} from '../../../../types/address-book';
import {useI18n} from '../../i18n';

type Draft = {name: string; address: string; note: string};

const EMPTY_DRAFT: Draft = {name: '', address: '', note: ''};

function shortAddress(address: string): string {
  return address.length > 24 ? `${address.slice(0, 12)}...${address.slice(-8)}` : address;
}

export default function ContactsPage() {
  const navigate = useNavigate();
  const {t} = useI18n();
  const [contacts, setContacts] = useState<AddressBookContact[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<AddressBookContact | null>(null);
  const [deleting, setDeleting] = useState<AddressBookContact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setContacts(await window.appBridge.wallet.listContacts());
    } catch (err) {
      setError(err instanceof Error ? err.message : t('contacts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setEditing(null);
    setDraft({...EMPTY_DRAFT});
    setError(null);
  }

  function openEdit(contact: AddressBookContact) {
    setEditing(contact);
    setDraft({name: contact.name, address: contact.address, note: contact.note ?? ''});
    setError(null);
  }

  async function save() {
    if (!draft) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await window.appBridge.wallet.saveContact({
        id: editing?.id,
        name: draft.name,
        address: draft.address,
        note: draft.note,
      });
      setDraft(null);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('contacts.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(contact: AddressBookContact) {
    setBusy(true);
    setError(null);
    try {
      await window.appBridge.wallet.removeContact(contact.id);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('contacts.deleteFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full w-full flex-col bg-transparent">
      <div className="flex items-center justify-between border-b border-neutral-200/70 px-8 py-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/wallet')}
            data-back
            className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
            aria-label={t('contacts.back')}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-xl font-semibold text-neutral-900">{t('contacts.title')}</h1>
            <p className="text-sm text-neutral-500">{t('contacts.subtitle')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="bg-brand-green hover:bg-neutral-800 flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white"
        >
          <Plus className="h-4 w-4" />
          {t('contacts.add')}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-8">
        <div className="mx-auto w-full max-w-2xl space-y-4">
          {loading && <p className="text-sm text-neutral-500">{t('contacts.loading')}</p>}

          {!loading && contacts.length === 0 && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-300 bg-white/60 px-6 py-14 text-center">
              <BookUser className="h-8 w-8 text-neutral-400" />
              <p className="text-sm font-medium text-neutral-700">{t('contacts.empty')}</p>
              <p className="max-w-sm text-sm text-neutral-500">{t('contacts.emptyHint')}</p>
            </div>
          )}

          {contacts.map(contact => (
            <div
              key={contact.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-neutral-200 bg-white px-5 py-4 shadow-sm"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold text-neutral-900">{contact.name}</p>
                  {contact.lastUsedAt && (
                    <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-neutral-500">
                      {t('contacts.recent')}
                    </span>
                  )}
                </div>
                <p className="truncate font-mono text-xs text-neutral-500" title={contact.address}>
                  {shortAddress(contact.address)}
                </p>
                {contact.note && <p className="truncate text-xs text-neutral-400">{contact.note}</p>}
              </div>
              <div className="flex flex-shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(contact)}
                  className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800"
                  aria-label={t('contacts.editAria')}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleting(contact)}
                  className="rounded-md p-2 text-neutral-500 hover:bg-red-50 hover:text-red-600"
                  aria-label={t('contacts.deleteAria')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}

          {error && !draft && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
      </div>

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-neutral-900">
              {editing ? t('contacts.edit') : t('contacts.new')}
            </h2>
            <div className="mt-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-500">{t('contacts.name')}</label>
                <input
                  autoFocus
                  value={draft.name}
                  onChange={e => setDraft({...draft, name: e.target.value})}
                  placeholder={t('contacts.namePlaceholder')}
                  className="focus:border-brand-green focus:ring-brand-green/20 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-500">{t('contacts.address')}</label>
                <input
                  value={draft.address}
                  onChange={e => setDraft({...draft, address: e.target.value})}
                  placeholder={t('contacts.addressPlaceholder')}
                  spellCheck={false}
                  className="focus:border-brand-green focus:ring-brand-green/20 w-full rounded-lg border border-neutral-300 px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-neutral-500">{t('contacts.noteOptional')}</label>
                <input
                  value={draft.note}
                  onChange={e => setDraft({...draft, note: e.target.value})}
                  placeholder={t('contacts.notePlaceholder')}
                  className="focus:border-brand-green focus:ring-brand-green/20 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:outline-none focus:ring-2"
                />
              </div>
              {error && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              )}
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setEditing(null);
                  setError(null);
                }}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={busy || !draft.name.trim() || !draft.address.trim()}
                onClick={save}
                className="bg-brand-green hover:bg-neutral-800 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? t('contacts.saving') : t('contacts.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-neutral-900">{t('contacts.deleteTitle')}</h2>
            <p className="mt-2 text-sm text-neutral-600">
              {t('contacts.deleteConfirm', {name: deleting.name})}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(deleting)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? t('contacts.deleting') : t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
