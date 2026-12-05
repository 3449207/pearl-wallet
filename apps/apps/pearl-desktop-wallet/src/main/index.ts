import { app, BrowserWindow, Menu } from 'electron';
import { join } from 'path';
import { mkdirSync } from 'fs';
import { electronApp, optimizer } from '@electron-toolkit/utils';
import log from 'electron-log';
import { registerWalletIpc } from './ipc/register-wallet-ipc';
import { WindowService } from './services/window-service/window-service';
import { createMainWindow } from './services/window-service/create-window';
import { registerWindowIpc } from './ipc/register-window-ipc';
import { registerManagerIpc } from './ipc/register-manager-ipc';
import { ManagerService } from './services/manager-service';
import { removeActiveSetupFiles } from './services/setup-file';
import { registerSyncIpc } from './ipc/register-sync-ipc';
import { SyncService } from './services/sync-service';
import { UpdateService } from './services/update-service/update-service';
import { registerUpdateIpc } from './ipc/register-update-ipc';
import { reapOrphanWalletProcesses } from './services/port-manager';
import { getCurrentNetworkConfig } from './config/network-config';
import {
  UPDATE_RELEASE_TAG_PREFIX,
  UPDATE_REPO_NAME,
  UPDATE_REPO_OWNER,
} from './config/consts';

// Use a dedicated userData directory: Electron keeps the single-instance lock,
// caches and logs there, and an installed official Pearl Wallet uses the same
// app name. Sharing it would make one of the two apps silently exit with
// "already running" and interleave their logs. Wallet data itself still lives
// in the shared ~/.pearl-wallet directory.
if (!process.argv.some(arg => arg.startsWith('--user-data-dir'))) {
  const refactorDataDir = join(app.getPath('appData'), 'PearlWalletRefactor');
  mkdirSync(refactorDataDir, {recursive: true});
  app.setPath('userData', refactorDataDir);
}

// Keep a reference so the splash can be destroyed once the real window paints.
let splashWindow: BrowserWindow | null = null;

function createSplashWindow(): BrowserWindow {
  const splash = new BrowserWindow({
    width: 360,
    height: 200,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    show: true,
    skipTaskbar: true,
    backgroundColor: '#ffffff',
    webPreferences: {contextIsolation: true, nodeIntegration: false, sandbox: true},
  });

  const html = `<!doctype html><html><head><meta charset="utf-8" />
  <style>
    html,body{height:100%;margin:0;font-family:-apple-system,'Segoe UI',system-ui,sans-serif;background:#fff;color:#171717}
    .wrap{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px}
    .brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;letter-spacing:.2px}
    .dot{width:22px;height:22px;border-radius:50%;background:#111;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center}
    .spinner{width:18px;height:18px;border:2px solid #e5e5e5;border-top-color:#111;border-radius:50%;animation:spin .8s linear infinite}
    .hint{font-size:11px;color:#a3a3a3}
    @keyframes spin{to{transform:rotate(360deg)}}
  </style></head><body><div class="wrap">
    <div class="brand"><span class="dot">P</span> Pearl Wallet</div>
    <div class="spinner"></div>
    <div class="hint">正在启动，首次启动需要几秒…</div>
  </div></body></html>`;

  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  splash.on('closed', () => {
    splashWindow = null;
  });
  return splash;
}

function dismissSplash(): void {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.destroy();
  }
  splashWindow = null;
}

// Enforce a single running instance. Each instance generates its own RPC
// credentials, so a duplicate launch spawns a wallet process that cannot bind
// the RPC port and every call to the surviving listener fails with 401.
if (!app.requestSingleInstanceLock()) {
  log.info('Pearl Wallet is already running; exiting this duplicate instance.');
  app.exit(0);
} else {
  app.on('second-instance', () => {
    const existingWindow = BrowserWindow.getAllWindows()[0];
    if (existingWindow) {
      if (existingWindow.isMinimized()) {
        existingWindow.restore();
      }
      existingWindow.show();
      existingWindow.focus();
    }
  });
}

let managerService: ManagerService | null = null;
let updateService: UpdateService | null = null;

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.pearl.wallet');

  // The packaged build has no menu bar of its own: Electron's default menu is
  // English-only and shows File/Edit/View/Window/Help, which does not match the
  // wallet UI. In development keep it so DevTools shortcuts still work.
  if (app.isPackaged) {
    Menu.setApplicationMenu(null);
  }

  // Show something immediately: unpacking the portable build and booting
  // Electron takes a few seconds on Windows, and a blank desktop looks like a
  // failed launch.
  splashWindow = createSplashWindow();

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  const mainWindow = createMainWindow();
  mainWindow.once('ready-to-show', () => {
    dismissSplash();
  });
  mainWindow.once('closed', () => {
    dismissSplash();
  });

  const windowAS = new WindowService(mainWindow);
  registerWindowIpc(windowAS);

  managerService = new ManagerService();
  registerManagerIpc(managerService);

  registerWalletIpc(managerService);

  const syncService = new SyncService(managerService);
  registerSyncIpc(syncService);

  updateService = new UpdateService({
    owner: UPDATE_REPO_OWNER,
    repo: UPDATE_REPO_NAME,
    tagPrefix: UPDATE_RELEASE_TAG_PREFIX,
  });
  registerUpdateIpc(updateService);
  updateService.start();

  // Run an update check when the user brings the wallet back to the
  // foreground. The service throttles internally to one attempt per
  // `minIntervalMs`, so fast focus/blur cycles are free.
  app.on('browser-window-focus', () => {
    updateService?.notifyWindowFocus();
  });

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      windowAS.setMainWindow(createMainWindow());
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
});

let isQuitting = false;

app.on('before-quit', async event => {
  if (isQuitting) return;
  isQuitting = true;
  event.preventDefault();

  try {
    const ownedPids = managerService?.getOwnedWalletPids() ?? [];
    const binaryDir = managerService?.getWalletBinaryDir();
    const {rpcPort} = getCurrentNetworkConfig();
    await managerService?.stopWalletProcess();
    await reapOrphanWalletProcesses(rpcPort, {binaryDir, pids: ownedPids});
  } catch (error) {
    log.error('Failed to stop wallet process on quit:', error);
  } finally {
    removeActiveSetupFiles();
    app.exit(0);
  }
});

app.on('will-quit', () => {
  removeActiveSetupFiles();
});

process.on('exit', () => {
  removeActiveSetupFiles();
});

