import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Building2,
  Check,
  Coins,
  Copy,
  CreditCard,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import type {
  AccountCurrency,
  ForexPair,
  FundingLogEntry,
  FundingMethod,
  HorizonAllocation,
} from '../types/trading';
import {
  ALL_PAIRS,
  CURRENCY_LIST,
  USD_EXCHANGE_RATES,
  formatMoney,
} from '../lib/forexMath';
import {
  type CombinedSignalAlert,
  buildSmsAlertText,
} from '../lib/signalEngine';

interface FundingAlertsViewProps {
  baseCurrency: AccountCurrency;
  defaultBalance: number;
  riskPercent: number;
  signalPair: ForexPair;
  onSelectSignalPair: (pair: ForexPair) => void;
  signalAlert: CombinedSignalAlert;
  horizons: HorizonAllocation[];
  fundingLog: FundingLogEntry[];
  onApplySimulatedFunding: (
    method: FundingMethod,
    action: 'DEPOSIT' | 'WITHDRAW',
    inputAmount: number,
    inputCurrency: AccountCurrency,
    note: string,
  ) => void;
  onResetSimulatedBalance: () => void;
  alertPhone: string;
  onChangeAlertPhone: (phone: string) => void;
  smsTriggers: { aligned: boolean; newsPause: boolean; dailyCap: boolean };
  onChangeSmsTriggers: (next: { aligned: boolean; newsPause: boolean; dailyCap: boolean }) => void;
  notifStatus: string;
  onEnableNotifications: () => void;
  liveRates: Partial<Record<AccountCurrency, number>>;
  ratesLive: boolean;
  ratesUpdatedAt?: string;
}

const METHOD_OPTIONS: {
  id: FundingMethod;
  label: string;
  shortNote: string;
  icon: typeof Smartphone;
}[] = [
  { id: 'MPESA', label: 'M-Pesa', shortNote: 'Instant mobile money (KES)', icon: Smartphone },
  { id: 'BANK', label: 'Bank Account', shortNote: 'Wire / EFT transfer', icon: Building2 },
  { id: 'CARD', label: 'Debit / Credit Card', shortNote: 'Visa / Mastercard', icon: CreditCard },
  { id: 'CRYPTO', label: 'Crypto (USDT/USDC)', shortNote: 'Low-fee TRC20 / Polygon', icon: Coins },
  { id: 'EWALLET', label: 'E-Wallet', shortNote: 'Skrill / Neteller / PayPal', icon: Wallet },
];

const BROKER_GUIDE_ROWS = [
  {
    method: 'M-Pesa (Kenya)',
    speed: 'Instant – 15 min',
    fees: '0% – 1.5%',
    typicalMin: '~$10 – $50 (KSh 1,300+)',
    check: 'Use only CMA-regulated brokers with official Paybill inside their logged-in portal.',
  },
  {
    method: 'Bank Transfer',
    speed: '1 – 3 business days',
    fees: 'Bank wire fee',
    typicalMin: '$100 – $500',
    check: 'Verify account name matches your legal ID; keep transfer receipt.',
  },
  {
    method: 'Debit / Credit Card',
    speed: 'Instant',
    fees: '0% – 2.5%',
    typicalMin: '$10 – $100',
    check: 'Withdrawals usually return to the same card first (anti-money-laundering rule).',
  },
  {
    method: 'Crypto (USDT / USDC)',
    speed: '5 – 30 min',
    fees: 'Network gas only',
    typicalMin: '$20 – $100',
    check: 'Double-check network (TRC20 vs ERC20) and send a tiny test amount first.',
  },
  {
    method: 'E-Wallet',
    speed: 'Instant – 2 hrs',
    fees: '1% – 3%',
    typicalMin: '$10 – $50',
    check: 'Confirm withdrawal fees back to your bank or mobile money before funding.',
  },
];

const E164_RE = /^\+[1-9]\d{7,14}$/;

