import {useState, useEffect, useCallback, useRef} from 'react';
import {useForm} from '@tanstack/react-form';
import {useNavigate} from 'react-router-dom';
import {useWalletStore} from '../../store/walletStore';
import SendHeader from './SendHeader';
import WalletInfo from './WalletInfo';
import AmountInput from './AmountInput';
import AddressInput from './AddressInput';
import FeeSelector, {type FeeLevel} from './FeeSelector';
import CoinControl from './CoinControl';
import ErrorAlert from './ErrorAlert';
import SuccessBanner from './SuccessBanner';
import TransactionPreview from './TransactionPreview';
import SendSummary from './SendSummary';
import SendButton from './SendButton';
import {formatPearlAmount, formatTxid, shortenAddress} from '@/lib/crypto';
import {readPrefs, writePrefs} from '../../lib/prefs';
import {useI18n} from '../../i18n';
import {getErrorMessage} from '@/lib/utils';
import {selectCoinsForAmount} from '@/lib/coin-selection';
import {getSendFailure} from '@/lib/send-result';
import type {AddressBookContact} from '../../../../types/address-book';
import type {WalletUtxo} from '../../../../types/app-bridge';

const MEMPOOL_MIN_FEE_PER_VBYTE = 0.00001;
// Hard ceiling for a remotely supplied estimate. Without it a hostile or
// misconfigured Blockbook instance could drain a wallet through fees.
const MAX_FEE_PER_VBYTE = 0.01;

function clampFeeRate(value: number): { rate: number; capped: boolean } {
  if (!Number.isFinite(value) || value <= 0) {
    return { rate: MEMPOOL_MIN_FEE_PER_VBYTE, capped: false };
  }
  if (value < MEMPOOL_MIN_FEE_PER_VBYTE) {
    return { rate: MEMPOOL_MIN_FEE_PER_VBYTE, capped: false };
  }
  if (value > MAX_FEE_PER_VBYTE) {
    return { rate: MAX_FEE_PER_VBYTE, capped: true };
  }
  return { rate: value, capped: false };
}

