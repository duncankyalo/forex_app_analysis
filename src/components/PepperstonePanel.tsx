import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Lock,
  OctagonX,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { Direction, ForexPair } from '../types/trading';
import { formatPrice } from '../lib/forexMath';

interface PepperstoneStatus {
  configured: boolean;
  missingKeys: string[];
  env: 'demo' | 'live';
  allowLive: boolean;
  wsUrl: string;
  accountIdHint: string;
}

interface PepperstonePosition {
  positionId: number;
  symbolName: string;
  pair: string;
  side: 'BUY' | 'SELL';
  volumeCents: number;
  lots: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openTimestamp: number;
  swap: number;
}

interface PepperstoneAccountSnapshot {
  env: 'demo' | 'live';
  isLiveAccount: boolean;
  accountId: number;
  balance: number;
  leveragePct: number;
  moneyDigits: number;
  brokerTitle: string;
  positions: PepperstonePosition[];
  updatedAt: string;
}

interface PepperstonePanelProps {
  accessToken: string | null;
  signalPair: ForexPair;
  orderSide: Direction;
  lots: number;
  slPips: number;
  tpPips: number;
}

function formatOpenTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  return d.toISOString().slice(11, 19) + ' UTC';
}

export function PepperstonePanel({
  accessToken,
  signalPair,
  orderSide,
  lots,
  slPips,
  tpPips,
}: PepperstonePanelProps) {
  const [status, setStatus] = useState<PepperstoneStatus | null>(null);
  const [account, setAccount] = useState<PepperstoneAccountSnapshot | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [closingId, setClosingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const r = await fetch('/api/pepperstone/status', { cache: 'no-store' });
      if (r.ok) {
        const data = (await r.json()) as PepperstoneStatus;
        setStatus(data);
      }
    } catch {
      // keep silent on transient fetch error
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 5000);
  };

  const handleSyncAccount = useCallback(async () => {
    if (!accessToken) {
      setError('Unlock Aitken Trade first to sync your Pepperstone account.');
      return;
    }
    setError('');
    setSyncing(true);
    try {
      const r = await fetch('/api/pepperstone/account', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = (await r.json()) as PepperstoneAccountSnapshot & { error?: string };
      if (!r.ok) {
        setError(data.error || 'Could not sync Pepperstone account.');
        return;
      }
      setAccount(data);
      flashNotice(
        `Synced ${data.brokerTitle} ${data.isLiveAccount ? 'LIVE' : 'DEMO'} account #${String(data.accountId).slice(-4)}.`,
      );
    } catch {
      setError('Network error while connecting to Pepperstone cTrader API.');
    } finally {
      setSyncing(false);
    }
  }, [accessToken]);

  const handleSendOrder = async () => {
    if (!accessToken) {
      setError('Unlock Aitken Trade first to send a protected demo order.');
      return;
    }
    setError('');
    setPlacing(true);
    try {
      const r = await fetch('/api/pepperstone/demo-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          pair: signalPair,
          side: orderSide,
          lots: Math.min(5, Math.max(0.01, Number(lots.toFixed(2)))),
          stopLossPips: Math.min(500, Math.max(3, Math.round(slPips))),
          takeProfitPips: Math.min(1000, Math.max(5, Math.round(tpPips))),
        }),
      });
      const data = (await r.json()) as {
        ok?: boolean;
        error?: string;
        pair?: string;
        side?: string;
        lots?: number;
        executionType?: string | number;
      };
      if (!r.ok || !data.ok) {
        setError(data.error || 'Pepperstone rejected the demo order.');
        return;
      }
      flashNotice(
        `Demo order sent: ${data.side} ${data.lots} lots ${data.pair} with SL ${slPips}p / TP ${tpPips}p.`,
      );
      await handleSyncAccount();
    } catch {
      setError('Network error while sending order to Pepperstone.');
    } finally {
      setPlacing(false);
    }
  };

  const handleKillPosition = async (pos: PepperstonePosition) => {
    if (!accessToken) {
      setError('Unlock Aitken Trade first to close positions.');
      return;
    }
    setError('');
    setClosingId(pos.positionId);
    try {
      const r = await fetch('/api/pepperstone/close-position', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          positionId: pos.positionId,
          volumeCents: pos.volumeCents,
        }),
      });
      const data = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !data.ok) {
        setError(data.error || `Could not close position #${pos.positionId}.`);
        return;
      }
      flashNotice(`Killed ${pos.side} ${pos.pair} (#${pos.positionId}) on Pepperstone.`);
      await handleSyncAccount();
    } catch {
      setError('Network error while closing position on Pepperstone.');
    } finally {
      setClosingId(null);
    }
  };

  const isConfigured = Boolean(status?.configured);
  const envLabel = status?.env === 'live' && status.allowLive ? 'LIVE' : 'DEMO ONLY';

  return (
    <div className="pt-3 border-t border-stone-200 dark:border-white/10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-800 dark:text-stone-100">
            <Lock className="w-3.5 h-3.5 text-amber-500" />
            Pepperstone cTrader Direct Connector
          </span>
          <span
            className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
              isConfigured
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
            }`}
          >
            {loadingStatus ? 'CHECKING...' : isConfigured ? `CONNECTED · ${envLabel}` : `SETUP NEEDED · ${envLabel}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://openapi.ctrader.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-700 dark:text-stone-200 hover:opacity-90 whitespace-nowrap"
          >
            <KeyRound className="w-3 h-3 text-amber-500" />
            <span>cTrader API Portal</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
          {isConfigured && (
            <button
              type="button"
              onClick={() => void handleSyncAccount()}
              disabled={syncing || !accessToken}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded bg-stone-900 dark:bg-white/10 text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync Account'}</span>
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!isConfigured ? (
        <div className="rounded-md border border-stone-200 dark:border-white/10 bg-white dark:bg-black/30 p-3.5 space-y-2.5 text-xs text-stone-700 dark:text-stone-300">
          <div className="font-semibold text-stone-900 dark:text-stone-100">
            Connect your Pepperstone cTrader Demo account in 3 steps:
          </div>
          <ol className="list-decimal list-inside space-y-1.5 text-[11px] leading-relaxed">
            <li>
              Sign in at{' '}
              <a
                href="https://openapi.ctrader.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-amber-600 dark:text-amber-400 underline"
              >
                openapi.ctrader.com
              </a>{' '}
              and create a free app to get your Client ID &amp; Client Secret.
            </li>
            <li>
              In the portal playground, link your <strong>Pepperstone cTrader Demo</strong> account and generate an Access Token.
            </li>
            <li>
              Add these keys in workspace <strong>Secrets</strong> (never pasted in chat):{' '}
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-white/10 text-stone-900 dark:text-stone-100">
                CTRADER_CLIENT_ID
              </span>
              ,{' '}
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-white/10 text-stone-900 dark:text-stone-100">
                CTRADER_CLIENT_SECRET
              </span>
              ,{' '}
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-white/10 text-stone-900 dark:text-stone-100">
                CTRADER_ACCESS_TOKEN
              </span>{' '}
              (optional:{' '}
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-white/10 text-stone-900 dark:text-stone-100">
                CTRADER_ACCOUNT_ID
              </span>
              ).
            </li>
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200 dark:border-white/10 text-[11px] text-stone-500 dark:text-stone-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              Locked to <strong>DEMO</strong> by default (<code className="font-mono">CTRADER_ALLOW_LIVE=false</code>).
            </span>
            <span>Deposits &amp; withdrawals always stay inside the official Pepperstone app.</span>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-emerald-500/25 bg-emerald-500/[0.04] dark:bg-emerald-950/15 p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-[11px] text-stone-500 dark:text-stone-400">
                {account
                  ? `${account.brokerTitle} #${String(account.accountId).slice(-4)} · ${account.isLiveAccount ? 'LIVE' : 'DEMO'} · Leverage 1:${Math.round(account.leveragePct)}`
                  : `Ready to sync (${status?.accountIdHint === 'auto' ? 'auto-select demo account' : status?.accountIdHint})`}
              </div>
              <div className="text-lg font-mono font-bold tabular-nums text-stone-900 dark:text-stone-100">
                {account ? `$${account.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'Tap Sync Account'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSendOrder()}
              disabled={placing || !accessToken}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold text-white transition-colors disabled:opacity-50 whitespace-nowrap ${
                orderSide === 'SELL' ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {placing
                  ? 'Sending...'
                  : `Send ${envLabel === 'LIVE' ? 'Live' : 'Demo'} ${orderSide} ${signalPair} (${lots.toFixed(2)})`}
              </span>
            </button>
          </div>

          <div className="text-[11px] text-stone-500 dark:text-stone-400 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-500/15">
            <span>
              Protected order attaches SL {slPips}p / TP {tpPips}p directly on Pepperstone&apos;s server.
            </span>
            <span>Deposits &amp; withdrawals always stay inside the official Pepperstone app.</span>
          </div>

          {account && (
            <div className="space-y-2 pt-2 border-t border-emerald-500/15">
              <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                Open Pepperstone Positions ({account.positions.length})
              </div>
              {account.positions.length === 0 ? (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  No open positions on this Pepperstone account right now.
                </p>
              ) : (
                <div className="space-y-2">
                  {account.positions.map((pos) => {
                    const pairTyped = pos.pair as ForexPair;
                    return (
                      <div
                        key={pos.positionId}
                        className="rounded-md border border-stone-200 dark:border-white/10 bg-white dark:bg-black/40 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-bold ${
                                pos.side === 'BUY'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {pos.side} {pos.pair}
                            </span>
                            <span className="font-mono text-stone-500 dark:text-stone-400">
                              {pos.lots.toFixed(2)} lots · #{pos.positionId}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-300">
                            <span>Entry {formatPrice(pos.entryPrice, pairTyped)}</span>
                            <span>SL {pos.stopLoss !== null ? formatPrice(pos.stopLoss, pairTyped) : 'None'}</span>
                            <span>TP {pos.takeProfit !== null ? formatPrice(pos.takeProfit, pairTyped) : 'None'}</span>
                            <span>{formatOpenTime(pos.openTimestamp)}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleKillPosition(pos)}
                          disabled={closingId === pos.positionId}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <OctagonX className="w-3.5 h-3.5" />
                          <span>{closingId === pos.positionId ? 'Closing...' : 'Kill Position'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
