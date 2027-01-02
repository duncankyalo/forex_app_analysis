import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  FileCheck2,
  Landmark,
  Link2,
  RefreshCw,
  Scale,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import {
  MARKET_CATEGORIES,
  MARKET_INSTRUMENTS,
  formatInstrumentPrice,
  getInstrumentSpec,
} from '../lib/marketCatalog';
import type { LiveMarketPayload } from '../lib/liveMarket';

type BrokerSubTab = 'accounts' | 'api' | 'kyc' | 'wallet' | 'compliance';

interface BrokerAccountProfile {
  id: string;
  label: string;
  tier: string;
  leverageCap: string;
  spreadNote: string;
  commission: string;
  minDepositUsd: number;
  swapMode: string;
  stopOut: string;
}

const BROKER_ACCOUNTS: BrokerAccountProfile[] = [
  { id: 'std', label: 'Standard STP', tier: 'Retail', leverageCap: '1:100', spreadNote: 'From 1.1 pips', commission: '$0 / lot', minDepositUsd: 100, swapMode: 'Standard overnight', stopOut: '50% (Call 100%)' },
  { id: 'ecn', label: 'Raw ECN', tier: 'Active', leverageCap: '1:100', spreadNote: 'From 0.1 pips', commission: '$7 round-turn', minDepositUsd: 500, swapMode: 'Standard overnight', stopOut: '50% (Call 100%)' },
  { id: 'islamic', label: 'Swap-Free', tier: 'No Overnight', leverageCap: '1:50', spreadNote: 'From 1.4 pips', commission: '$0 / lot', minDepositUsd: 200, swapMode: 'Zero swap (admin fee >5d)', stopOut: '50% (Call 100%)' },
  { id: 'micro', label: 'Micro / Cent', tier: 'Starter Live', leverageCap: '1:50', spreadNote: 'From 1.3 pips', commission: '$0 / lot', minDepositUsd: 25, swapMode: 'Standard overnight', stopOut: '50% (Call 100%)' },
  { id: 'demo', label: 'Practice Demo', tier: 'Risk-Free', leverageCap: '1:100', spreadNote: 'Live quote feed', commission: '$0 / lot', minDepositUsd: 0, swapMode: 'Simulated', stopOut: '50% (Call 100%)' },
];

interface SandboxOrder {
  id: string;
  accountId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  lots: number;
  price: number;
  sl: string;
  tp: string;
  status: 'SANDBOX_OPEN' | 'SANDBOX_CLOSED';
  timestamp: string;
}

interface SandboxLedgerEntry {
  id: string;
  rail: 'M-Pesa' | 'Bank Wire' | 'Card' | 'Crypto';
  type: 'DEPOSIT' | 'WITHDRAWAL';
  amountUsd: number;
  amountKes: number;
  status: 'SANDBOX_RECORDED';
  createdAt: string;
}

interface CTraderStatusResponse {
  configured: boolean;
  env?: string;
  allowLive?: boolean;
  missingKeys?: string[];
}

interface PepperstoneAccountSnapshot {
  balance?: number;
  equity?: number;
  freeMargin?: number;
  currency?: string;
  isLive?: boolean;
  positions?: Array<{
    positionId: number;
    symbol?: string;
    side?: string;
    volumeLots?: number;
    volumeCents?: number;
    entryPrice?: number;
    unrealizedPnl?: number;
  }>;
}

interface BrokerDeskViewProps {
  liveMarket: LiveMarketPayload | null;
  accessToken: string | null;
  onNotify?: (msg: string) => void;
}

const KYC_ITEMS = [
  { id: 'identity', title: 'Government Identity Check', detail: 'Verified via licensed KYC partner (no raw ID scans stored in this app).' },
  { id: 'address', title: 'Proof of Residence (<90 days)', detail: 'Utility bill or bank statement verified through regulated onboarding partner.' },
  { id: 'funds', title: 'Source of Funds & Income Band', detail: 'Standard AML suitability check required before real-money custody.' },
  { id: 'appropriateness', title: 'CFDs & FX Appropriateness Quiz', detail: 'Confirms understanding of margin calls, slippage, and loss risk.' },
  { id: 'pep', title: 'PEP & Sanctions Screening', detail: 'Automated watch-list screening mandated by CMA Kenya, FSCA, and CySEC.' },
];

