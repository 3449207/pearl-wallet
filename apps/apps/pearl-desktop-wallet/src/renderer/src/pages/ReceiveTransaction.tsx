import { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useWalletStore } from '../store/walletStore';
import { QrcodeCanvas } from 'react-qrcode-pretty';
import type { WalletAddress } from '../../../types/app-bridge';
import { useI18n } from '../i18n';

export default function ReceiveTransaction() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { walletName } = useWalletStore();
  const [receiveAddress, setReceiveAddress] = useState<string>('');
  const [addresses, setAddresses] = useState<WalletAddress[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeriving, setIsDeriving] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [labelError, setLabelError] = useState<string | null>(null);

  const refreshAddresses = useCallback(async (selectNewest = false) => {
    const [current, list] = await Promise.all([
      window.appBridge.wallet.getReceiveAddress(),
      window.appBridge.wallet.listAddresses(),
    ]);
    setAddresses(list);
    if (selectNewest || !receiveAddress) {
      setReceiveAddress(current);
    }
    return list;
  }, [receiveAddress]);

  const loadInitialAddress = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const list = await refreshAddresses();
      const first = list[0]?.address;
      if (first) {
        setReceiveAddress(first);
      }
    } catch (err) {
      console.error('❌ Exception while loading receive address:', err);
      setErrorMessage(err instanceof Error ? err.message : t('receive.unableLoad'));
    } finally {
      setIsLoading(false);
    }
  }, [refreshAddresses]);

  const handleNewAddress = async () => {
    setIsDeriving(true);
    setErrorMessage(null);
    try {
      const address = await window.appBridge.wallet.getNewAddress();
      setReceiveAddress(address);
      await refreshAddresses();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : t('receive.createFailed'));
    } finally {
      setIsDeriving(false);
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAddress(text);
      setTimeout(() => setCopiedAddress(null), 2000);
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  };

  const startEditing = (address: WalletAddress) => {
    setEditing(address.address);
    setDraftLabel(address.label);
    setLabelError(null);
  };

  const saveLabel = async (address: string) => {
    try {
      await window.appBridge.wallet.setAddressLabel(address, draftLabel);
      setEditing(null);
      await refreshAddresses();
    } catch (err) {
      setLabelError(err instanceof Error ? err.message : t('receive.labelFailed'));
    }
  };

  const shortLabel = (address: string) => `${address.slice(0, 10)}…${address.slice(-6)}`;

  useEffect(() => {
    void loadInitialAddress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex h-full w-full flex-col bg-transparent">
      {/* Header */}
      <div className="flex flex-shrink-0 items-center gap-4 border-b border-gray-200 bg-white/80 p-6 shadow-sm backdrop-blur-sm">
        <button
          data-back
          onClick={() => navigate('/wallet')}
          className="rounded-lg p-2 transition-colors hover:bg-gray-100"
        >
          <ArrowLeft className="h-5 w-5 text-gray-700" />
        </button>
        <h1 className="text-xl font-semibold text-gray-900">{t('receive.title')}</h1>
      </div>

      {/* Content - Scrollable */}
      <div className="flex-1 overflow-y-auto px-8 py-12">
        <div className="mx-auto flex max-w-md flex-col items-center">
          {/* Wallet Info */}
          <div className="mb-8 text-center">
            <h2 className="mb-2 text-2xl font-bold text-gray-900">{t('receive.to', {name: walletName})}</h2>
            <p className="text-gray-600">{t('receive.share')}</p>
          </div>

          {isLoading ? (
            <div className="py-12 text-center text-gray-600">
              <div className="border-brand-green mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-t-transparent" />
              <p>{t('receive.loading')}</p>
            </div>
          ) : errorMessage && !receiveAddress ? (
            <div className="w-full max-w-sm rounded-xl border border-red-200 bg-red-50 p-6 text-center">
              <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-red-600" />
              <p className="mb-1 text-base font-semibold text-red-900">
                {t('receive.unableLoad')}
              </p>
              <p className="mb-4 break-words text-sm text-red-800">{errorMessage}</p>
              <p className="mb-4 text-xs text-red-700">{t('receive.errorHint')}</p>
              <button
                type="button"
                onClick={() => void loadInitialAddress()}
                className="rounded-md bg-red-600 px-4 py-1.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500/40"
              >
                {t('receive.retry')}
              </button>
            </div>
          ) : (
            <>
              <QrcodeCanvas
                value={receiveAddress}
                size={200}
                padding={10}
                margin={10}
                bgColor="#ffffff"
                bgRounded
                level="M"
                variant="fluid"
                divider
              />

              {/* Address Display */}
              <div className="mt-4 w-full rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <div className="mb-2 text-sm text-gray-600">{t('receive.yourAddress')}</div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="break-all font-mono text-sm text-gray-900">
                      {receiveAddress}
                    </div>
                  </div>
                  <button
                    onClick={() => copyToClipboard(receiveAddress)}
                    className="flex-shrink-0 rounded-lg p-2 transition-colors hover:bg-gray-100"
                  >
                    {copiedAddress === receiveAddress ? (
                      <CheckCircle2 className="text-brand-green h-5 w-5" />
                    ) : (
                      <Copy className="h-5 w-5 text-gray-600" />
                    )}
                  </button>
                </div>
              </div>

              {/* Derive a fresh address on demand; the default stays reused so
                  supporters can top up the same address repeatedly. */}
              <div className="mt-3 flex w-full items-center justify-between gap-3">
                <p className="text-xs text-gray-500">{t('receive.keepUsing')}</p>
                <button
                  type="button"
                  onClick={() => void handleNewAddress()}
                  disabled={isDeriving}
                  className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isDeriving ? t('receive.creating') : t('receive.newAddress')}
                </button>
              </div>

              {/* Previous addresses with editable labels */}
              {addresses.length > 0 && (
                <div className="mt-6 w-full">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-sm font-medium text-gray-900">{t('receive.addresses')}</h3>
                    <span className="text-xs text-gray-500">{addresses.length}</span>
                  </div>
                  <div className="space-y-2">
                    {addresses.map(entry => (
                      <div
                        key={entry.address}
                        className={`rounded-lg border bg-white p-3 text-left shadow-sm ${
                          entry.address === receiveAddress
                            ? 'border-brand-green/50'
                            : 'border-gray-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setReceiveAddress(entry.address)}
                            className="min-w-0 flex-1 text-left"
                            title={entry.address}
                          >
                            <div className="flex items-center gap-2">
                              {editing === entry.address ? (
                                <input
                                  autoFocus
                                  value={draftLabel}
                                  onChange={event => setDraftLabel(event.target.value)}
                                  onKeyDown={event => {
                                    if (event.key === 'Enter') void saveLabel(entry.address);
                                    if (event.key === 'Escape') setEditing(null);
                                  }}
                                  placeholder={t('receive.labelPlaceholder')}
                                  className="w-full rounded border border-gray-300 px-2 py-1 text-xs text-gray-900"
                                />
                              ) : (
                                <span className="truncate text-xs font-medium text-gray-900">
                                  {entry.label || shortLabel(entry.address)}
                                </span>
                              )}
                              {entry.used && (
                                <span className="flex-shrink-0 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-800">
                                  {t('receive.receivedBadge')}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[11px] text-gray-500">
                              {entry.address}
                            </div>
                          </button>
                          <div className="flex flex-shrink-0 items-center gap-1">
                            {editing === entry.address ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void saveLabel(entry.address)}
                                  className="rounded p-1 text-green-700 hover:bg-green-50"
                                  title={t('receive.saveLabel')}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditing(null)}
                                  className="rounded p-1 text-gray-500 hover:bg-gray-100"
                                  title={t('common.cancel')}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditing(entry)}
                                className="rounded p-1 text-gray-500 hover:bg-gray-100"
                                title={t('receive.editLabel')}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => copyToClipboard(entry.address)}
                              className="rounded p-1 text-gray-500 hover:bg-gray-100"
                              title={t('receive.copyAddress')}
                            >
                              {copiedAddress === entry.address ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {labelError && <p className="mt-2 text-xs text-red-600">{labelError}</p>}
                </div>
              )}

              {/* Instructions */}
              <div className="border-brand-summer-sky/30 bg-brand-summer-sky/10 mt-4 rounded-lg border p-4">
                <div className="text-sm">
                  <p className="mb-2 font-medium text-gray-900">{t('receive.howTo')}</p>
                  <ul className="space-y-1 text-gray-700">
                    <li>• {t('receive.howToShare')}</li>
                    <li>• {t('receive.howToScan')}</li>
                    <li>• {t('receive.howToActivity')}</li>
                    <li>• {t('receive.howToConfirm')}</li>
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