export default function SendTransaction() {
  const navigate = useNavigate();
  const {t} = useI18n();
  const {walletName, availableBalance, validateAddress, syncWalletData} = useWalletStore();
  const [error, setError] = useState<string | null>(null);
  const [canRetrySend, setCanRetrySend] = useState(false);
  const errorBlocksSend = error !== null && !canRetrySend;
  const [success, setSuccess] = useState<string | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const [isMaxSelected, setIsMaxSelected] = useState(false);
  const [contacts, setContacts] = useState<AddressBookContact[]>([]);
  // A recipient that is not in the address book is sent only after an explicit
  // second confirmation, so a clipboard swap is not paid out silently.
  const [pendingSend, setPendingSend] = useState<{ address: string; amount: number } | null>(null);

  // Fee-related state
  const [feeLevel, setFeeLevel] = useState<FeeLevel>(() => readPrefs().feeLevel);
  const [customFee, setCustomFee] = useState('0.0001');
  const [estimatedFees, setEstimatedFees] = useState<Record<Exclude<FeeLevel, 'custom'>, number>>({
    fast: 0.0001,
    medium: 0.00005,
    slow: 0.00001,
  });
  const [isLoadingFees, setIsLoadingFees] = useState(false);
  const [feeCapped, setFeeCapped] = useState(false);

  // Manual coin selection: when non-empty, only these outputs may fund the send.
  const [utxos, setUtxos] = useState<WalletUtxo[]>([]);
  const [selectedUtxos, setSelectedUtxos] = useState<WalletUtxo[]>([]);
  // "auto" keeps the selection in sync with the amount the user typed; "manual"
  // means the user picked coins by hand and we must not override that choice.
  const [selectionMode, setSelectionMode] = useState<'auto' | 'manual'>('auto');

  const currentFee =
    feeLevel === 'custom'
      ? clampFeeRate(Number.parseFloat(customFee)).rate
      : estimatedFees[feeLevel];
  // A typical 1-2 input send is ~300 virtual bytes; use that to reserve enough
  // for the MAX flow, where the wallet still has to pay the fee out of the inputs.
  const ESTIMATED_TX_VBYTES = 300;
  const WALLET_FEE_BUFFER = currentFee * ESTIMATED_TX_VBYTES;
  const selectedTotal = selectedUtxos.reduce((sum, u) => sum + u.amount, 0);
  const spendableBase =
    selectionMode === 'manual' && selectedUtxos.length > 0 ? selectedTotal : (availableBalance ?? 0);
  const spendableAmount = Math.max(0, spendableBase - WALLET_FEE_BUFFER);

  // Keep a ref of the amount so the auto-selection effect can react to UTXO and
  // fee changes without subscribing to every keystroke.
  const amountRef = useRef('');

  // Pick the smallest set of coins that covers the amount plus the fee reserve,
  // so the daemon never silently funds the send from a smaller selection.
  function autoSelectCoins(amountText: string): void {
    const target = Number.parseFloat(amountText);
    if (!Number.isFinite(target) || target <= 0) {
      setSelectedUtxos([]);
      return;
    }
    setSelectedUtxos(selectCoinsForAmount(utxos, target, WALLET_FEE_BUFFER));
  }

  const loadContacts = useCallback(async () => {
    try {
      setContacts(await window.appBridge.wallet.listContacts());
    } catch {
      // The address book is optional for sending; ignore load failures.
    }
  }, []);

  const loadUtxos = useCallback(async () => {
    try {
      setUtxos(await window.appBridge.wallet.listUnspent(0));
    } catch {
      // The wallet may be locked; the list stays empty and sending still works.
    }
  }, []);

  useEffect(() => {
    loadContacts();
    loadUtxos();
  }, [loadContacts, loadUtxos]);

  // Re-run auto-selection when the coin list, fee or mode changes.
  useEffect(() => {
    if (selectionMode === 'auto') {
      autoSelectCoins(amountRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [utxos, currentFee, selectionMode]);

  function isKnownContact(address: string): boolean {
    const normalized = address.trim();
    return contacts.some(c => c.address === normalized);
  }

  async function performSend(address: string, amount: number) {
    setError(null);
    setCanRetrySend(false);
    setSuccess(null);
    try {
      const feeRate = currentFee;
      const selected = selectedUtxos.map(u => ({txid: u.txid, vout: u.vout}));

      const result = await window.appBridge.wallet.sendFromDefaultAccount(address, amount, feeRate, selected);
      if (!result.ok) {
        const failure = getSendFailure(result.error);
        if (failure.canRetry) {
          setError(failure.message);
          setCanRetrySend(true);
          return;
        }
        throw new Error(failure.message);
      }
      setTxid(result.txid);
      syncWalletData();
      setSuccess(t('send.success'));
      form.reset();
      setSelectedUtxos([]);
      void loadUtxos();
      // Remember the recipient as recently used; this also re-sorts the
      // suggestions next time the send screen opens.
      try {
        await window.appBridge.wallet.touchContact(address);
        await loadContacts();
      } catch {
        // non-fatal
      }
    } catch (err) {
      const errorMessage = getErrorMessage(err, 'Failed to send transaction');
      // Check if wallet is locked (multiple possible error messages)
      const isWalletLocked =
        errorMessage.includes('walletpassphrase') ||
        (errorMessage.includes('wallet') && errorMessage.includes('lock')) ||
        errorMessage.includes('wallet is locked');

      if (isWalletLocked) {
        setError('Wallet is locked. Redirecting to unlock screen...');
        setTimeout(() => {
          navigate('/unlock');
        }, 3000);
      } else if (errorMessage.includes('mempool min fee not met')) {
        setError(
          'Seems like the transaction fee is too low. This often means that the transaction is too large. ' +
            'Try setting up smaller transactions.'
        );
      } else {
        setError(errorMessage);
      }
    }
  }

  const form = useForm({
    defaultValues: {
      amount: '',
      address: '',
    },
    onSubmit: async ({value}: {value: {amount: string; address: string}}) => {
      const address = value.address.trim();
      const amount = parseFloat(value.amount);
      if (!isKnownContact(address)) {
        setPendingSend({address, amount});
        return;
      }
      await performSend(address, amount);
    },
  });

  // Fetch fee estimates
  async function fetchEstimatedFees() {
    setIsLoadingFees(true);
    try {
      const [fastFee, mediumFee, slowFee] = await Promise.all([
        window.appBridge.wallet.estimateFee(1),
        window.appBridge.wallet.estimateFee(10),
        window.appBridge.wallet.estimateFee(25),
      ]);

      const fastFeeEstimate = isNaN(Number(fastFee)) ? 0 : Number(fastFee);
      const mediumFeeEstimate = isNaN(Number(mediumFee)) ? 0 : Number(mediumFee);
      const slowFeeEstimate = isNaN(Number(slowFee)) ? 0 : Number(slowFee);

      const fast = clampFeeRate(fastFeeEstimate);
      const medium = clampFeeRate(mediumFeeEstimate);
      const slow = clampFeeRate(slowFeeEstimate);
      setFeeCapped(fast.capped || medium.capped || slow.capped);
      setEstimatedFees({
        fast: fast.rate,
        medium: medium.rate,
        slow: slow.rate,
      });
    } catch (error) {
      console.error('Failed to fetch fee estimates:', error);
    } finally {
      setIsLoadingFees(false);
    }
  }

  useEffect(() => {
    fetchEstimatedFees();
  }, []);

  // Update amount when fee changes if MAX was selected
  useEffect(() => {
    if (isMaxSelected) {
      const currentAmount = form.getFieldValue('amount');
      const currentAmountNum = parseFloat(currentAmount);

      // Only update if the current amount would exceed spendable after fee change
      if (!isNaN(currentAmountNum) && currentAmountNum > spendableAmount) {
        form.setFieldValue('amount', spendableAmount.toString());
      }
    }
  }, [currentFee, spendableAmount, isMaxSelected]);

  // Field validators
  function validateAmount(val: string) {
    if (!val || isNaN(parseFloat(val)) || parseFloat(val) <= 0) {
      return t('send.invalidAmount');
    }
    const requested = parseFloat(val);
    if (selectionMode === 'manual' && selectedUtxos.length > 0 && requested > spendableAmount) {
      return t('send.selectionShort', {
        selected: formatPearlAmount(selectedTotal),
        needed: formatPearlAmount(requested),
      });
    }
    if (requested > (spendableAmount ?? 0)) {
      return t('send.insufficient', {available: formatPearlAmount(spendableAmount ?? 0)});
    }
    return undefined;
  }

  async function validateAddressField(val: string) {
    if (!val?.trim()) {
      return t('send.invalidAddress');
    }
    const {isValid} = await validateAddress(val);
    if (!isValid) {
      return t('send.addressFormat');
    }
    return undefined;
  }

  return (
    <div className="flex h-full w-full flex-col bg-transparent">
      <SendHeader title={t('send.title')} onBack={() => navigate('/wallet')} />

      <div className="flex-1 overflow-y-auto px-8 py-12">
        <div className="flex justify-center">
          <div className="w-full max-w-md">
            <form
              className="space-y-6"
              onSubmit={e => {
                e.preventDefault();
                form.handleSubmit();
              }}
            >
              <WalletInfo walletName={walletName} balance={availableBalance} />

              <form.Field
                name="amount"
                validators={{
                  onSubmit: ({value}) => {
                    setSuccess(null);
                    return validateAmount(value);
                  },
                }}
              >
                {field => {
                  const rawErrors = field.state.meta?.errors ?? [];
                  const submittedError = (rawErrors.find(Boolean) ?? null) as string | null;
                  const liveError = field.state.value ? validateAmount(field.state.value) : null;
                  const firstError = submittedError ?? liveError;
                  return (
                    <AmountInput
                      amount={field.state.value}
                      onChange={v => {
                        field.handleChange(v);
                        amountRef.current = v;
                        setSelectionMode('auto');
                        autoSelectCoins(v);
                        setIsMaxSelected(false); // User is manually changing amount
                        setError(null); // Clear submission error when form changes
                      }}
                      spendableAmount={spendableAmount}
                      currentFee={currentFee}
                      feeBuffer={WALLET_FEE_BUFFER}
                      onMax={() => {
                        const max = spendableAmount > 0 ? spendableAmount.toString() : '';
                        field.handleChange(max);
                        amountRef.current = max;
                        setSelectionMode('auto');
                        autoSelectCoins(max);
                        setIsMaxSelected(true); // Track that MAX was selected
                        setError(null); // Clear submission error when form changes
                      }}
                      error={firstError}
                    />
                  );
                }}
              </form.Field>

              <form.Field
                name="address"
                validators={{
                  onSubmitAsync: async ({value}) => validateAddressField(value),
                }}
              >
                {field => {
                  const rawErrors = field.state.meta?.errors ?? [];
                  const firstError = (rawErrors.find(Boolean) ?? null) as string | null;
                  return (
                    <AddressInput
                      address={field.state.value}
                      onChange={v => {
                        field.handleChange(v);
                        setError(null); // Clear submission error when form changes
                      }}
                      onBlur={field.handleBlur}
                      error={firstError}
                      contacts={contacts}
                      onSelectContact={contact => {
                        field.handleChange(contact.address);
                        setError(null);
                      }}
                      onManageContacts={() => navigate('/contacts')}
                    />
                  );
                }}
              </form.Field>

              <FeeSelector
                feeLevel={feeLevel}
                isLoadingFees={isLoadingFees}
                currentFee={currentFee}
                capped={feeCapped}
                customFee={customFee}
                onCustomFeeChange={value => {
                  setCustomFee(value);
                  setError(null);
                }}
                onSelect={level => {
                  setFeeLevel(level);
                  if (level !== 'custom') writePrefs({feeLevel: level});
                  setError(null); // Clear submission error when fee changes
                }}
              />

              <CoinControl
                utxos={utxos}
                selected={selectedUtxos.map(u => ({txid: u.txid, vout: u.vout}))}
                auto={selectionMode === 'auto'}
                onToggle={utxo => {
                  setSelectionMode('manual');
                  setSelectedUtxos(prev =>
                    prev.some(u => u.txid === utxo.txid && u.vout === utxo.vout)
                      ? prev.filter(u => !(u.txid === utxo.txid && u.vout === utxo.vout))
                      : [...prev, utxo]
                  );
                  setError(null);
                }}
                onClear={() => {
                  setSelectionMode('auto');
                  setSelectedUtxos([]);
                  autoSelectCoins(amountRef.current);
                  setError(null);
                }}
              />

              {error && <ErrorAlert message={error} />}

              {success && txid && <SuccessBanner message={success} txid={txid} formatTxid={formatTxid} />}

              <form.Subscribe
                selector={s => ({
                  amount: s.values.amount ?? '',
                  address: s.values.address ?? '',
                  isSubmitting: s.isSubmitting,
                  isValid: s.isValid,
                })}
              >
                {({amount, address, isSubmitting, isValid}) => (
                  <>
                    {amount && address && !error && (
                      <TransactionPreview amount={amount} address={address} currentFee={currentFee} />
                    )}
                    {amount && Number(amount) > 0 && (
                      <SendSummary amount={Number(amount)} fee={WALLET_FEE_BUFFER} />
                    )}
                    <SendButton
                      onClick={() => form.handleSubmit()}
                      isLoading={isSubmitting}
                      disabled={
                        isSubmitting ||
                        !amount ||
                        !address ||
                        errorBlocksSend ||
                        !isValid ||
                        !!validateAmount(amount)
                      }
                    />
                  </>
                )}
              </form.Subscribe>
            </form>
          </div>
        </div>
      </div>

      {pendingSend && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-neutral-900">{t('send.newAddressTitle')}</h2>
            <p className="mt-2 text-sm text-neutral-600">
              {t('send.newAddressBody')}
            </p>
            <div className="mt-4 space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3">
              <p className="break-all font-mono text-xs text-neutral-700">
                {shortenAddress(pendingSend.address, 16, 12)}
              </p>
              <p className="text-sm font-medium text-neutral-900">
                {pendingSend.amount} PRL
              </p>
            </div>
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => navigate('/contacts')}
                className="text-xs text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline"
              >
                {t('send.saveContact')}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingSend(null)}
                  className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const {address, amount} = pendingSend;
                    setPendingSend(null);
                    void performSend(address, amount);
                  }}
                  className="bg-brand-green hover:bg-neutral-800 rounded-lg px-4 py-2 text-sm font-medium text-white"
                >
                  {t('send.sendAnyway')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