export function FundingAlertsView({
  baseCurrency,
  defaultBalance,
  riskPercent,
  signalPair,
  onSelectSignalPair,
  signalAlert,
  horizons,
  fundingLog,
  onApplySimulatedFunding,
  onResetSimulatedBalance,
  alertPhone,
  onChangeAlertPhone,
  smsTriggers,
  onChangeSmsTriggers,
  notifStatus,
  onEnableNotifications,
  liveRates,
  ratesLive,
  ratesUpdatedAt,
}: FundingAlertsViewProps) {
  const [method, setMethod] = useState<FundingMethod>('MPESA');
  const [action, setAction] = useState<'DEPOSIT' | 'WITHDRAW'>('DEPOSIT');
  const [amountInput, setAmountInput] = useState<string>('5000');
  const [inputCurrency, setInputCurrency] = useState<AccountCurrency>('KES');
  const [note, setNote] = useState<string>('');
  const [fundError, setFundError] = useState<string>('');

  const [phoneInput, setPhoneInput] = useState<string>(alertPhone);
  const [phoneSavedMsg, setPhoneSavedMsg] = useState<string>('');
  const [copiedSms, setCopiedSms] = useState<boolean>(false);
  const [smsGatewayStatus, setSmsGatewayStatus] = useState<{
    checked: boolean;
    configured: boolean;
    provider: string | null;
  }>({ checked: false, configured: false, provider: null });
  const [sendingSms, setSendingSms] = useState<boolean>(false);
  const [smsResult, setSmsResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [mpesaStatus, setMpesaStatus] = useState<{
    checked: boolean;
    configured: boolean;
    env: string;
    missingKeys: string[];
  }>({ checked: false, configured: false, env: 'sandbox', missingKeys: [] });
  const [mpesaPhone, setMpesaPhone] = useState<string>(alertPhone);
  const [mpesaKesAmount, setMpesaKesAmount] = useState<string>('100');
  const [sendingStk, setSendingStk] = useState<boolean>(false);
  const [stkResult, setStkResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setPhoneInput(alertPhone);
    if (!mpesaPhone && alertPhone) setMpesaPhone(alertPhone);
  }, [alertPhone, mpesaPhone]);

  useEffect(() => {
    let active = true;
    fetch('/api/sms-status')
      .then((r) => (r.ok ? r.json() : { configured: false, provider: null }))
      .then((data: { configured?: boolean; provider?: string | null }) => {
        if (active) {
          setSmsGatewayStatus({
            checked: true,
            configured: Boolean(data.configured),
            provider: data.provider ?? null,
          });
        }
      })
      .catch(() => {
        if (active) {
          setSmsGatewayStatus({ checked: true, configured: false, provider: null });
        }
      });

    fetch('/api/mpesa/status')
      .then((r) => (r.ok ? r.json() : { configured: false, env: 'sandbox', missingKeys: [] }))
      .then((data: { configured?: boolean; env?: string; missingKeys?: string[] }) => {
        if (active) {
          setMpesaStatus({
            checked: true,
            configured: Boolean(data.configured),
            env: data.env || 'sandbox',
            missingKeys: Array.isArray(data.missingKeys) ? data.missingKeys : [],
          });
        }
      })
      .catch(() => {
        if (active) {
          setMpesaStatus({ checked: true, configured: false, env: 'sandbox', missingKeys: [] });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const numericAmount = Number(amountInput);
  const activeRates = useMemo(
    () => ({ ...USD_EXCHANGE_RATES, ...liveRates }),
    [liveRates],
  );
  const convertedPreview = useMemo(() => {
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return 0;
    const fromRate = activeRates[inputCurrency] || 1;
    const toRate = activeRates[baseCurrency] || 1;
    return (numericAmount / fromRate) * toRate;
  }, [numericAmount, inputCurrency, baseCurrency, activeRates]);

  const handleSendMpesaStk = async () => {
    setStkResult(null);
    const cleaned = mpesaPhone.replace(/[\s()-]/g, '').trim();
    const amt = Math.round(Number(mpesaKesAmount));
    if (!cleaned) {
      setStkResult({ ok: false, text: 'Enter your Kenyan M-Pesa phone number (e.g., +2547XXXXXXXX).' });
      return;
    }
    if (!Number.isFinite(amt) || amt < 1 || amt > 150000) {
      setStkResult({ ok: false, text: 'Enter a whole KES amount between 1 and 150,000.' });
      return;
    }
    setSendingStk(true);
    try {
      const resp = await fetch('/api/mpesa/stk-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleaned, amount: amt, accountRef: 'AitkenTrade' }),
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        customerMessage?: string;
        env?: string;
        error?: string;
      };
      if (!resp.ok) {
        setStkResult({ ok: false, text: payload.error || `M-Pesa request returned ${resp.status}.` });
        return;
      }
      setStkResult({
        ok: true,
        text: `${payload.customerMessage || 'STK Push sent — check your phone for the M-Pesa PIN prompt.'} (${payload.env || 'sandbox'})`,
      });
    } catch {
      setStkResult({ ok: false, text: 'Could not reach the M-Pesa server route.' });
    } finally {
      setSendingStk(false);
    }
  };

  const smsText = useMemo(
    () => buildSmsAlertText(signalAlert, formatMoney(signalAlert.riskAmount, baseCurrency)),
    [signalAlert, baseCurrency],
  );

  const normalizedPhone = alertPhone.replace(/[\s()-]/g, '').trim();
  const isPhoneValid = E164_RE.test(normalizedPhone);
  const smsHref = isPhoneValid
    ? `sms:${normalizedPhone}?body=${encodeURIComponent(smsText)}`
    : undefined;

  const handleSubmitFunding = (e: React.FormEvent) => {
    e.preventDefault();
    setFundError('');
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFundError('Enter an amount greater than 0.');
      return;
    }
    if (action === 'WITHDRAW' && convertedPreview > defaultBalance) {
      setFundError('Simulated withdrawal exceeds your current planned balance.');
      return;
    }
    onApplySimulatedFunding(method, action, numericAmount, inputCurrency, note.trim());
    setNote('');
  };

  const handleSavePhone = (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneSavedMsg('');
    setSmsResult(null);
    const cleaned = phoneInput.replace(/[\s()-]/g, '').trim();
    if (!cleaned) {
      onChangeAlertPhone('');
      setPhoneSavedMsg('Phone number cleared from this browser.');
      return;
    }
    if (!E164_RE.test(cleaned)) {
      setPhoneSavedMsg('Use international format starting with +, e.g. +2547XXXXXXXX.');
      return;
    }
    onChangeAlertPhone(cleaned);
    setPhoneSavedMsg('Phone number saved on this device.');
  };

  const handleCopySms = async () => {
    try {
      await navigator.clipboard.writeText(smsText);
      setCopiedSms(true);
      setTimeout(() => setCopiedSms(false), 2000);
    } catch {
      setSmsResult({ ok: false, text: 'Clipboard access blocked. Select and copy the message box manually.' });
    }
  };

  const handleSendSmsTest = async () => {
    setSmsResult(null);
    if (!isPhoneValid) {
      setSmsResult({ ok: false, text: 'Save a valid international phone number first (e.g., +2547XXXXXXXX).' });
      return;
    }
    setSendingSms(true);
    try {
      const resp = await fetch('/api/sms-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: normalizedPhone, message: smsText }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; provider?: string; error?: string };
      if (!resp.ok) {
        setSmsResult({
          ok: false,
          text: payload.error || `SMS server returned ${resp.status}.`,
        });
        return;
      }
      setSmsResult({
        ok: true,
        text: `Alert sent to ${normalizedPhone} via ${payload.provider === 'africastalking' ? "Africa's Talking" : 'Twilio'}.`,
      });
    } catch {
      setSmsResult({ ok: false, text: 'Could not reach the SMS alert server. Check your connection.' });
    } finally {
      setSendingSms(false);
    }
  };

  const statusBadge = (status: HorizonAllocation['status']) => {
    if (status === 'READY') {
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    }
    if (status === 'PAUSED') {
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    }
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  };

  return (
    <div className="space-y-6">
      {/* Honest Custody Banner */}
      <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 sm:p-5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs leading-relaxed text-stone-700 dark:text-stone-200">
          <div className="font-semibold text-stone-900 dark:text-stone-100 text-sm">
            Real Live Market Feeds &amp; M-Pesa Daraja Setup
          </div>
          <p>
            Prices, signals, news countdowns, and KES/USD exchange rates now connect to live feeds when online. Real M-Pesa phone prompts require your registered <strong>Safaricom Daraja</strong> merchant keys in Settings &gt; Secrets — even with STK Push active, this app is not a licensed forex broker, so real-money trades must still be placed inside a regulated broker&apos;s official app.
          </p>
        </div>
      </div>

      {/* Section 1: Horizon Trade Allocation Planner */}
      <section className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              How Much You Can Trade — By Time Horizon
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              Calculated from your planned balance ({formatMoney(defaultBalance, baseCurrency)}), {riskPercent.toFixed(1)}% base risk, and the live Signal Alert Desk for {signalAlert.pair}.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Pair for trade budget"
              value={signalPair}
              onChange={(e) => onSelectSignalPair(e.target.value as ForexPair)}
              className="px-2.5 py-2 text-xs font-mono font-medium rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
            >
              {ALL_PAIRS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <span
              className={`px-2.5 py-1.5 text-[11px] font-mono font-semibold rounded border ${statusBadge(
                signalAlert.newsPaused ? 'PAUSED' : signalAlert.action === 'WAIT' ? 'WAIT' : 'READY',
              )}`}
            >
              {signalAlert.newsPaused ? 'NEWS PAUSE' : signalAlert.action}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {horizons.map((h) => (
            <div
              key={h.id}
              className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {h.label}
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">
                      {h.timeframeHint}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${statusBadge(h.status)}`}
                  >
                    {h.status}
                  </span>
                </div>

                <div className="pt-1">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Recommended risk / trade
                  </div>
                  <div className="text-2xl font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                    {formatMoney(h.tradeRiskAmount, baseCurrency)}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 mt-0.5">
                    {h.suggestedLots > 0 ? `${h.suggestedLots.toFixed(2)} lots max` : '0.00 lots (hold cash)'}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-1.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-stone-500 dark:text-stone-400">Period loss cap</span>
                  <span className="font-mono tabular-nums font-medium text-stone-800 dark:text-stone-200">
                    {formatMoney(h.maxPeriodRiskAmount, baseCurrency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500 dark:text-stone-400">Kept safe (reserve)</span>
                  <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {formatMoney(h.reserveSafeAmount, baseCurrency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500 dark:text-stone-400">Max setups</span>
                  <span className="font-mono tabular-nums text-stone-800 dark:text-stone-200">
                    {h.maxTrades}
                  </span>
                </div>
                <p className="text-stone-600 dark:text-stone-400 leading-relaxed pt-1">
                  {h.guidance}
                </p>
              </div>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-stone-500 dark:text-stone-400">
          These figures are risk-budget limits (not guaranteed profits). If the market is paused for news or votes are mixed, the planner holds your cash at 0 until alignment returns.
        </p>
      </section>

      {/* Section 2: Simulated Capital Funding + SMS Alert Setup side by side */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Simulated Funding Ledger */}
        <section className="xl:col-span-7 rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Simulated Funding Ledger (Paper Budget)
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Log how much you plan to deposit via M-Pesa, bank, or crypto to size all signals accurately. No real money moves here.
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-stone-500 dark:text-stone-400">Planned Balance</div>
              <div className="text-xl font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {formatMoney(defaultBalance, baseCurrency)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {METHOD_OPTIONS.map(({ id, label, icon: Icon }) => {
              const selected = method === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMethod(id)}
                  className={`flex flex-col items-start gap-1.5 p-2.5 rounded-md border text-left transition-colors ${
                    selected
                      ? 'border-amber-500 bg-amber-500/15 text-stone-900 dark:text-stone-100'
                      : 'border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/5'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${selected ? 'text-amber-600 dark:text-amber-400' : ''}`} />
                  <span className="text-xs font-medium leading-tight">{label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmitFunding} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">Action</label>
                <div className="grid grid-cols-2 rounded-md border border-stone-300 dark:border-white/15 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setAction('DEPOSIT')}
                    className={`py-2 text-xs font-semibold transition-colors ${
                      action === 'DEPOSIT'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-black/30 text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    + Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('WITHDRAW')}
                    className={`py-2 text-xs font-semibold transition-colors ${
                      action === 'WITHDRAW'
                        ? 'bg-rose-600 text-white'
                        : 'bg-white dark:bg-black/30 text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    − Remove
                  </button>
                </div>
              </div>

              <div className="sm:col-span-5">
                <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">Amount</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                  placeholder="5000"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">Input Currency</label>
                <select
                  value={inputCurrency}
                  onChange={(e) => setInputCurrency(e.target.value as AccountCurrency)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                >
                  {CURRENCY_LIST.map((cur) => (
                    <option key={cur} value={cur}>{cur}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-7">
                <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                  Note (optional — e.g. broker demo plan, never enter account numbers)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Monthly M-Pesa demo test budget"
                  className="w-full px-3 py-2 text-xs rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                />
              </div>

              <div className="sm:col-span-5 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors whitespace-nowrap"
                >
                  {action === 'DEPOSIT' ? 'Add Paper Funds' : 'Deduct Paper Funds'}
                </button>
                <button
                  type="button"
                  onClick={onResetSimulatedBalance}
                  title="Reset balance to default"
                  className="px-2.5 py-2 rounded-md border border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
              Preview: {action === 'DEPOSIT' ? '+' : '-'}{formatMoney(convertedPreview, baseCurrency)} ({ratesLive ? `Live FX: 1 USD = ${(activeRates.KES ?? 129.5).toFixed(2)} KES${ratesUpdatedAt ? ` · ${ratesUpdatedAt.slice(5, 16)}` : ''}` : 'Reference FX rate'})
            </div>

            {fundError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{fundError}</span>
              </div>
            )}
          </form>

          {/* Real Safaricom M-Pesa Daraja STK Push Panel */}
          {method === 'MPESA' && (
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    Real M-Pesa STK Push (Safaricom Daraja)
                  </div>
                  <p className="text-[11px] text-stone-600 dark:text-stone-400">
                    Sends a real M-Pesa PIN prompt to your phone once your Daraja merchant keys are configured.
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border shrink-0 ${
                    mpesaStatus.configured
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {!mpesaStatus.checked
                    ? 'CHECKING'
                    : mpesaStatus.configured
                      ? `LIVE (${mpesaStatus.env.toUpperCase()})`
                      : 'NEEDS DARAJA KEYS'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                    M-Pesa Phone Number
                  </label>
                  <input
                    type="tel"
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    placeholder="+2547XXXXXXXX"
                    className="w-full px-3 py-2 text-xs font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                    Amount (KES)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="150000"
                    step="1"
                    value={mpesaKesAmount}
                    onChange={(e) => setMpesaKesAmount(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div className="sm:col-span-4">
                  <button
                    type="button"
                    disabled={sendingStk}
                    onClick={() => void handleSendMpesaStk()}
                    className="w-full px-3 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    {sendingStk ? 'Sending Prompt...' : 'Send M-Pesa Prompt'}
                  </button>
                </div>
              </div>

              {stkResult && (
                <div
                  className={`rounded p-2.5 text-[11px] leading-relaxed border ${
                    stkResult.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {stkResult.text}
                </div>
              )}

              {!mpesaStatus.configured && mpesaStatus.missingKeys.length > 0 && (
                <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                  Missing server secrets: <span className="font-mono">{mpesaStatus.missingKeys.join(', ')}</span>. Register a Paybill/Till app on Safaricom Developer Portal (Daraja), then paste these into Settings &gt; Secrets to enable live phone prompts.
                </p>
              )}
            </div>
          )}

          {fundingLog.length > 0 && (
            <div className="pt-4 border-t border-stone-200 dark:border-white/10 space-y-2">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                Recent Simulated Ledger Entries
              </div>
              <div className="divide-y divide-stone-200 dark:divide-white/10 max-h-48 overflow-y-auto">
                {fundingLog.slice(0, 8).map((entry) => (
                  <div key={entry.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {entry.action === 'DEPOSIT' ? (
                        <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-stone-900 dark:text-stone-100 truncate">
                          {entry.method} · {entry.action === 'DEPOSIT' ? 'Paper Deposit' : 'Paper Withdrawal'}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                          {entry.note || `${formatMoney(entry.inputAmount, entry.inputCurrency)} entered`} · {entry.createdAt}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`font-mono font-semibold tabular-nums shrink-0 ${
                        entry.action === 'DEPOSIT'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {entry.action === 'DEPOSIT' ? '+' : '-'}
                      {formatMoney(entry.creditedAmount, entry.creditedCurrency)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* SMS & Phone Notification Setup */}
        <section className="xl:col-span-5 rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-500" />
                <span>SMS &amp; Phone Signal Alerts</span>
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Save your phone number on this device to prepare SMS alerts or trigger push notifications.
              </p>
            </div>
            <span
              className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border shrink-0 ${
                smsGatewayStatus.configured
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
              }`}
            >
              {!smsGatewayStatus.checked
                ? 'CHECKING'
                : smsGatewayStatus.configured
                  ? 'SMS LIVE'
                  : 'DRAFT / PUSH'}
            </span>
          </div>

          <form onSubmit={handleSavePhone} className="space-y-2">
            <label className="block text-[11px] text-stone-500 dark:text-stone-400">
              Your Mobile Number (saved locally in this browser only)
            </label>
            <div className="flex gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+2547XXXXXXXX"
                className="flex-1 px-3 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
              />
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
              >
                Save Number
              </button>
            </div>
            {phoneSavedMsg && (
              <p className="text-[11px] text-stone-600 dark:text-stone-300">{phoneSavedMsg}</p>
            )}
          </form>

          <div className="space-y-2 pt-1 text-xs">
            <div className="text-[11px] font-medium text-stone-500 dark:text-stone-400">Alert Triggers</div>
            {[
              { key: 'aligned' as const, label: 'BUY / SELL aligned (6+ of 10 models)' },
              { key: 'newsPause' as const, label: 'High-impact news pause warning' },
              { key: 'dailyCap' as const, label: 'Daily risk cap reached reminder' },
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-stone-700 dark:text-stone-300">{item.label}</span>
                <input
                  type="checkbox"
                  checked={smsTriggers[item.key]}
                  onChange={(e) =>
                    onChangeSmsTriggers({ ...smsTriggers, [item.key]: e.target.checked })
                  }
                  className="accent-emerald-500 w-4 h-4 rounded"
                />
              </label>
            ))}
          </div>

          <div className="rounded-md border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-black/30 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                Live SMS Preview
              </span>
              <button
                type="button"
                onClick={() => void handleCopySms()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline"
              >
                {copiedSms ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSms ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="text-[11px] font-mono whitespace-pre-wrap leading-relaxed text-stone-800 dark:text-stone-200">
              {smsText}
            </pre>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onEnableNotifications}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{notifStatus === 'granted' ? 'Push Alerts Active' : 'Enable Push Alert'}</span>
            </button>

            {smsHref ? (
              <a
                href={smsHref}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Open SMS Draft</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-stone-200 dark:bg-white/10 text-stone-400 cursor-not-allowed"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Save Phone for Draft</span>
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={sendingSms}
            onClick={() => void handleSendSmsTest()}
            className="w-full px-3 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 disabled:opacity-50"
          >
            {sendingSms ? 'Sending via SMS Gateway...' : 'Send Automatic Test SMS (Requires Gateway Key)'}
          </button>

          {smsResult && (
            <div
              className={`rounded-md p-2.5 text-[11px] leading-relaxed border ${
                smsResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
              }`}
            >
              {smsResult.text}
            </div>
          )}

          {!smsGatewayStatus.configured && (
            <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
              Automatic background texts are not yet connected. To send real texts automatically to a Kenyan (+254) or global number, add <strong>Africa&apos;s Talking</strong> or <strong>Twilio</strong> credentials in Settings &gt; Secrets. Until then, use <strong>Push Alerts</strong> or <strong>Open SMS Draft</strong>.
            </p>
          )}
        </section>
      </div>

      {/* Section 3: Real-Money Broker Deposit Comparison Guide */}
      <section className="rounded-lg border border-stone-200 dark:border-white/10 theme-surface p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            How to Fund a Regulated Broker Directly
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Compare common deposit rails before sending real money inside your own licensed broker portal (CMA, FCA, ASIC, or CySEC).
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-stone-200 dark:border-white/10 text-stone-500 dark:text-stone-400">
                <th className="py-2.5 pr-4 font-medium">Payment Method</th>
                <th className="py-2.5 pr-4 font-medium">Typical Speed</th>
                <th className="py-2.5 pr-4 font-medium">Typical Fee</th>
                <th className="py-2.5 pr-4 font-medium">Common Minimum</th>
                <th className="py-2.5 font-medium">Safety Checklist</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-white/10">
              {BROKER_GUIDE_ROWS.map((row) => (
                <tr key={row.method} className="text-stone-700 dark:text-stone-300">
                  <td className="py-3 pr-4 font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                    {row.method}
                  </td>
                  <td className="py-3 pr-4 font-mono whitespace-nowrap">{row.speed}</td>
                  <td className="py-3 pr-4 font-mono whitespace-nowrap">{row.fees}</td>
                  <td className="py-3 pr-4 font-mono whitespace-nowrap">{row.typicalMin}</td>
                  <td className="py-3 text-stone-600 dark:text-stone-400">{row.check}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