export function BrokerDeskView({ liveMarket, accessToken, onNotify }: BrokerDeskViewProps) {
  const [subTab, setSubTab] = useState<BrokerSubTab>('accounts');
  const [accountId, setAccountId] = useState<string>('demo');
  const [heroBroken, setHeroBroken] = useState(false);

  // Order ticket state (all 27 live instruments)
  const [selectedSymbol, setSelectedSymbol] = useState<string>('EUR/USD');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [lots, setLots] = useState<string>('0.10');
  const [sl, setSl] = useState<string>('');
  const [tp, setTp] = useState<string>('');
  const [orders, setOrders] = useState<SandboxOrder[]>([]);

  // Live API bridge state (uses existing server-side /api/pepperstone/* routes)
  const [ctraderStatus, setCtraderStatus] = useState<CTraderStatusResponse | null>(null);
  const [ctraderSnapshot, setCtraderSnapshot] = useState<PepperstoneAccountSnapshot | null>(null);
  const [bridgeLoading, setBridgeLoading] = useState(false);
  const [bridgeError, setBridgeError] = useState('');

  // KYC workflow checklist (strictly non-PII status flags)
  const [kycChecked, setKycChecked] = useState<Record<string, boolean>>({});

  // Sandbox wallet ledger
  const [walletRail, setWalletRail] = useState<'M-Pesa' | 'Bank Wire' | 'Card' | 'Crypto'>('M-Pesa');
  const [walletAmountUsd, setWalletAmountUsd] = useState<string>('100');
  const [walletLedger, setWalletLedger] = useState<SandboxLedgerEntry[]>([]);

  const activeAccount = useMemo(
    () => BROKER_ACCOUNTS.find((a) => a.id === accountId) ?? BROKER_ACCOUNTS[4],
    [accountId],
  );
  const usdKesRate =
    liveMarket?.rates?.KES && liveMarket.rates.KES > 40 ? liveMarket.rates.KES : 129.0;
  const activeSpec = getInstrumentSpec(selectedSymbol);
  const coreLiveQuote = activeSpec.corePair
    ? liveMarket?.latestPrices?.[activeSpec.corePair] ?? 0
    : 0;
  const [fetchedCatalogQuote, setFetchedCatalogQuote] = useState<{ symbol: string; price: number } | null>(null);

  useEffect(() => {
    if (activeSpec.corePair) {
      setFetchedCatalogQuote(null);
      return;
    }
    let active = true;
    fetch(`/api/market-catalog-quote?symbol=${encodeURIComponent(selectedSymbol)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { price?: number; available?: boolean } | null) => {
        if (!active || !data?.available || !data.price || data.price <= 0) return;
        setFetchedCatalogQuote({ symbol: selectedSymbol, price: data.price });
      })
      .catch(() => {
        // leave unavailable
      });
    return () => {
      active = false;
    };
  }, [activeSpec.corePair, selectedSymbol]);

  const liveQuote = activeSpec.corePair
    ? coreLiveQuote
    : fetchedCatalogQuote?.symbol === selectedSymbol
      ? fetchedCatalogQuote.price
      : 0;

  const loadBridgeStatus = useCallback(async () => {
    setBridgeLoading(true);
    setBridgeError('');
    try {
      const resp = await fetch('/api/pepperstone/status', { cache: 'no-store' });
      const data = (await resp.json().catch(() => ({}))) as CTraderStatusResponse;
      setCtraderStatus(data);
      if (data.configured && accessToken) {
        const accResp = await fetch('/api/pepperstone/account', {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (accResp.ok) {
          const snap = (await accResp.json()) as PepperstoneAccountSnapshot;
          setCtraderSnapshot(snap);
        } else {
          const err = (await accResp.json().catch(() => ({}))) as { error?: string };
          setBridgeError(err.error || 'Could not sync broker account.');
        }
      }
    } catch {
      setBridgeError('Could not reach broker bridge endpoint.');
    } finally {
      setBridgeLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    if (subTab === 'api' && !ctraderStatus) {
      void loadBridgeStatus();
    }
  }, [subTab, ctraderStatus, loadBridgeStatus]);

  const handleSubmitSandboxOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const numericLots = Number(lots);
    if (!Number.isFinite(numericLots) || numericLots <= 0 || numericLots > 20) {
      onNotify?.('Enter a valid lot size between 0.01 and 20.00.');
      return;
    }
    if (!liveQuote || liveQuote <= 0) {
      onNotify?.(`Live quote unavailable for ${selectedSymbol}. Wait for feed before staging order.`);
      return;
    }
    const entry: SandboxOrder = {
      id: `SBX-${Date.now().toString(36).toUpperCase()}`,
      accountId: activeAccount.id,
      symbol: selectedSymbol,
      side,
      lots: numericLots,
      price: liveQuote,
      sl: sl.trim() || '—',
      tp: tp.trim() || '—',
      status: 'SANDBOX_OPEN',
      timestamp: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    setOrders((prev) => [entry, ...prev]);
    onNotify?.(`Staged ${side} ${numericLots} ${selectedSymbol} on ${activeAccount.label} (Sandbox)`);
  };

  const handleExportBlotterCsv = () => {
    const header = ['OrderID', 'Account', 'Symbol', 'Side', 'Lots', 'LiveRefPrice', 'SL', 'TP', 'Status', 'Time'];
    const rows = orders.map((o) =>
      [o.id, o.accountId, o.symbol, o.side, o.lots, o.price, o.sl, o.tp, o.status, o.timestamp]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const csv = [header.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aitken-trade-broker-blotter-sandbox.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify?.('Exported blotter CSV');
  };

  const handleRecordWalletAction = (type: 'DEPOSIT' | 'WITHDRAWAL') => {
    const amt = Number(walletAmountUsd);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify?.('Enter a valid amount in USD.');
      return;
    }
    const entry: SandboxLedgerEntry = {
      id: `WAL-${Date.now().toString(36).toUpperCase()}`,
      rail: walletRail,
      type,
      amountUsd: amt,
      amountKes: Math.round(amt * usdKesRate),
      status: 'SANDBOX_RECORDED',
      createdAt: new Date().toLocaleString('en-GB'),
    };
    setWalletLedger((prev) => [entry, ...prev]);
    onNotify?.(`Recorded sandbox ${type.toLowerCase()} via ${walletRail} (no real funds moved)`);
  };

  const completedKycCount = KYC_ITEMS.filter((i) => kycChecked[i.id]).length;
  const sandboxBalance = walletLedger.reduce(
    (sum, item) => sum + (item.type === 'DEPOSIT' ? item.amountUsd : -item.amountUsd),
    1000,
  );

  return (
    <div className="space-y-6 pb-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-xl border border-stone-200 dark:border-white/10 bg-stone-900 text-stone-100 min-h-[220px] flex items-end">
        {!heroBroken && (
          <img
            src="/src/assets/images/broker_vault_hero_1798877297222.jpg"
            alt="Aitken Trade Broker Desk"
            referrerPolicy="no-referrer"
            onError={() => setHeroBroken(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-50"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#09110e]/95 via-[#09110e]/70 to-[#09110e]/35"
        />
        <div className="relative z-10 w-full p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-300">
              <Landmark className="w-3.5 h-3.5" />
              <span>Live Broker Desk &amp; API Bridge</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              Brokerage Console
            </h1>
            <p className="text-sm text-stone-200/90 leading-relaxed max-w-xl">
              Full broker-grade workflow across accounts, order blotter, KYC checklist, payment rails,
              and official third-party broker API connectivity.
            </p>
          </div>
          <div className="text-xs font-mono text-stone-200/90 shrink-0 tabular-nums">
            <div>Active Profile: <strong className="text-amber-300">{activeAccount.label}</strong></div>
            <div>Margin Call 100% · Stop-Out 50%</div>
          </div>
        </div>
      </section>

      {/* Honest Regulatory Notice Banner */}
      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-stone-800 dark:text-stone-100 leading-relaxed space-y-1">
          <p className="font-semibold">
            Honest Legal Notice: Aitken Trade is software, not a licensed deposit-taking broker.
          </p>
          <p className="text-stone-700 dark:text-stone-300">
            Holding real client funds legally requires regulatory licensing (e.g., CMA Kenya, FSCA,
            CySEC, or FCA), segregated trust banks, AML/KYC officers, and audits. Real-life trades
            execute safely through your own regulated broker via the official server-side API bridge
            (Pepperstone cTrader Open API). Wallet entries and staged orders below are strictly{' '}
            <strong>sandbox workflow previews</strong> until a licensed broker or PSP is attached.
          </p>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-stone-200 dark:border-white/10 overflow-x-auto">
        {(
          [
            { id: 'accounts', label: 'Accounts & Execution', icon: Building2 },
            { id: 'api', label: 'Live API Bridge', icon: Link2 },
            { id: 'kyc', label: 'KYC & Onboarding', icon: FileCheck2 },
            { id: 'wallet', label: 'Wallet & Rails', icon: Wallet },
            { id: 'compliance', label: 'Compliance & Licensing', icon: Scale },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-300'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. Accounts & Execution */}
      {subTab === 'accounts' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {BROKER_ACCOUNTS.map((acc) => {
              const selected = acc.id === activeAccount.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setAccountId(acc.id)}
                  className={`text-left rounded-lg border p-4 transition-colors space-y-1.5 ${
                    selected
                      ? 'border-emerald-600 bg-emerald-600/10 dark:border-emerald-400 dark:bg-emerald-500/15'
                      : 'border-stone-200 dark:border-white/10 theme-surface hover:border-stone-300 dark:hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">{acc.label}</span>
                    <span className="text-[10px] font-mono text-stone-500 dark:text-stone-400">{acc.tier}</span>
                  </div>
                  <div className="text-xs text-stone-600 dark:text-stone-300 font-mono tabular-nums">
                    {acc.spreadNote} · {acc.commission}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Cap {acc.leverageCap} · Min ${acc.minDepositUsd}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSubmitSandboxOrder}
              className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-stone-900 dark:text-stone-50">
                  Order Ticket
                </h2>
                <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                  Sandbox Preview
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300">
                  Instrument ({MARKET_INSTRUMENTS.length} live symbols)
                </label>
                <select
                  value={selectedSymbol}
                  onChange={(e) => setSelectedSymbol(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                >
                  {MARKET_CATEGORIES.map((cat) => (
                    <optgroup key={cat.id} label={cat.title}>
                      {MARKET_INSTRUMENTS.filter((m) => m.category === cat.id).map((m) => (
                        <option key={m.symbol} value={m.symbol}>
                          {m.symbol} — {m.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <div className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  Live Reference: <strong className="text-stone-900 dark:text-stone-100">{formatInstrumentPrice(liveQuote, selectedSymbol)}</strong> · Typical spread {activeSpec.typicalSpread}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSide('BUY')}
                  className={`py-2.5 text-sm font-semibold rounded-md border transition-colors ${
                    side === 'BUY'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SELL')}
                  className={`py-2.5 text-sm font-semibold rounded-md border transition-colors ${
                    side === 'SELL'
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  SELL
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] text-stone-500 dark:text-stone-400">Lots</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="20"
                    value={lots}
                    onChange={(e) => setLots(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-stone-500 dark:text-stone-400">Stop Loss</label>
                  <input
                    type="text"
                    value={sl}
                    onChange={(e) => setSl(e.target.value)}
                    placeholder="Price"
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-stone-500 dark:text-stone-400">Take Profit</label>
                  <input
                    type="text"
                    value={tp}
                    onChange={(e) => setTp(e.target.value)}
                    placeholder="Price"
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-md bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold transition-colors"
              >
                Stage Order on {activeAccount.label}
              </button>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                Real-money executions require a configured broker API bridge (next tab) or manual confirmation inside your regulated broker terminal.
              </p>
            </form>

            <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-white/10 theme-surface overflow-hidden">
              <div className="px-5 py-4 border-b border-stone-200 dark:border-white/10 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-semibold text-stone-900 dark:text-stone-50">
                    Order Blotter
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {activeAccount.label} · {activeAccount.swapMode} · {activeAccount.stopOut}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportBlotterCsv}
                  disabled={orders.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/5 disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
              {orders.length === 0 ? (
                <div className="p-8 text-sm text-stone-500 dark:text-stone-400">
                  No staged orders yet. Pick an instrument and stage a sandbox ticket to test account terms and blotter exports.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-white/10 text-stone-500 uppercase">
                        <th className="text-left px-4 py-2.5">Symbol</th>
                        <th className="text-left px-3 py-2.5">Side</th>
                        <th className="text-right px-3 py-2.5">Lots</th>
                        <th className="text-right px-3 py-2.5">Price</th>
                        <th className="text-right px-3 py-2.5">SL / TP</th>
                        <th className="text-right px-4 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200/80 dark:divide-white/10 tabular-nums">
                      {orders.map((o) => (
                        <tr key={o.id}>
                          <td className="px-4 py-2.5 font-semibold text-stone-900 dark:text-stone-100">{o.symbol}</td>
                          <td className={`px-3 py-2.5 font-semibold ${o.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {o.side}
                          </td>
                          <td className="px-3 py-2.5 text-right">{o.lots.toFixed(2)}</td>
                          <td className="px-3 py-2.5 text-right">{formatInstrumentPrice(o.price, o.symbol)}</td>
                          <td className="px-3 py-2.5 text-right text-stone-500">{o.sl} / {o.tp}</td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setOrders((prev) =>
                                  prev.map((row) =>
                                    row.id === o.id ? { ...row, status: 'SANDBOX_CLOSED' } : row,
                                  ),
                                )
                              }
                              className="text-amber-700 dark:text-amber-400 hover:underline"
                            >
                              {o.status === 'SANDBOX_OPEN' ? 'Close' : 'Closed'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Live API Bridge */}
      {subTab === 'api' && (
        <div className="rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-6 space-y-5 max-w-3xl">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-50">
                Pepperstone cTrader Open API Bridge
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                Connect your own regulated Pepperstone account using server-side credentials.
                Nothing secret ever leaves the server or enters browser storage.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadBridgeStatus()}
              disabled={bridgeLoading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/5 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${bridgeLoading ? 'animate-spin' : ''}`} />
              <span>Check Status</span>
            </button>
          </div>

          {bridgeError && (
            <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
              {bridgeError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-stone-200 dark:border-white/10 py-4 text-xs font-mono">
            <div>
              <div className="text-stone-500 font-sans">Bridge Status</div>
              <div className={`text-sm font-semibold mt-0.5 ${ctraderStatus?.configured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {ctraderStatus ? (ctraderStatus.configured ? 'Configured' : 'Not Configured') : 'Checking...'}
              </div>
            </div>
            <div>
              <div className="text-stone-500 font-sans">Environment</div>
              <div className="text-sm font-semibold mt-0.5 uppercase">
                {ctraderStatus?.env || 'demo'}
              </div>
            </div>
            <div>
              <div className="text-stone-500 font-sans">Live Execution Guard</div>
              <div className="text-sm font-semibold mt-0.5">
                {ctraderStatus?.allowLive ? 'Allowed (Live)' : 'Locked to Demo'}
              </div>
            </div>
          </div>

          {ctraderStatus && !ctraderStatus.configured && (
            <div className="space-y-2 text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
              <p className="font-semibold text-stone-900 dark:text-stone-100">
                Missing server secrets: {(ctraderStatus.missingKeys || []).join(', ')}
              </p>
              <p>
                Add <code className="font-mono">CTRADER_CLIENT_ID</code>,{' '}
                <code className="font-mono">CTRADER_CLIENT_SECRET</code>,{' '}
                <code className="font-mono">CTRADER_ACCESS_TOKEN</code>, and{' '}
                <code className="font-mono">CTRADER_ACCOUNT_ID</code> in your server environment
                Secrets. Leave <code className="font-mono">CTRADER_ALLOW_LIVE=&quot;false&quot;</code>{' '}
                until demo execution passes every check.
              </p>
            </div>
          )}

          {ctraderSnapshot && (
            <div className="grid grid-cols-3 gap-4 text-xs font-mono tabular-nums pt-2">
              <div>
                <div className="text-stone-500 font-sans">Balance</div>
                <div className="text-lg font-semibold">{ctraderSnapshot.balance?.toFixed(2) ?? '—'} {ctraderSnapshot.currency || 'USD'}</div>
              </div>
              <div>
                <div className="text-stone-500 font-sans">Equity</div>
                <div className="text-lg font-semibold">{ctraderSnapshot.equity?.toFixed(2) ?? '—'}</div>
              </div>
              <div>
                <div className="text-stone-500 font-sans">Free Margin</div>
                <div className="text-lg font-semibold">{ctraderSnapshot.freeMargin?.toFixed(2) ?? '—'}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. KYC & Onboarding */}
      {subTab === 'kyc' && (
        <div className="rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-6 space-y-5 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-50">
                Client Verification Checklist
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
                Partner-ready onboarding flow. Do <strong>not</strong> upload real ID scans or bank passwords here.
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
              {completedKycCount} / {KYC_ITEMS.length} Ready
            </div>
          </div>

          <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${(completedKycCount / KYC_ITEMS.length) * 100}%` }}
            />
          </div>

          <div className="divide-y divide-stone-200 dark:divide-white/10">
            {KYC_ITEMS.map((item) => {
              const done = Boolean(kycChecked[item.id]);
              return (
                <label
                  key={item.id}
                  className="py-4 flex items-start gap-3 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={(e) =>
                      setKycChecked((prev) => ({ ...prev, [item.id]: e.target.checked }))
                    }
                    className="mt-1 h-4 w-4 accent-emerald-600 shrink-0"
                  />
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-stone-900 dark:text-stone-100 flex items-center gap-2">
                      <span>{item.title}</span>
                      {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
                    </div>
                    <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Wallet & Rails */}
      {subTab === 'wallet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-6 space-y-4">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Sandbox Ledger Only
              </div>
              <h2 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-50 mt-0.5">
                Segregated Wallet Preview
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-400 mt-1">
                Simulated balance: <strong className="font-mono tabular-nums">${sandboxBalance.toLocaleString()}</strong>{' '}
                (approx. KSh {Math.round(sandboxBalance * usdKesRate).toLocaleString()}).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['M-Pesa', 'Bank Wire', 'Card', 'Crypto'] as const).map((rail) => (
                <button
                  key={rail}
                  type="button"
                  onClick={() => setWalletRail(rail)}
                  className={`py-2 text-xs font-medium rounded-md border transition-colors ${
                    walletRail === rail
                      ? 'border-emerald-600 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300'
                      : 'border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  {rail}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-stone-600 dark:text-stone-300">
                Amount (USD · converts at 1 USD ≈ KSh {usdKesRate.toFixed(2)})
              </label>
              <input
                type="number"
                min="1"
                value={walletAmountUsd}
                onChange={(e) => setWalletAmountUsd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleRecordWalletAction('DEPOSIT')}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold rounded-md bg-emerald-700 hover:bg-emerald-600 text-white"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Log Sandbox Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => handleRecordWalletAction('WITHDRAWAL')}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold rounded-md border border-stone-300 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/5"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Log Sandbox Withdraw</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-white/10 theme-surface overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 dark:border-white/10">
              <h3 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                Sandbox Transaction Log
              </h3>
            </div>
            {walletLedger.length === 0 ? (
              <div className="p-6 text-sm text-stone-500 dark:text-stone-400">
                No sandbox movements recorded yet. Real deposits/withdrawals must be done inside your licensed broker portal.
              </div>
            ) : (
              <div className="divide-y divide-stone-200/80 dark:divide-white/10 text-xs font-mono tabular-nums">
                {walletLedger.map((tx) => (
                  <div key={tx.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-semibold text-stone-900 dark:text-stone-100">
                        {tx.type} · {tx.rail}
                      </div>
                      <div className="text-[11px] text-stone-500">{tx.createdAt}</div>
                    </div>
                    <div className="text-right">
                      <div className={tx.type === 'DEPOSIT' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                        {tx.type === 'DEPOSIT' ? '+' : '−'}${tx.amountUsd.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-stone-500">KSh {tx.amountKes.toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Compliance & Licensing */}
      {subTab === 'compliance' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[
            {
              title: 'Risk Disclosure & Negative Balance Protection',
              body: 'Margined FX and CFDs carry high risk of rapid capital loss. Regulated retail brokers segregate client equity, publish transparent margin-call levels (typically 100%) and stop-outs (50%), and enforce negative-balance protection for retail accounts.',
            },
            {
              title: 'Best Execution & Conflict of Interest',
              body: 'A legit brokerage documents liquidity venues, median execution speeds, slippage symmetry (positive and negative), and whether it operates as agency (STP/ECN) or principal market maker.',
            },
            {
              title: 'Route A — Introducing Broker (Fastest Legal Path)',
              body: 'Partner with an already licensed broker (CMA Kenya / FSCA / CySEC). Clients register and deposit strictly with the regulated broker; you supply Aitken Trade analytics, education, and journaling.',
            },
            {
              title: 'Route B/C — White-Label or Full License',
              body: 'Launching your own licensed brokerage requires statutory paid-up capital reserves, appointed compliance & AML officers, audited segregated trust bank accounts, and external legal counsel. See the Budgets tab inside Field Library for planning ranges.',
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-xl border border-stone-200 dark:border-white/10 theme-surface p-6 space-y-2"
            >
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <h3 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                  {card.title}
                </h3>
              </div>
              <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                {card.body}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
