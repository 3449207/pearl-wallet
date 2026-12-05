import { useState, useEffect } from 'react';
import { Lock, Eye, EyeOff, AlertCircle, ChevronDown, CheckCircle2 } from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useWalletStore } from '../store/walletStore';
import { getErrorMessage } from '../lib/utils';
import { NetworkSelector } from '../components/NetworkSelector';
import { SettingsButton } from '../components/SettingsButton';
import { UpgradeCta } from '../components/UpgradeCta';
import { Button } from '@pearl/ui';
import { useI18n } from '../i18n';

export default function WalletUnlock() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const { clearWalletData } = useWalletStore();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unlockSeconds, setUnlockSeconds] = useState(3600);
  const [walletName, setWalletName] = useState<string>('');
  const [isWaitingForService, setIsWaitingForService] = useState(false);
  const [availableWallets, setAvailableWallets] = useState<string[]>([]);
  const [selectedWallet, setSelectedWallet] = useState<string>('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [usage, setUsage] = useState<Record<string, { inUse: boolean; pid?: number }>>({});
  const [startupFailure, setStartupFailure] = useState<string | null>(null);
  const [isRestarting, setIsRestarting] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const result = await window.appBridge.manager.getExistingWallets();

        if (result.walletNames) {
          setAvailableWallets(result.walletNames);

          let defaultWallet =
            location.state?.defaultWallet || result.defaultWallet || result.walletNames[0];

          setSelectedWallet(defaultWallet);
          setWalletName(defaultWallet);
        }
        try {
          setUsage(await window.appBridge.manager.getWalletsUsage());
        } catch (usageError) {
          console.warn('[WalletUnlock] wallet usage unavailable:', usageError);
        }
      } catch (error) {
        console.error('[WalletUnlock] Error fetching wallet data:', error);
      }
    };

    fetchData();
  }, [location.state]);

  const handleWalletSelect = async (walletName: string) => {
    setSelectedWallet(walletName);
    setWalletName(walletName);
    setIsDropdownOpen(false);
    setError(null);
  };

  const attemptUnlock = async (attempt: number = 1): Promise<void> => {
    try {
      if (attempt === 1) {
        clearWalletData();
        setIsWaitingForService(true);
        try {
          await window.appBridge.manager.selectWallet(walletName);
        } catch (error) {
          throw new Error(getErrorMessage(error));
        }
        setIsWaitingForService(false);
      }

      try {
        await window.appBridge.wallet.unlockWallet(password, unlockSeconds);

        setIsUnlocking(false);
        setIsWaitingForService(false);

        navigate('/wallet');
        return;
      } catch (error) {
        console.error('❌ Failed to unlock wallet:', error);
        const errorMessage = getErrorMessage(error);

        if (
          attempt === 1 &&
          (errorMessage.includes('not running') || errorMessage.includes('not initialized'))
        ) {
          console.log('🔄 Wallet service not ready, waiting 2 seconds and retrying...');
          setIsWaitingForService(true);

          setTimeout(async () => {
            await attemptUnlock(2);
          }, 2000);
          return;
        }

        // Show user-friendly error message
        setIsUnlocking(false);
        setIsWaitingForService(false);

        if (errorMessage.includes('passphrase') || errorMessage.includes('incorrect')) {
          setError(errorMessage);
        } else if (
          errorMessage.includes('not running') ||
          errorMessage.includes('not initialized')
        ) {
          setError(t('unlock.notReady'));
        } else {
          setError(errorMessage);
        }
      }
    } catch (err) {
      console.error('❌ Exception during wallet unlock:', err);
      setIsUnlocking(false);
      setIsWaitingForService(false);

      const errorMessage = getErrorMessage(err);

      // A daemon that cannot bind / exit early is an environment problem, not a
      // wrong password: give the user a dedicated banner with a restart action.
      const isStartupFailure =
        /Cannot start the wallet daemon|already in use|exited before ready|did not become ready|EADDRINUSE/i.test(
          errorMessage,
        );

      if (isStartupFailure) {
        setStartupFailure(errorMessage);
        setError(null);
        return;
      }

      // Check if it's a peer connection error
      if (errorMessage.includes('another Pearl app')) {
        // The wallet is served by the official app (or a second copy). Show the
        // actionable text instead of swallowing it, and refresh the badges.
        setError(errorMessage.replace(/^Failed to open wallet "[^"]+": /, ''));
        void window.appBridge.manager
          .getWalletsUsage()
          .then(setUsage)
          .catch(() => {});
      } else if (errorMessage.includes('Please make sure your internet connection is') ||
        errorMessage.includes('Cannot resolve hostname') ||
        errorMessage.includes('Connection timeout')) {
        setError(errorMessage);
      } else if (errorMessage.includes('Failed to set current wallet')) {
        setError(errorMessage);
      } else {
        setError(t('unlock.errorGeneric'));
      }
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!password.trim()) {
      setError(t('unlock.emptyPassword'));
      return;
    }

    setIsUnlocking(true);
    setError(null);
    setStartupFailure(null);
    setIsWaitingForService(false);

    await attemptUnlock(1);
  };

  const handleRestartWallet = async () => {
    setIsRestarting(true);
    setStartupFailure(null);
    setError(null);
    try {
      await window.appBridge.manager.restartWallet();
      try {
        setUsage(await window.appBridge.manager.getWalletsUsage());
      } catch {
        // usage is best-effort
      }
    } catch (restartError) {
      console.error('Failed to restart wallet:', restartError);
      setStartupFailure(getErrorMessage(restartError));
    } finally {
      setIsRestarting(false);
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-transparent">
      {/* Network Selector & Settings - Top Right */}
      <div className="absolute right-8 top-8 z-10 flex items-center gap-3">
        <NetworkSelector />
        <SettingsButton />
      </div>

      {/* Content */}
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 py-8 sm:px-8 sm:py-12">
        <div className="min-h-fit w-full max-w-md flex-shrink-0 space-y-6 sm:space-y-8">
          {/* Add top spacing to ensure lock icon is always visible */}
          <div className="h-4 flex-shrink-0 sm:h-8"></div>
          {/* Lock Icon */}
          <div className="text-center">
            <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-gray-200 sm:mb-6">
              <Lock className="h-8 w-8 text-gray-600" />
            </div>

            {/* Wallet Selector */}
            {availableWallets.length > 1 ? (
              <div className="mb-4">
                <div className="relative">
                  <button
                    onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    className="mx-auto flex items-center gap-2 text-gray-900 transition-colors hover:text-gray-700"
                  >
                    <span className="text-3xl font-bold">{t('unlock.title', {name: selectedWallet})}</span>
                    <ChevronDown className="h-6 w-6" />
                  </button>

                  {/* Dropdown */}
                  {isDropdownOpen && (
                    <div className="absolute left-1/2 top-full z-10 mt-2 min-w-[200px] -translate-x-1/2 transform rounded-lg border border-gray-300 bg-white shadow-lg">
                      <div className="py-2">
                        {availableWallets.map(wallet => (
                          <button
                            key={wallet}
                            onClick={() => handleWalletSelect(wallet)}
                            className="flex w-full items-center justify-between px-4 py-2 text-left transition-colors hover:bg-gray-100 focus:outline-none"
                          >
                            <span className="text-gray-900">{wallet}</span>
                            {usage[wallet]?.inUse && (
                              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                                {t('unlock.inUseBadge')}
                              </span>
                            )}
                            {selectedWallet === wallet && (
                              <CheckCircle2 className="h-4 w-4 text-green-500" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <h1 className="mb-2 text-3xl font-bold text-gray-900">
                {walletName ? t('unlock.title', {name: walletName}) : t('unlock.locked')}
              </h1>
            )}
            {walletName && usage[walletName]?.inUse && (
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                {t('unlock.inUse', {pid: usage[walletName].pid ?? ''})}
              </div>
            )}

            <p className="text-gray-600">
              {t('unlock.subtitle')}
            </p>

            <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-gray-500">
              {t('unlock.sharedNote')}
            </p>

            <div className="mt-4 flex justify-center">
              <UpgradeCta />
            </div>
          </div>

          {/* Unlock Form */}
          <form onSubmit={handleUnlock} className="space-y-4 sm:space-y-6">
            {/* Password Input */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-700">{t('unlock.password')}</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder={t('unlock.passwordPlaceholder')}
                  className="focus:border-brand-green focus:ring-brand-green/20 w-full rounded-lg border border-gray-300 bg-white px-4 py-3 pr-12 text-gray-900 placeholder-gray-400 shadow-sm focus:outline-none focus:ring-2"
                  disabled={isUnlocking}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-500 transition-colors hover:text-gray-700"
                  disabled={isUnlocking}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {/* Unlock duration: the daemon relocks automatically, so let the
                user pick how long the wallet stays spendable. */}
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-700">{t('unlock.stayUnlocked')}</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: t('unlock.min15'), seconds: 900 },
                  { label: t('unlock.hour1'), seconds: 3600 },
                  { label: t('unlock.hours8'), seconds: 28800 },
                ].map(option => (
                  <button
                    key={option.seconds}
                    type="button"
                    onClick={() => setUnlockSeconds(option.seconds)}
                    disabled={isUnlocking}
                    className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                      unlockSeconds === option.seconds
                        ? 'border-brand-green bg-brand-green/10 text-gray-900'
                        : 'border-gray-300 bg-white text-gray-600 hover:bg-gray-50'
                    } disabled:opacity-60`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-500">
                {t('unlock.note')}
              </p>
            </div>

            {/* Startup failure: the daemon could not bind / exited early */}
            {startupFailure && (
              <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
                <div className="flex gap-3">
                  <AlertCircle className="h-5 w-5 flex-shrink-0 text-amber-600" />
                  <div className="min-w-0">
                    <p className="font-medium text-amber-900">{t('unlock.startupTitle')}</p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-800">
                      {t('unlock.startupHint')}
                    </p>
                    <p className="mt-2 break-words font-mono text-[11px] text-amber-700">
                      {startupFailure}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRestartWallet}
                  disabled={isRestarting}
                  className="h-9 w-full rounded-lg bg-neutral-900 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
                >
                  {isRestarting ? t('unlock.restarting') : t('unlock.restartWallet')}
                </button>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="flex items-center gap-3 rounded-lg border border-red-300 bg-red-50 p-4">
                <AlertCircle className="h-5 w-5 flex-shrink-0 text-red-600" />
                <span className="text-red-700">{error}</span>
              </div>
            )}

            {/* Unlock Button */}
            <Button
              type="submit"
              variant="default"
              disabled={isUnlocking || !password.trim()}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl py-3 font-semibold disabled:bg-gray-300 disabled:text-gray-500"
            >
              {isUnlocking ? (
                <>
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  {isWaitingForService ? t('unlock.starting') : t('unlock.unlocking')}
                </>
              ) : (
                <>
                  <Lock className="h-5 w-5" />
                  {t('unlock.button')}
                </>
              )}
            </Button>
          </form>

          {/* Help Text */}
          <div className="text-center">
            <p className="text-sm text-gray-600">
              {t('unlock.footer')}
            </p>
          </div>

          {/* Divider */}
          <div className="flex items-center gap-4">
            <div className="h-px flex-1 bg-gray-300"></div>
            <span className="text-sm text-gray-500">{t('unlock.or')}</span>
            <div className="h-px flex-1 bg-gray-300"></div>
          </div>

          {/* Create New Wallet Button */}
          <button
            onClick={() => {
              clearWalletData();
              navigate('/?skipCheck=true');
            }}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-green-600 py-3 font-semibold text-white transition-colors hover:bg-green-700 sm:py-4"
            disabled={isUnlocking}
          >
            {t('unlock.createNew')}
          </button>

          {/* Warning */}
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
            <div className="text-sm">
              <p className="mb-1 font-medium text-amber-800">{t('unlock.noteTitle')}</p>
              <p className="text-amber-700">
                {t('unlock.noteBody')}
              </p>
            </div>
          </div>

          {/* Add bottom spacing to ensure content doesn't get cut off */}
          <div className="h-4 flex-shrink-0 sm:h-8"></div>
        </div>
      </div>
    </div>
  );
}
