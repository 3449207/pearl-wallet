import {ipcMain, dialog, BrowserWindow} from 'electron';
import fs from 'fs';
import {ManagerService} from '../services/manager-service';
import {AddressService} from '../services/address-service';
import {AddressBookService} from '../services/address-book-service';
import {TxMetaService} from '../services/tx-meta-service';
import {BlockbookClient} from '../clients/blockbook-client';
import {RpcError} from '../services/rpc-client';
import type {WalletSendResult} from '../../types/app-bridge';
import type {ContactInput} from '../../types/address-book';

const addressBook = new AddressBookService();

function addressServiceFor(ms: ManagerService): AddressService {
  const current = ms.getCurrentWallet();
  if (!current) {
    throw new Error('No wallet is open');
  }
  return new AddressService({
    walletName: current.name,
    network: current.network,
    walletService: current.walletService,
  });
}

function txMetaServiceFor(ms: ManagerService): TxMetaService {
  const current = ms.getCurrentWallet();
  if (!current) {
    throw new Error('No wallet is open');
  }
  return new TxMetaService({walletName: current.name, network: current.network});
}

function registerWalletIpc(ms: ManagerService) {
  ipcMain.handle('wallet-unlock', (_event, passphrase: string, timeout: number = 60) =>
    ms.ensureWalletService().unlockWallet(passphrase, timeout)
  );
  ipcMain.handle('wallet-lock', _event => ms.lockWallet());
  ipcMain.handle('wallet-force-lock', _event => ms.forceLockWallet());
  ipcMain.handle('wallet-change-password', (_event, currentPassword: string, newPassword: string) =>
    ms.ensureWalletService().changeWalletPassphrase(currentPassword, newPassword)
  );
  ipcMain.handle(
    'wallet-send-from-default-account',
    async (
      _event,
      toAddress: string,
      amount: number,
      feeRate: number,
      selectedUtxos?: Array<{txid: string; vout: number}>,
    ): Promise<WalletSendResult> => {
      try {
        const wallet = ms.ensureWalletService();
        const txid = selectedUtxos && selectedUtxos.length > 0
          ? await wallet.sendFromDefaultAccountWithCoins(toAddress, amount, feeRate, selectedUtxos)
          : await wallet.sendFromDefaultAccount(toAddress, amount, feeRate);
        return {ok: true, txid};
      } catch (error) {
        // Electron serializes thrown errors as message text, so send the RPC code as plain data.
        return {
          ok: false,
          error: {
            code: error instanceof RpcError ? error.code : undefined,
            message: error instanceof Error ? error.message : 'Failed to send transaction',
          },
        };
      }
    }
  );
  ipcMain.handle('wallet-list-unspent', (_event, minconf: number = 0) =>
    ms.ensureWalletService().listUnspent(minconf)
  );
  ipcMain.handle('wallet-remove-transaction', (_event, txid: string) =>
    ms.ensureWalletService().removeTransaction(txid)
  );
  ipcMain.handle('wallet-rebroadcast-transaction', (_event, txid: string) =>
    ms.ensureWalletService().rebroadcastTransaction(txid)
  );
  ipcMain.handle('wallet-list-all-transactions', _event => ms.ensureWalletService().listAllTransactions());
  ipcMain.handle('wallet-list-transactions', (_event, count: number = 10, from: number = 0) =>
    ms.ensureWalletService().listTransactions(count, from)
  );
  ipcMain.handle('wallet-list-recent-transactions', (_event, count: number) =>
    ms.ensureWalletService().listRecentTransactions(count)
  );
  ipcMain.handle('wallet-get-balance', (_event, account: string, minconf: number = 1) =>
    ms.ensureWalletService().getBalance(account, minconf)
  );
  ipcMain.handle('wallet-validate-address', (_event, address: string) =>
    ms.ensureWalletService().validateAddress(address)
  );

  // Address flow: reuse the current receive address by default; deriving a new
  // one is an explicit user action (BOOT-02/ADDR-02).
  ipcMain.handle('wallet-get-receive-address', _event => addressServiceFor(ms).currentAddress());
  ipcMain.handle('wallet-get-new-address', _event => addressServiceFor(ms).newAddress());
  ipcMain.handle('wallet-list-addresses', _event => addressServiceFor(ms).listAddresses());
  ipcMain.handle('wallet-set-address-label', (_event, address: string, label: string) =>
    addressServiceFor(ms).setLabel(address, label)
  );
  ipcMain.handle('wallet-estimate-fee', (_event, numBlocks: number) => BlockbookClient.estimateFee(numBlocks));

  // Address book. Contacts are user data, not wallet data, so the list is
  // readable before unlock; saving validates the address against the network
  // the wallet is currently on.
  ipcMain.handle('address-book-list', () => addressBook.list());
  ipcMain.handle('address-book-save', async (_event, input: ContactInput) => {
    const {isValid} = await ms.ensureWalletService().validateAddress(input.address.trim());
    if (!isValid) {
      throw new Error('That is not a valid Pearl address for the current network');
    }
    return addressBook.save(input);
  });
  ipcMain.handle('address-book-remove', (_event, id: string) => {
    addressBook.remove(id);
  });
  ipcMain.handle('address-book-touch', (_event, address: string) => {
    addressBook.touch(address);
  });

  // Transaction notes and tags are local-only annotations.
  ipcMain.handle('tx-meta-list', () => txMetaServiceFor(ms).list());
  ipcMain.handle('tx-meta-set-note', (_event, txid: string, note: string) => {
    txMetaServiceFor(ms).setNote(txid, note);
  });
  ipcMain.handle('tx-meta-set-tags', (_event, txid: string, tags: string[]) => {
    txMetaServiceFor(ms).setTags(txid, tags);
  });
  ipcMain.handle('tx-meta-remove', (_event, txid: string) => {
    txMetaServiceFor(ms).remove(txid);
  });

  // CSV export: the renderer builds the CSV from the rows it already has, then
  // this handler asks for a destination and writes it. Keeps file I/O in main.
  ipcMain.handle(
    'wallet-export-transactions',
    async (_event, csv: string, defaultName: string): Promise<string | null> => {
      const window = BrowserWindow.getFocusedWindow();
      if (!window) return null;
      const result = await dialog.showSaveDialog(window, {
        title: 'Export transactions',
        defaultPath: defaultName,
        filters: [{name: 'CSV', extensions: ['csv']}],
      });
      if (result.canceled || !result.filePath) return null;
      await fs.promises.writeFile(result.filePath, csv, 'utf-8');
      return result.filePath;
    }
  );
}

export {registerWalletIpc};
