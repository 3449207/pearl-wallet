import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookUser,
  Loader2,
  RefreshCw,
  Settings,
  WifiOff,
} from 'lucide-react';
import { useWalletStore } from '../store/walletStore';
import { useI18n } from '../i18n';
import { formatPearlAmount, shortenAddress } from '../lib/crypto';
import { CONFIRMATIONS_FOR_FINALITY, COINBASE_MATURITY, isFinalized, isImmatureMiningReward } from '../lib/confirmations';
import type { Transaction } from '../../../types/transaction';

const DAY_MS = 24 * 60 * 60 * 1000;

export default function WalletDashboard() {
  const navigate = useNavigate();
  const { t, language } = useI18n();
  const {
    walletName,
    balance,
    availableBalance,
    unconfirmedBalance,
    connections,
    blockHeight,
    headerHeight,
    filterHeaderHeight,
    bestPeerHeight,
    isBlockchainSynced,
    syncPhase,
    syncError,
    syncWalletData,
    updateSyncProgress,
  } = useWalletStore();

  const [recent, setRecent] = useState<Transaction[]>([]);
  const [history, setHistory] = useState<Transaction[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [networkLabel, setNetworkLabel] = useState('');
  const [restarting, setRestarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  const loadLists = async () => {
    try {
      const [recentTxs, historyTxs, contacts, addresses] = await Promise.all([
        window.appBridge.wallet.listRecentTransactions(6),
        window.appBridge.wallet.listRecentTransactions(60),
        window.appBridge.wallet.listContacts(),
        window.appBridge.wallet.listAddresses(),
      ]);
      setRecent(recentTxs);
      setHistory(historyTxs);
      const next: Record<string, string> = {};
      for (const contact of contacts) next[contact.address] = contact.name;
      for (const address of addresses) {
        if (address.label) next[address.address] = address.label;
      }
      setNames(next);
    } catch (error) {
      console.warn('Could not load dashboard lists:', error);
    }
  };

  useEffect(() => {
    loadLists();
  }, []);

  useEffect(() => {
    loadLists();
  }, [blockHeight]);

  useEffect(() => {
    window.appBridge.manager
      .getNetworkInfo()
      .then(info => setNetworkLabel(info.networkConfig.displayName))
      .catch(() => setNetworkLabel(''));
  }, []);

  const stats = useMemo(() => {
    const cutoff = Date.now() - 30 * DAY_MS;
    let received = 0;
    let sent = 0;
    for (const tx of history) {
      if (tx.time < cutoff) continue;
      if (tx.type === 'received') received += tx.amount;
      else sent += tx.amount;
    }
    return { received, sent };
  }, [history]);

  // Pending (0-confirmation) amounts are derived from the transaction list rather
  // than `balance(minconf=1) - balance(minconf=0)`: the RPC balance is per
  // account and only counts spendable outputs, which misses pending receipts on
  // other accounts and hides pending sends that spend exact amounts.
  const pending = useMemo(() => {
    let incoming = 0;
    let outgoing = 0;
    let count = 0;
    for (const tx of history) {
      if (tx.confirmations !== 0) continue;
      count += 1;
      if (tx.type === 'received') incoming += tx.amount;
      else outgoing += tx.amount + (tx.fee ?? 0);
    }
    return { incoming, outgoing, net: incoming - outgoing, count };
  }, [history]);

  const pendingDisplay = pending.count > 0 ? pending.net : (unconfirmedBalance ?? 0);

  // Mined rewards stay immature (not spendable) until COINBASE_MATURITY blocks.
  const mining = useMemo(() => {
    let amount = 0;
    let count = 0;
    let remaining = 0;
    for (const tx of history) {
      if (!tx.generated || !isImmatureMiningReward(tx.confirmations)) continue;
      amount += tx.amount;
      count += 1;
      remaining = Math.max(remaining, COINBASE_MATURITY - tx.confirmations);
    }
    return { amount, count, remaining };
  }, [history]);

  // Show the mining cell as soon as the wallet has any mined reward in view, even
  // if all of them already matured, so miners can tell where that balance comes from.
  const hasMining = useMemo(() => history.some(tx => tx.generated), [history]);
  const showMiningCell = mining.count > 0 || hasMining;

  const stuck = !isBlockchainSynced && (connections === 0 || !!syncError);
  const syncedPct =
    !isBlockchainSynced && bestPeerHeight > 0
      ? Math.min(100, Math.max(0, (Math.min(headerHeight, filterHeaderHeight) / bestPeerHeight) * 100))
      : 100;

  const relative = (timestamp: number) => {
    const diff = Math.max(0, Date.now() - timestamp);
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / DAY_MS);
    const rtf = new Intl.RelativeTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {numeric: 'auto'});
    if (minutes < 60) return rtf.format(-minutes, 'minute');
    if (hours < 24) return rtf.format(-hours, 'hour');
    return rtf.format(-days, 'day');
  };

  const labelFor = (address: string) => names[address] ?? shortenAddress(address, 12, 8);

  const retry = async () => {
    await updateSyncProgress();
    await syncWalletData();
    await loadLists();
  };

  // Manual refresh: pull balance, sync state and the recent list again without
  // making the user restart the app.
  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await updateSyncProgress();
      await syncWalletData();
      await loadLists();
      setLastUpdated(Date.now());
    } finally {
      setRefreshing(false);
    }
  };

  // Refresh when the window regains focus, so a deposit that arrived while the
  // app was in the background shows up immediately.
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  refreshRef.current = refreshAll;
  useEffect(() => {
    const onFocus = () => {
      void refreshRef.current();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const restart = async () => {
    setRestarting(true);
    try {
      await window.appBridge.manager.restartWallet();
      await updateSyncProgress();
      await syncWalletData();
      await loadLists();
    } finally {
      setRestarting(false);
    }
  };

  const actions = [
    {key: 'send', label: t('dash.send'), icon: ArrowUpRight, to: '/send'},
    {key: 'receive', label: t('dash.receive'), icon: ArrowDownLeft, to: '/receive'},
    {key: 'addresses', label: t('nav.addresses'), icon: BookUser, to: '/addresses'},
    {key: 'settings', label: t('nav.settings'), icon: Settings, to: '/settings'},
  ];

  const syncLabel = isBlockchainSynced
    ? t('dash.fullySynced')
    : syncPhase === 'headers' || syncPhase === 'filters'
      ? t('dash.phaseHeaders')
      : syncPhase === 'blocks'
        ? t('dash.phaseBlocks')
        : t('dash.phase', {phase: syncPhase});

  return (
    <div className="mx-auto w-full max-w-[1120px] px-8 py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t('dash.overview')}</h1>
          <p className="mt-0.5 text-xs text-neutral-500">{walletName}</p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-neutral-700">
            {networkLabel || t('dash.mainnet')}
          </span>
          <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-neutral-700">
            {isBlockchainSynced
              ? t('dash.syncedTo', {height: blockHeight.toLocaleString()})
              : t('dash.syncing', {height: blockHeight.toLocaleString()})}
          </span>
          <span className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-neutral-700">
            {t('dash.peersCount', {peers: connections ?? 0})}
          </span>
          <button
            type="button"
            onClick={refreshAll}
            disabled={refreshing}
            title={lastUpdated ? t('dash.updatedAt', {time: new Date(lastUpdated).toLocaleTimeString()}) : t('dash.refresh')}
            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3 py-1 text-neutral-700 transition-colors hover:bg-neutral-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? t('dash.refreshing') : t('dash.refresh')}
          </button>
        </div>
      </header>

      {stuck && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-amber-900">
            <WifiOff className="h-4 w-4" />
            {connections === 0 && !syncError ? t('dash.stuckTitle') : t('dash.stuckProgress')}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-amber-800">
            {connections === 0 && !syncError ? t('dash.noPeersBody') : syncError}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              <RefreshCw className="h-3 w-3" /> {t('dash.retry')}
            </button>
            <button
              type="button"
              onClick={restart}
              disabled={restarting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              {restarting && <Loader2 className="h-3 w-3 animate-spin" />}
              {t('dash.restart')}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 min-[900px]:grid-cols-3">
        <div className="space-y-6 min-[900px]:col-span-2">
          <section className="rounded-2xl border border-neutral-200/80 bg-white p-7">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-400">
              {t('dash.totalBalance')}
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              {typeof balance === 'number' ? (
                <>
                  <span className="text-5xl font-semibold tracking-tight tabular-nums">
                    {formatPearlAmount(balance)}
                  </span>
                  <span className="text-lg font-medium text-neutral-400">PRL</span>
                </>
              ) : (
                <Loader2 className="h-7 w-7 animate-spin text-neutral-400" />
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
              <span>
                {t('dash.spendable')} {formatPearlAmount(availableBalance ?? 0)} PRL
              </span>
              {pendingDisplay > 0 && (
                <span className="font-medium text-amber-700">
                  {t('dash.pendingIncoming', {amount: formatPearlAmount(pendingDisplay)})}
                </span>
              )}
              {mining.count > 0 && (
                <span className="font-medium text-amber-700">
                  {t('dash.immatureLine', {
                    amount: formatPearlAmount(mining.amount),
                    remaining: mining.remaining,
                  })}
                </span>
              )}
              {!isBlockchainSynced && bestPeerHeight > 0 && (
                <span className="text-amber-700">{t('dash.balanceWarning')}</span>
              )}
            </div>

            <div
              className={`mt-8 grid gap-4 border-t border-neutral-100 pt-5 ${
                showMiningCell ? 'grid-cols-2 min-[520px]:grid-cols-4' : 'grid-cols-3'
              }`}
            >
              <div>
                <div className="text-[11px] text-neutral-400">{t('dash.last30Received')}</div>
                <div className="mt-1 text-sm font-medium tabular-nums text-green-700">
                  +{formatPearlAmount(stats.received)} PRL
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-400">{t('dash.last30Sent')}</div>
                <div className="mt-1 text-sm font-medium tabular-nums text-neutral-900">
                  -{formatPearlAmount(stats.sent)} PRL
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-400">{t('dash.pendingLabel')}</div>
                <div
                  className={`mt-1 text-sm font-medium tabular-nums ${
                    pendingDisplay < 0 ? 'text-red-600' : 'text-amber-700'
                  }`}
                >
                  {formatPearlAmount(pendingDisplay)} PRL
                </div>
                {pending.count > 0 && (pending.incoming > 0 || pending.outgoing > 0) && (
                  <div className="mt-0.5 text-[10px] text-neutral-400">
                    {pending.incoming > 0 && t('dash.pendingIn', {amount: formatPearlAmount(pending.incoming)})}
                    {pending.incoming > 0 && pending.outgoing > 0 && ' · '}
                    {pending.outgoing > 0 && t('dash.pendingOut', {amount: formatPearlAmount(pending.outgoing)})}
                  </div>
                )}
              </div>
              {showMiningCell && (
                <div>
                  <div className="text-[11px] text-neutral-400">{t('dash.immatureLabel')}</div>
                  <div className="mt-1 text-sm font-medium tabular-nums text-amber-700">
                    +{formatPearlAmount(mining.amount)} PRL
                  </div>
                  <div className="mt-0.5 text-[10px] text-neutral-400">
                    {mining.count > 0
                      ? t('dash.immatureHint', {remaining: mining.remaining})
                      : t('dash.immatureNone')}
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-neutral-200/80 bg-white">
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4">
              <h2 className="text-sm font-semibold">{t('dash.recent')}</h2>
              <button
                type="button"
                onClick={() => navigate('/activity')}
                className="text-xs font-medium text-neutral-500 hover:text-neutral-900"
              >
                {t('dash.viewAll')} →
              </button>
            </div>

            {recent.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-neutral-500">{t('dash.noTx')}</div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-neutral-400">
                    <th className="px-6 py-2.5 font-medium">{t('dash.colParty')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('dash.colType')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('dash.colTime')}</th>
                    <th className="px-3 py-2.5 font-medium">{t('dash.colStatus')}</th>
                    <th className="px-6 py-2.5 text-right font-medium">{t('dash.colAmount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map(tx => (
                    <tr
                      key={`${tx.type}_${tx.txid}_${tx.amount}`}
                      className="cursor-pointer border-t border-neutral-100 hover:bg-neutral-50"
                      onClick={() => navigate('/activity')}
                    >
                      <td className="px-6 py-3">
                        <span className="text-sm font-medium">{labelFor(tx.address)}</span>
                      </td>
                      <td className="px-3 py-3 text-neutral-600">
                        {tx.type === 'received' ? t('activity.received') : t('activity.sent')}
                      </td>
                      <td className="px-3 py-3 text-neutral-500">{relative(tx.time)}</td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            tx.confirmations === 0
                              ? 'bg-amber-100 text-amber-800'
                              : isFinalized(tx.confirmations)
                                ? 'bg-green-100 text-green-800'
                                : 'bg-neutral-100 text-neutral-700'
                          }`}
                        >
                          {tx.confirmations === 0
                            ? t('activity.pending')
                            : isFinalized(tx.confirmations)
                              ? t('activity.final')
                              : t('activity.ofTotal', {
                                  count: tx.confirmations,
                                  total: CONFIRMATIONS_FOR_FINALITY,
                                })}
                        </span>
                      </td>
                      <td
                        className={`px-6 py-3 text-right font-medium tabular-nums ${
                          tx.type === 'received' ? 'text-green-700' : 'text-neutral-900'
                        }`}
                      >
                        {tx.type === 'received' ? '+' : '-'}
                        {tx.amount} PRL
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-neutral-200/80 bg-white p-5">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-400">
              {t('dash.quickActions')}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {actions.map(action => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.key}
                    type="button"
                    onClick={() => navigate(action.to)}
                    className="rounded-xl border border-neutral-200 bg-neutral-50/60 px-3 py-3 text-left transition-colors hover:border-neutral-300 hover:bg-neutral-100"
                  >
                    <Icon className="h-4 w-4 text-neutral-700" />
                    <div className="mt-2 text-sm font-medium">{action.label}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-neutral-200/80 bg-white p-5">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-neutral-400">
                {t('dash.sync')}
              </div>
              <span className="text-[11px] tabular-nums text-neutral-500">
                {blockHeight.toLocaleString()} / {bestPeerHeight.toLocaleString()}
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-100">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isBlockchainSynced ? 'bg-green-500' : 'bg-neutral-900'
                }`}
                style={{width: `${syncedPct}%`}}
              />
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-neutral-500">
              <span>{syncLabel}</span>
              <span className="tabular-nums">{t('dash.peersCount', {peers: connections ?? 0})}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
