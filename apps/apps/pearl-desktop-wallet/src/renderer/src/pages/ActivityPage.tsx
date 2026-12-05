import {ArrowLeft, ArrowUpRight, ArrowDownLeft, Copy, Check, Loader2, X, Download, Pencil, Search} from 'lucide-react';
import {Transaction} from '../../../types/transaction';
import {usePagination} from '../hooks/usePagination';
import {useWalletStore} from '../store/walletStore';
import {Button} from '@/components/ui/button';
import {getErrorMessage} from '@/lib/utils';
import {useEffect, useMemo, useState} from 'react';
import {useI18n} from '../i18n';
import type {Language} from '../lib/prefs';
import {
  CONFIRMATIONS_FOR_FINALITY,
  COINBASE_MATURITY,
  confirmationProgress,
  isFinalized,
  isImmatureMiningReward,
} from '../lib/confirmations';
import {shortenAddress} from '../lib/crypto';

interface ActivityPageProps {
  onBack: () => void;
}

interface TxMeta {
  note?: string;
  tags?: string[];
}

const formatTimeAgo = (timestamp: number, language: Language): string => {
  const diff = Date.now() - timestamp;
  const minutes = Math.max(0, Math.floor(diff / (1000 * 60)));
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const rtf = new Intl.RelativeTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {numeric: 'auto'});

  if (minutes < 60) return rtf.format(-minutes, 'minute');
  if (hours < 24) return rtf.format(-hours, 'hour');
  return rtf.format(-days, 'day');
};

const formatFullDate = (timestamp: number): string => {
  return new Date(timestamp).toLocaleString();
};

const truncateTxId = (txid: string): string => {
  if (txid.length <= 16) return txid;
  return `${txid.slice(0, 8)}...${txid.slice(-8)}`;
};

const csvCell = (value: string | number): string => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

type PendingAction = 'rebroadcast' | 'remove';

interface PendingNotice {
  txid: string;
  tone: 'success' | 'warning';
  message: string;
}

interface EditDraft {
  txid: string;
  note: string;
  tags: string;
}

