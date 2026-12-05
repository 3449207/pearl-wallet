import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  FolderOpen,
  Globe2,
  Info,
  Languages,
  Loader2,
  Network,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { AppInfo, UpdateStatus } from '../../../types/app-bridge';
import { readPrefs, writePrefs, type FeeLevel } from '../lib/prefs';
import { useI18n } from '../i18n';
import { cn } from '@/lib/utils';

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white">
      <div className="flex items-center gap-2 border-b border-neutral-100 px-5 py-3 text-sm font-medium text-neutral-800">
        {icon}
        {title}
      </div>
      <div className="divide-y divide-neutral-100">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <div className="text-sm text-neutral-800">{label}</div>
        {hint ? <div className="mt-0.5 text-xs text-neutral-500">{hint}</div> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function PathRow({
  label,
  path,
  openLabel,
  onOpen,
}: {
  label: string;
  path: string;
  openLabel: string;
  onOpen: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <div className="text-sm text-neutral-800">{label}</div>
        <div className="mt-0.5 truncate font-mono text-xs text-neutral-500" title={path}>
          {path}
        </div>
      </div>
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50"
      >
        <FolderOpen className="h-3.5 w-3.5" />
        {openLabel}
      </button>
    </div>
  );
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { t, language, setLanguage } = useI18n();
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [peer, setPeer] = useState<{ isCustom: boolean; customPeerAddress?: string; customPeerPort?: number } | null>(
    null,
  );
  const [feeLevel, setFeeLevelState] = useState<FeeLevel>(() => readPrefs().feeLevel);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [update, setUpdate] = useState<UpdateStatus | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [info, peerSettings] = await Promise.all([
          window.appBridge.manager.getAppInfo(),
          window.appBridge.manager.getPeerSettings(),
        ]);
        if (!alive) return;
        setAppInfo(info);
        setPeer(peerSettings);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const pickLanguage = (next: 'en' | 'zh') => setLanguage(next);

  const pickFee = (level: FeeLevel) => {
    setFeeLevelState(level);
    writePrefs({ feeLevel: level });
  };

  const switchNetwork = async (network: 'mainnet' | 'testnet') => {
    if (!appInfo || appInfo.network === network) return;
    setSwitching(true);
    setError(null);
    try {
      await window.appBridge.manager.setNetwork(network);
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSwitching(false);
    }
  };

  const open = (target: string) => {
    void window.appBridge.window.openPath(target);
  };

  const checkUpdates = async () => {
    setChecking(true);
    setError(null);
    try {
      const status = await window.appBridge.update.checkForUpdates();
      setUpdate(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-neutral-200 bg-white/90 px-6 py-4 backdrop-blur">
        <button
          type="button"
          onClick={() => navigate('/wallet')}
          data-back
          className="rounded-md p-1 text-neutral-600 hover:bg-neutral-100"
          aria-label={t('common.back')}
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-lg font-semibold text-neutral-900">{t('settings.title')}</h1>
          <p className="text-xs text-neutral-500">{t('settings.subtitle')}</p>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-6 py-6">
        {error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : null}

        <Section title={t('settings.general')} icon={<Languages className="h-4 w-4 text-neutral-500" />}>
          <Row label={t('settings.language')} hint={t('settings.languageHint')}>
            <div className="flex overflow-hidden rounded-md border border-neutral-200">
              {(
                [
                  ['en', t('settings.languageEn')],
                  ['zh', t('settings.languageZh')],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => pickLanguage(value)}
                  className={cn(
                    'px-3 py-1.5 text-xs',
                    language === value
                      ? 'bg-neutral-900 text-white'
                      : 'bg-white text-neutral-700 hover:bg-neutral-50',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </Row>
          <Row label={t('settings.feeDefault')} hint={t('settings.feeHint')}>
            <div className="flex gap-1.5">
              {(['fast', 'medium', 'slow'] as const).map(level => (
                <button
                  key={level}
                  type="button"
                  onClick={() => pickFee(level)}
                  className={cn(
                    'rounded-md border px-3 py-1.5 text-xs',
                    feeLevel === level
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50',
                  )}
                >
                  {t(`fee.${level}`)}
                </button>
              ))}
            </div>
          </Row>
        </Section>

        <Section title={t('settings.network')} icon={<Network className="h-4 w-4 text-neutral-500" />}>
          <Row label={t('settings.currentNetwork')} hint={t('settings.switchHint')}>
            <div className="flex gap-1.5">
              {(
                [
                  ['mainnet', 'Mainnet'],
                  ['testnet', 'Testnet'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  disabled={switching}
                  onClick={() => void switchNetwork(value)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-3 py-1.5 text-xs disabled:opacity-50',
                    appInfo?.network === value
                      ? 'border-neutral-900 bg-neutral-900 text-white'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50',
                  )}
                >
                  {switching && appInfo?.network !== value ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  {label}
                </button>
              ))}
            </div>
          </Row>
          {switching ? <div className="px-5 py-2 text-xs text-neutral-500">{t('settings.switching')}</div> : null}
        </Section>

        <Section title={t('settings.connection')} icon={<Globe2 className="h-4 w-4 text-neutral-500" />}>
          <Row label={t('settings.rpcPort')}>
            <span className="font-mono text-xs text-neutral-700">{appInfo?.rpcPort ?? '—'}</span>
          </Row>
          <Row label={t('settings.peer')} hint={!peer?.isCustom ? t('settings.defaultPeer') : undefined}>
            <span className="max-w-[260px] truncate font-mono text-xs text-neutral-700">
              {peer?.isCustom ? `${peer.customPeerAddress}:${peer.customPeerPort ?? ''}` : t('settings.defaultPeer')}
            </span>
            <button
              type="button"
              onClick={() => navigate('/wallet')}
              className="rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50"
            >
              {t('common.retry')}
            </button>
          </Row>
        </Section>

        <Section title={t('settings.data')} icon={<FolderOpen className="h-4 w-4 text-neutral-500" />}>
          <PathRow
            label={t('settings.walletData')}
            path={appInfo?.walletDataDir ?? ''}
            openLabel={t('settings.open')}
            onOpen={() => open(appInfo?.walletDataDir ?? '')}
          />
          <PathRow
            label={t('settings.appData')}
            path={appInfo?.userDataDir ?? ''}
            openLabel={t('settings.open')}
            onOpen={() => open(appInfo?.userDataDir ?? '')}
          />
          <PathRow
            label={t('settings.logs')}
            path={appInfo?.logFile ?? ''}
            openLabel={t('settings.open')}
            onOpen={() => open(appInfo?.logFile ?? '')}
          />
          <div className="flex items-start gap-2 px-5 py-3 text-xs text-neutral-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {t('settings.sharedNote')}
          </div>
        </Section>

        <Section title={t('settings.about')} icon={<Info className="h-4 w-4 text-neutral-500" />}>
          <Row label={t('settings.version')}>
            <span className="font-mono text-xs text-neutral-700">
              {appInfo?.version ?? '—'} · {appInfo?.platform ?? ''}
            </span>
          </Row>
          <Row label={t('settings.checkUpdates')}>
            {update ? (
              <span className="text-xs text-neutral-600">
                {update.severity === 'none'
                  ? t('settings.upToDate')
                  : t('settings.updateAvailable', { version: update.latestVersion ?? '' })}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => void checkUpdates()}
              disabled={checking}
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2.5 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
            >
              {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {t('common.retry')}
            </button>
            {update && update.severity !== 'none' && update.releaseUrl ? (
              <button
                type="button"
                onClick={() => void window.appBridge.update.openReleasePage()}
                className="inline-flex items-center gap-1 rounded-md bg-neutral-900 px-2.5 py-1.5 text-xs text-white"
              >
                <Check className="h-3.5 w-3.5" />
                {t('settings.releasePage')}
              </button>
            ) : null}
          </Row>
        </Section>
      </main>
    </div>
  );
}
