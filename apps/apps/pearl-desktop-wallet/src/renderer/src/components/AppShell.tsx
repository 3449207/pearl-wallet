import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BookUser,
  Copy,
  LayoutDashboard,
  Lock,
  Settings,
  Check,
} from 'lucide-react';
import { useWalletStore } from '../store/walletStore';
import { useI18n } from '../i18n';
import { shortenAddress } from '../lib/crypto';

const NAV_ITEMS = [
  {to: '/wallet', labelKey: 'nav.overview', icon: LayoutDashboard},
  {to: '/receive', labelKey: 'nav.receive', icon: ArrowDownLeft},
  {to: '/send', labelKey: 'nav.send', icon: ArrowUpRight},
  {to: '/activity', labelKey: 'nav.activity', icon: ArrowLeftRight},
  {to: '/addresses', labelKey: 'nav.addresses', icon: BookUser},
  {to: '/settings', labelKey: 'nav.settings', icon: Settings},
] as const;

export default function AppShell() {
  const { t } = useI18n();
  const { walletName, syncPhase, clearWalletData } = useWalletStore();
  const [receiveAddress, setReceiveAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const [locking, setLocking] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    mainRef.current?.scrollTo({top: 0});
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    window.appBridge.wallet
      .getReceiveAddress()
      .then(address => {
        if (!cancelled) setReceiveAddress(address);
      })
      .catch(() => {
        // The wallet is still starting; the sidebar falls back to the wallet name only.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const copyAddress = async () => {
    if (!receiveAddress) return;
    await navigator.clipboard.writeText(receiveAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const lockWallet = async () => {
    setLocking(true);
    clearWalletData();
    try {
      if (syncPhase === 'blocks') {
        await window.appBridge.wallet.forceLockWallet();
      } else {
        await window.appBridge.wallet.lockWallet();
      }
    } catch (error) {
      console.error('Failed to lock wallet:', error);
    } finally {
      setLocking(false);
      navigate('/unlock');
    }
  };

  return (
    <div className="app-shell flex h-screen w-full overflow-hidden bg-[#f4f4f5] font-sans text-neutral-900 antialiased">
      <aside className="flex w-60 flex-shrink-0 flex-col border-r border-neutral-200/80 bg-white">
        <div className="flex items-center gap-2 px-5 pb-6 pt-6">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-white">
            P
          </span>
          <span className="text-[15px] font-semibold tracking-tight">Pearl</span>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 px-3">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({isActive}) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                    isActive
                      ? 'bg-neutral-900 font-medium text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                {t(item.labelKey)}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-neutral-200/80 p-3">
          <div className="rounded-xl bg-neutral-50 px-3 py-2.5">
            <div className="truncate text-xs font-medium text-neutral-900">{walletName}</div>
            <button
              type="button"
              onClick={copyAddress}
              className="mt-0.5 flex w-full items-center gap-1 text-left font-mono text-[11px] text-neutral-500 hover:text-neutral-800"
              title={receiveAddress}
            >
              <span className="truncate">
                {receiveAddress ? shortenAddress(receiveAddress, 8, 6) : '—'}
              </span>
              {copied ? <Check className="h-3 w-3 flex-shrink-0" /> : <Copy className="h-3 w-3 flex-shrink-0" />}
            </button>
            <button
              type="button"
              onClick={lockWallet}
              disabled={locking}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-60"
            >
              <Lock className="h-3.5 w-3.5" />
              {t('shell.lock')}
            </button>
          </div>
        </div>
      </aside>

      <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  );
}