export default function ActivityPage({onBack}: ActivityPageProps) {
  const {t, language} = useI18n();
  const {activities, loading, hasMore, loadMore, reload} = usePagination({
    pageSize: 10,
  });
  const {syncWalletData} = useWalletStore();
  const blockHeight = useWalletStore(state => state.blockHeight);
  const [copiedTxId, setCopiedTxId] = useState<string | null>(null);
  const [busy, setBusy] = useState<{txid: string; action: PendingAction} | null>(null);
  const [notice, setNotice] = useState<PendingNotice | null>(null);
  const [detail, setDetail] = useState<Transaction | null>(null);
  const [meta, setMeta] = useState<Record<string, TxMeta>>({});
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [groupByAddress, setGroupByAddress] = useState(true);
  const [copiedAddress, setCopiedAddress] = useState<string | null>(null);
  const [addressLabels, setAddressLabels] = useState<Record<string, string>>({});
  const [contactInfo, setContactInfo] = useState<Record<string, {name: string; note?: string}>>({});

  useEffect(() => {
    void (async () => {
      try {
        const list = await window.appBridge.wallet.listAddresses();
        const labels: Record<string, string> = {};
        list.forEach(item => {
          if (item.label) labels[item.address] = item.label;
        });
        setAddressLabels(labels);
      } catch (err) {
        console.error('Failed to load address labels:', err);
      }
      try {
        const contacts = await window.appBridge.wallet.listContacts();
        const info: Record<string, {name: string; note?: string}> = {};
        contacts.forEach(contact => {
          info[contact.address] = {name: contact.name, note: contact.note};
        });
        setContactInfo(info);
      } catch (err) {
        console.error('Failed to load contacts:', err);
      }
    })();
  }, []);

  // A group is human-readable only when it carries the name the user gave it, so
  // check both address labels (own addresses) and address-book contacts (recipients).
  const displayName = (address: string): string | null =>
    addressLabels[address] ?? contactInfo[address]?.name ?? null;

  const displayNote = (address: string): string | null =>
    addressLabels[address] ? null : (contactInfo[address]?.note ?? null);

  const formatAmount = (value: number) => String(Number(value.toFixed(8)));

  const handleCopyAddress = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddress(address);
      setTimeout(() => setCopiedAddress(null), 1200);
    } catch (err) {
      console.error('Failed to copy address:', err);
    }
  };

  const loadMeta = async () => {
    try {
      setMeta(await window.appBridge.wallet.listTxMeta());
    } catch (err) {
      console.error('Failed to load transaction metadata:', err);
    }
  };

  useEffect(() => {
    void loadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Confirmations only move forward when a block lands, so refresh the rows we
  // already loaded whenever the wallet height changes (no polling of its own).
  useEffect(() => {
    if (blockHeight > 0) {
      void reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockHeight]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    Object.values(meta).forEach(entry => entry.tags?.forEach(tag => tags.add(tag)));
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
  }, [meta]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return activities.filter(activity => {
      const entry = meta[activity.txid];
      if (activeTag && !entry?.tags?.includes(activeTag)) return false;
      if (!needle) return true;
      return (
        activity.txid.toLowerCase().includes(needle) ||
        activity.address.toLowerCase().includes(needle) ||
        (entry?.note ?? '').toLowerCase().includes(needle) ||
        (entry?.tags ?? []).some(tag => tag.toLowerCase().includes(needle))
      );
    });
  }, [activities, meta, query, activeTag]);

  const addressGroups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    visible.forEach(activity => {
      const list = map.get(activity.address);
      if (list) list.push(activity);
      else map.set(activity.address, [activity]);
    });
    return Array.from(map.entries())
      .map(([address, txs]) => {
        const received = txs.filter(tx => tx.type === 'received');
        const sent = txs.filter(tx => tx.type === 'sent');
        return {
          address,
          txs,
          received,
          sent,
          receivedTotal: received.reduce((sum, tx) => sum + tx.amount, 0),
          sentTotal: sent.reduce((sum, tx) => sum + tx.amount, 0),
          latest: Math.max(...txs.map(tx => tx.time)),
        };
      })
      .sort((a, b) => b.latest - a.latest);
  }, [visible]);

  const openDetail = (activity: Transaction) => {
    setDetail(activity);
    setSaved(false);
    const entry = meta[activity.txid];
    setDraft({
      txid: activity.txid,
      note: entry?.note ?? '',
      tags: (entry?.tags ?? []).join(', '),
    });
  };

  const saveDraft = async () => {
    if (!draft) return;
    try {
      const tags = draft.tags
        .split(',')
        .map(tag => tag.trim())
        .filter(tag => tag.length > 0);
      await window.appBridge.wallet.setTxNote(draft.txid, draft.note);
      await window.appBridge.wallet.setTxTags(draft.txid, tags);
      setSaved(true);
      await loadMeta();
    } catch (err) {
      console.error('Failed to save transaction metadata:', err);
    }
  };

  const exportCsv = async () => {
    const rows = visible.map(activity => {
      const entry = meta[activity.txid];
      return [
        activity.txid,
        activity.type,
        activity.amount,
        activity.fee,
        activity.confirmations,
        new Date(activity.time).toISOString(),
        activity.address,
        entry?.note ?? '',
        (entry?.tags ?? []).join(';'),
      ]
        .map(csvCell)
        .join(',');
    });
    const csv = ['Transaction ID,Type,Amount (PRL),Fee (PRL),Confirmations,Time,Address,Note,Tags', ...rows].join('\n');
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      const path = await window.appBridge.wallet.exportTransactionsCsv(
        csv,
        `pearl-transactions-${stamp}.csv`,
      );
      if (path) setNotice({txid: '', tone: 'success', message: t('activity.exported', {path})});
    } catch (err) {
      console.error('Failed to export transactions:', err);
    }
  };

  // run resolves to the success notice, or null for none. Errors go to a dialog because the reload below can drop their
  // row, e.g. when a conflicting spend confirmed in the meantime.
  const runPendingAction = async (txid: string, action: PendingAction, run: () => Promise<string | null>) => {
    setBusy({txid, action});
    setNotice(null);
    try {
      const message = await run();
      if (message) setNotice({txid, tone: 'success', message});
    } catch (err) {
      const message = getErrorMessage(err);
      void window.appBridge.window.showMessageBox({
        type: 'error',
        title: action === 'rebroadcast' ? t('activity.rebroadcastFailed') : t('activity.removeFailed'),
        message,
        buttons: [t('common.ok')],
      });
    } finally {
      setBusy(null);
      await Promise.all([reload(), syncWalletData()]);
      await loadMeta();
    }
  };

  const handleRebroadcast = (txid: string) =>
    runPendingAction(txid, 'rebroadcast', async () => {
      const announced = await window.appBridge.wallet.rebroadcastTransaction(txid);
      const ancestors = announced.length - 1;
      return ancestors > 0
        ? t('activity.rebroadcastOkAncestors', {count: ancestors})
        : t('activity.rebroadcastOk');
    });

  const handleRemove = async (txid: string) => {
    const {response} = await window.appBridge.window.showMessageBox({
      type: 'warning',
      title: t('activity.removeTitle'),
      message: t('activity.removeMessage'),
      detail: t('activity.removeWarning'),
      buttons: [t('common.cancel'), t('activity.remove')],
      defaultId: 0,
      cancelId: 0,
    });
    if (response !== 1) return;

    await runPendingAction(txid, 'remove', async () => {
      await window.appBridge.wallet.removeTransaction(txid);
      return null;
    });
  };

  const handleCopyTxId = async (txid: string) => {
    try {
      await navigator.clipboard.writeText(txid);
      setCopiedTxId(txid);
      setTimeout(() => setCopiedTxId(null), 2000);
    } catch (err) {
      console.error('Failed to copy transaction ID:', err);
    }
  };

  const renderCard = (activity: Transaction, index: number) => {
    const entry = meta[activity.txid];
    return (
                <div
                  key={`${activity.type}_${activity.txid}_${index}`}
                  className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm transition-all hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100">
                        {activity.type === 'received' ? (
                          <ArrowDownLeft className="text-brand-green h-6 w-6" />
                        ) : (
                          <ArrowUpRight className="h-6 w-6 text-red-500" />
                        )}
                      </div>
                      <div>
                        <div className="text-lg font-medium text-gray-900">
                          {activity.type === 'received' ? t('activity.received') : t('activity.sent')}
                        </div>
                        <div className="text-sm text-gray-600">
                          {formatTimeAgo(activity.time, language)} • {formatFullDate(activity.time)}
                        </div>
                        <div className="mt-1 text-xs text-gray-600">
                          {displayName(activity.address) && (
                            <span className="mr-1 font-medium text-gray-800">{displayName(activity.address)} ·</span>
                          )}
                          <span className="font-mono">{shortenAddress(activity.address)}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-xs text-gray-500">{truncateTxId(activity.txid)}</span>
                          <button
                            onClick={() => handleCopyTxId(activity.txid)}
                            className="rounded p-1 transition-colors hover:bg-gray-100"
                            title={t('activity.copyTxid')}
                          >
                            {copiedTxId === activity.txid ? (
                              <Check className="text-brand-green h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3 text-gray-400" />
                            )}
                          </button>
                          <button
                            onClick={() => openDetail(activity)}
                            className="rounded p-1 transition-colors hover:bg-gray-100"
                            title={t('activity.edit')}
                          >
                            <Pencil className="h-3 w-3 text-gray-400" />
                          </button>
                        </div>
                        {entry?.note && <div className="mt-1 text-sm italic text-gray-600">{entry.note}</div>}
                        {entry?.tags && entry.tags.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {entry.tags.map(tag => (
                              <span
                                key={tag}
                                className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`text-lg font-bold ${
                          activity.type === 'received' ? 'text-green-700' : 'text-red-500'
                        }`}
                      >
                        {activity.type === 'received' ? '+' : '-'}
                        {activity.amount} PRL
                      </div>
                      <div className="mt-1">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                            activity.generated
                              ? isImmatureMiningReward(activity.confirmations)
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-green-100 text-green-800'
                              : activity.confirmations === 0
                                ? 'bg-amber-100 text-amber-800'
                                : isFinalized(activity.confirmations)
                                  ? 'bg-green-100 text-green-800'
                                  : 'bg-gray-100 text-gray-700'
                          }`}
                          title={
                            activity.generated
                              ? t('activity.matureHint', {total: COINBASE_MATURITY})
                              : t('activity.finalityHint', {total: CONFIRMATIONS_FOR_FINALITY})
                          }
                        >
                          {activity.generated
                            ? isImmatureMiningReward(activity.confirmations)
                              ? t('activity.immature', {
                                  count: activity.confirmations,
                                  total: COINBASE_MATURITY,
                                })
                              : t('activity.mature')
                            : activity.confirmations === 0
                              ? t('activity.pending')
                              : isFinalized(activity.confirmations)
                                ? t('activity.final')
                                : t('activity.ofTotal', {
                                    count: activity.confirmations,
                                    total: CONFIRMATIONS_FOR_FINALITY,
                                  })}
                        </span>
                      </div>
                      {activity.fee > 0 && (
                        <div className="text-xs text-gray-500">
                          {t('activity.fee')}: {activity.fee.toFixed(8)} PRL
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => openDetail(activity)}
                        className="mt-1 text-xs font-medium text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline"
                      >
                        {t('activity.details')}
                      </button>
                    </div>
                  </div>
                  {activity.confirmations === 0 && activity.type === 'sent' && (
                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-gray-100 pt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        title={t('activity.pendingHint')}
                        onClick={() => handleRebroadcast(activity.txid)}
                      >
                        {busy?.txid === activity.txid && busy.action === 'rebroadcast' ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          t('activity.rebroadcast')
                        )}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        className="text-red-600 hover:text-red-700"
                        onClick={() => handleRemove(activity.txid)}
                      >
                        {busy?.txid === activity.txid && busy.action === 'remove' ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          t('activity.remove')
                        )}
                      </Button>
                    </div>
                  )}
                  {notice?.txid === activity.txid && (
                    <div
                      className={`mt-2 rounded-md px-3 py-2 text-xs ${
                        notice.tone === 'success' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {notice.message}
                    </div>
                  )}
                </div>
    );
  };

  return (
    <div className="flex h-screen w-full flex-col bg-transparent">
      {/* Header */}
      <div
        className={
          'flex flex-shrink-0 items-center gap-4 border-b border-gray-200 bg-white/80 p-6 ' +
          'shadow-sm backdrop-blur-sm'
        }
      >
        <button data-back onClick={onBack} className="rounded-lg p-2 transition-colors hover:bg-gray-100">
          <ArrowLeft className="h-5 w-5 text-gray-700" />
        </button>
        <h1 className="text-2xl font-semibold text-gray-900">{t('activity.title')}</h1>
        <div className="ml-auto flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder={t('activity.searchPlaceholder')}
              className="w-64 rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/10"
            />
          </div>
          <div className="flex items-center rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setGroupByAddress(false)}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                groupByAddress ? 'text-gray-500 hover:text-gray-800' : 'bg-gray-900 text-white'
              }`}
            >
              {t('activity.viewAll')}
            </button>
            <button
              type="button"
              onClick={() => setGroupByAddress(true)}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                groupByAddress ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {t('activity.viewByAddress')}
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={visible.length === 0}>
            <Download className="mr-2 h-4 w-4" />
            {t('activity.export')}
          </Button>
        </div>
      </div>

      {/* Content - Scrollable */}
      <div className="flex-1 overflow-y-auto p-6">
        {allTags.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveTag(null)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                activeTag === null ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {t('activity.filterAll')}
            </button>
            {allTags.map(tag => (
              <button
                key={tag}
                onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  activeTag === tag ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        )}

        {loading && activities.length === 0 ? (
          <div className="py-12 text-center text-gray-500">
            <p>{t('activity.loading')}</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="py-12 text-center text-gray-500">
            <p>{activities.length === 0 ? t('activity.empty') : t('activity.noMatches')}</p>
          </div>
        ) : (
          /* Activity List - Scrollable */
          <div className="space-y-4">
            {groupByAddress ? (
              <div className="space-y-6">
                {addressGroups.map(group => (
                  <div key={group.address} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-1 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-gray-900">
                          {displayName(group.address) ?? shortenAddress(group.address)}
                        </span>
                        {displayName(group.address) && (
                          <span className="text-xs text-gray-500">{shortenAddress(group.address)}</span>
                        )}
                        {displayNote(group.address) && (
                          <span className="text-xs text-gray-500">· {displayNote(group.address)}</span>
                        )}
                        <button
                          onClick={() => handleCopyAddress(group.address)}
                          className="rounded p-1 transition-colors hover:bg-gray-200/60"
                          title={t('activity.copyAddress')}
                        >
                          {copiedAddress === group.address ? (
                            <Check className="text-brand-green h-3 w-3" />
                          ) : (
                            <Copy className="h-3 w-3 text-gray-400" />
                          )}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {group.received.length > 0 && (
                          <span className="rounded-full bg-green-100 px-2 py-0.5 font-medium text-green-800">
                            {t('activity.groupIn', {count: group.received.length, amount: formatAmount(group.receivedTotal)})}
                          </span>
                        )}
                        {group.sent.length > 0 && (
                          <span className="rounded-full bg-gray-200 px-2 py-0.5 font-medium text-gray-700">
                            {t('activity.groupOut', {count: group.sent.length, amount: formatAmount(group.sentTotal)})}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="space-y-4">{group.txs.map(renderCard)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4">{visible.map(renderCard)}</div>
            )}

            {notice?.txid === '' && (
              <div className="rounded-md bg-green-50 px-3 py-2 text-xs text-green-800">{notice.message}</div>
            )}

            {loading && activities.length > 0 && (
              <div className="py-2 text-center text-sm text-gray-500">{t('activity.loadingMore')}</div>
            )}

            {!hasMore && activities.length > 0 && (
              <div className="py-2 text-center text-xs text-gray-400">{t('activity.noMore')}</div>
            )}

            {hasMore ? (
              <div className="flex justify-center pt-2">
                <Button
                  onClick={loadMore}
                  disabled={loading}
                  className="bg-brand-green hover:bg-brand-green/90 px-6 text-white"
                >
                  {loading ? t('common.loading') : t('activity.loadMore')}
                </Button>
              </div>
            ) : null}

            {/* Total count indicator */}
            <div className="mt-6 border-t border-gray-200 py-4 text-center text-sm text-gray-500">
              {t('activity.loadedCount', {count: activities.length})}
            </div>
          </div>
        )}
      </div>

      {/* Transaction details: the row is compact on purpose; this modal shows
          every field the RPC returns without cluttering the list. */}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDetail(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
            onClick={event => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">{t('activity.detailsTitle')}</h2>
                <p className="text-xs uppercase tracking-wide text-gray-500">
                  {detail.type === 'received' ? t('activity.received') : t('activity.sent')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded p-1 text-gray-500 hover:bg-gray-100"
                title={t('common.close')}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-gray-500">{t('activity.txid')}</dt>
                <dd className="break-all font-mono text-xs text-gray-900">{detail.txid}</dd>
              </div>
              <div>
                <dt className="text-gray-500">{t('activity.address')}</dt>
                <dd className="break-all font-mono text-xs text-gray-900">{detail.address}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">{t('activity.amount')}</dt>
                <dd className="font-medium text-gray-900">
                  {detail.type === 'received' ? '+' : '-'}
                  {detail.amount} PRL
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">{t('activity.fee')}</dt>
                <dd className="text-gray-900">{detail.fee.toFixed(8)} PRL</dd>
              </div>
              <div>
                <div className="flex justify-between">
                  <dt className="text-gray-500">{t('activity.confirmationsLabel')}</dt>
                  <dd className="font-medium text-gray-900">
                    {detail.generated
                      ? isImmatureMiningReward(detail.confirmations)
                        ? `${detail.confirmations} / ${COINBASE_MATURITY}`
                        : t('activity.mature')
                      : detail.confirmations === 0
                        ? t('activity.pending')
                        : `${Math.min(detail.confirmations, CONFIRMATIONS_FOR_FINALITY)} / ${CONFIRMATIONS_FOR_FINALITY}`}
                  </dd>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                  <div
                    className={`h-full rounded-full ${
                      detail.generated
                        ? isImmatureMiningReward(detail.confirmations)
                          ? 'bg-amber-500'
                          : 'bg-green-500'
                        : isFinalized(detail.confirmations)
                          ? 'bg-green-500'
                          : 'bg-gray-400'
                    }`}
                    style={{
                      width: `${
                        detail.generated
                          ? Math.min(detail.confirmations / COINBASE_MATURITY, 1) * 100
                          : confirmationProgress(detail.confirmations) * 100
                      }%`,
                    }}
                  />
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  {detail.generated
                    ? isImmatureMiningReward(detail.confirmations)
                      ? t('activity.matureHint', {total: COINBASE_MATURITY})
                      : t('activity.mature')
                    : isFinalized(detail.confirmations)
                      ? t('activity.final')
                      : t('activity.finalityHint', {total: CONFIRMATIONS_FOR_FINALITY})}
                </p>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">{t('activity.time')}</dt>
                <dd className="text-gray-900">{formatFullDate(detail.time)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">{t('activity.block')}</dt>
                <dd className="max-w-[60%] break-all font-mono text-xs text-gray-900">
                  {detail.blockhash || '—'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">{t('activity.mined')}</dt>
                <dd className="text-gray-900">
                  {detail.generated ? t('activity.minedYes') : t('activity.minedNo')}
                </dd>
              </div>
            </dl>

            <div className="mt-5 space-y-3 border-t border-gray-200 pt-4">
              <div>
                <label htmlFor="tx-note" className="text-sm font-medium text-gray-700">
                  {t('activity.note')}
                </label>
                <textarea
                  id="tx-note"
                  value={draft?.note ?? ''}
                  onChange={event => setDraft(current => (current ? {...current, note: event.target.value} : current))}
                  placeholder={t('activity.notePlaceholder')}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/10"
                />
              </div>
              <div>
                <label htmlFor="tx-tags" className="text-sm font-medium text-gray-700">
                  {t('activity.tags')}
                </label>
                <input
                  id="tx-tags"
                  value={draft?.tags ?? ''}
                  onChange={event => setDraft(current => (current ? {...current, tags: event.target.value} : current))}
                  placeholder={t('activity.tagsPlaceholder')}
                  className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/10"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                {saved && <span className="mr-auto text-xs text-green-700">{t('activity.saved')}</span>}
                <Button variant="outline" size="sm" onClick={() => setDetail(null)}>
                  {t('common.cancel')}
                </Button>
                <Button size="sm" onClick={saveDraft} className="bg-brand-green text-white">
                  {t('activity.save')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
