// Server-only Pepperstone cTrader Open API (JSON WebSocket) connector.
// Uses Node.js 22 built-in WebSocket with zero third-party dependencies.
// Defaults strictly to DEMO (wss://demo.ctraderapi.com:5036).

const DEMO_WS_URL = 'wss://demo.ctraderapi.com:5036';
const LIVE_WS_URL = 'wss://live.ctraderapi.com:5036';

const PAIRS_NORMALIZED = new Map<string, string>([
  ['EURUSD', 'EUR/USD'],
  ['GBPUSD', 'GBP/USD'],
  ['USDJPY', 'USD/JPY'],
  ['USDCHF', 'USD/CHF'],
  ['AUDUSD', 'AUD/USD'],
  ['USDCAD', 'USD/CAD'],
  ['EURJPY', 'EUR/JPY'],
  ['GBPJPY', 'GBP/JPY'],
  ['XAUUSD', 'XAU/USD'],
]);

const ALLOWED_PAIRS = new Set([
  'EUR/USD',
  'GBP/USD',
  'USD/JPY',
  'USD/CHF',
  'AUD/USD',
  'USD/CAD',
  'EUR/JPY',
  'GBP/JPY',
  'XAU/USD',
]);

export interface CTraderConfigStatus {
  configured: boolean;
  missingKeys: string[];
  env: 'demo' | 'live';
  allowLive: boolean;
  wsUrl: string;
  accountIdHint: string;
}

export interface CTraderPosition {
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

export interface CTraderAccountSnapshot {
  env: 'demo' | 'live';
  isLiveAccount: boolean;
  accountId: number;
  balance: number;
  leveragePct: number;
  moneyDigits: number;
  brokerTitle: string;
  positions: CTraderPosition[];
  updatedAt: string;
}

function readConfig() {
  const clientId = (process.env.CTRADER_CLIENT_ID || '').trim();
  const clientSecret = (process.env.CTRADER_CLIENT_SECRET || '').trim();
  const accessToken = (process.env.CTRADER_ACCESS_TOKEN || '').trim();
  const rawAccountId = (process.env.CTRADER_ACCOUNT_ID || '').trim();
  const rawEnv = (process.env.CTRADER_ENV || 'demo').trim().toLowerCase();
  const allowLive = (process.env.CTRADER_ALLOW_LIVE || 'false').trim().toLowerCase() === 'true';
  const env: 'demo' | 'live' = rawEnv === 'live' && allowLive ? 'live' : 'demo';

  const missingKeys: string[] = [];
  if (!clientId) missingKeys.push('CTRADER_CLIENT_ID');
  if (!clientSecret) missingKeys.push('CTRADER_CLIENT_SECRET');
  if (!accessToken) missingKeys.push('CTRADER_ACCESS_TOKEN');

  return {
    clientId,
    clientSecret,
    accessToken,
    accountId: rawAccountId ? Number(rawAccountId) : null,
    env,
    allowLive,
    wsUrl: env === 'live' ? LIVE_WS_URL : DEMO_WS_URL,
    missingKeys,
  };
}

export function getCTraderConfigStatus(): CTraderConfigStatus {
  const cfg = readConfig();
  return {
    configured: cfg.missingKeys.length === 0,
    missingKeys: cfg.missingKeys,
    env: cfg.env,
    allowLive: cfg.allowLive,
    wsUrl: cfg.wsUrl,
    accountIdHint: cfg.accountId && Number.isFinite(cfg.accountId) ? `•••${String(cfg.accountId).slice(-4)}` : 'auto',
  };
}

interface CTraderEnvelope {
  clientMsgId?: string;
  payloadType?: number;
  payload?: Record<string, unknown>;
}

class CTraderSession {
  private ws: WebSocket;
  private seq = 1;
  private pending = new Map<
    string,
    { resolve: (msg: CTraderEnvelope) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev: MessageEvent) => {
      try {
        const text = typeof ev.data === 'string' ? ev.data : '';
        if (!text) return;
        const msg = JSON.parse(text) as CTraderEnvelope;
        const id = msg.clientMsgId;
        if (id && this.pending.has(id)) {
          const slot = this.pending.get(id)!;
          this.pending.delete(id);
          clearTimeout(slot.timer);
          if (msg.payloadType === 2142 || msg.payloadType === 50 || msg.payloadType === 2132) {
            const p = msg.payload || {};
            const desc = String(p.description || p.errorCode || 'cTrader Open API rejected the request');
            slot.reject(new Error(desc));
          } else {
            slot.resolve(msg);
          }
        }
      } catch {
        // ignore malformed frame
      }
    });
    ws.addEventListener('close', () => {
      for (const [, slot] of this.pending.entries()) {
        clearTimeout(slot.timer);
        slot.reject(new Error('cTrader connection closed before reply arrived.'));
      }
      this.pending.clear();
    });
  }

  static async open(wsUrl: string, timeoutMs = 10_000): Promise<CTraderSession> {
    if (typeof WebSocket === 'undefined') {
      throw new Error('Server runtime does not support WebSocket (requires Node 22+).');
    }
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error('Timed out connecting to Pepperstone cTrader Open API.'));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CTraderSession(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('Could not connect to Pepperstone cTrader WebSocket server.'));
      });
    });
  }

  send(payloadType: number, payload: Record<string, unknown>, timeoutMs = 10_000): Promise<CTraderEnvelope> {
    const clientMsgId = `at_${this.seq++}_${Date.now()}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(clientMsgId);
        reject(new Error('cTrader request timed out waiting for server reply.'));
      }, timeoutMs);
      this.pending.set(clientMsgId, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ clientMsgId, payloadType, payload }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(clientMsgId);
        reject(err instanceof Error ? err : new Error('Failed to send cTrader message.'));
      }
    });
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function openAuthorizedSession() {
  const cfg = readConfig();
  if (cfg.missingKeys.length > 0) {
    throw new Error(`Missing server secrets: ${cfg.missingKeys.join(', ')}.`);
  }

  const session = await CTraderSession.open(cfg.wsUrl);
  try {
    // 2100 = PROTO_OA_APPLICATION_AUTH_REQ
    await session.send(2100, {
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
    });

    // 2149 = PROTO_OA_GET_ACCOUNTS_BY_ACCESS_TOKEN_REQ
    const acctsRes = await session.send(2149, {
      accessToken: cfg.accessToken,
    });
    const list = (Array.isArray(acctsRes.payload?.ctidTraderAccount)
      ? acctsRes.payload!.ctidTraderAccount
      : []) as Array<{
      ctidTraderAccountId?: number;
      isLive?: boolean;
      brokerTitleShort?: string;
    }>;

    if (list.length === 0) {
      throw new Error('No cTrader accounts found for this access token.');
    }

    let chosen = cfg.accountId
      ? list.find((a) => Number(a.ctidTraderAccountId) === cfg.accountId)
      : undefined;
    if (!chosen) {
      chosen =
        cfg.env === 'demo'
          ? list.find((a) => !a.isLive) ?? list[0]
          : list.find((a) => Boolean(a.isLive)) ?? list[0];
    }

    const accountId = Number(chosen.ctidTraderAccountId);
    const isLiveAccount = Boolean(chosen.isLive);

    if (isLiveAccount && !cfg.allowLive) {
      throw new Error(
        'Safety lock: this token selected a LIVE account, but CTRADER_ALLOW_LIVE is not enabled. Set CTRADER_ACCOUNT_ID to your Pepperstone Demo account.',
      );
    }

    // 2102 = PROTO_OA_ACCOUNT_AUTH_REQ
    await session.send(2102, {
      ctidTraderAccountId: accountId,
      accessToken: cfg.accessToken,
    });

    return {
      session,
      cfg,
      accountId,
      isLiveAccount,
      brokerTitle: String(chosen.brokerTitleShort || 'Pepperstone'),
    };
  } catch (err) {
    session.close();
    throw err;
  }
}

export async function fetchPepperstoneAccount(): Promise<CTraderAccountSnapshot> {
  const { session, cfg, accountId, isLiveAccount, brokerTitle } = await openAuthorizedSession();
  try {
    // 2121 = PROTO_OA_TRADER_REQ
    // 2124 = PROTO_OA_RECONCILE_REQ
    // 2114 = PROTO_OA_SYMBOLS_LIST_REQ
    const [traderRes, reconcileRes, symbolsRes] = await Promise.all([
      session.send(2121, { ctidTraderAccountId: accountId }),
      session.send(2124, { ctidTraderAccountId: accountId }),
      session.send(2114, { ctidTraderAccountId: accountId }),
    ]);

    const trader = (traderRes.payload?.trader || {}) as Record<string, unknown>;
    const moneyDigits = Number(trader.moneyDigits ?? 2);
    const rawBalance = Number(trader.balance ?? 0);
    const balance = rawBalance / Math.pow(10, moneyDigits);
    const leveragePct = Number(trader.leverageInCents ?? 10000) / 100;

    const symbolMap = new Map<number, string>();
    const symbolsList = (Array.isArray(symbolsRes.payload?.symbol)
      ? symbolsRes.payload!.symbol
      : []) as Array<{ symbolId?: number; symbolName?: string }>;
    for (const sym of symbolsList) {
      if (typeof sym.symbolId === 'number' && typeof sym.symbolName === 'string') {
        symbolMap.set(sym.symbolId, sym.symbolName);
      }
    }

    const rawPositions = (Array.isArray(reconcileRes.payload?.position)
      ? reconcileRes.payload!.position
      : []) as Array<Record<string, unknown>>;

    const positions: CTraderPosition[] = rawPositions.map((pos) => {
      const tradeData = (pos.tradeData || {}) as Record<string, unknown>;
      const symId = Number(tradeData.symbolId ?? 0);
      const rawName = symbolMap.get(symId) || `SYM-${symId}`;
      const cleanName = rawName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 6);
      const pair = PAIRS_NORMALIZED.get(cleanName) || rawName;
      const sideNum = Number(tradeData.tradeSide ?? 1);
      const volumeCents = Number(tradeData.volume ?? 0);
      const isGold = pair === 'XAU/USD' || cleanName === 'XAUUSD';
      const unitsPerLot = isGold ? 100 * 100 : 100_000 * 100;
      const lots = Number((volumeCents / unitsPerLot).toFixed(2));
      const swap = Number(pos.swap ?? 0) / Math.pow(10, moneyDigits);

      return {
        positionId: Number(pos.positionId ?? 0),
        symbolName: rawName,
        pair,
        side: sideNum === 2 ? 'SELL' : 'BUY',
        volumeCents,
        lots,
        entryPrice: Number(pos.price ?? 0),
        stopLoss: typeof pos.stopLoss === 'number' ? pos.stopLoss : null,
        takeProfit: typeof pos.takeProfit === 'number' ? pos.takeProfit : null,
        openTimestamp: Number(tradeData.openTimestamp ?? 0),
        swap,
      };
    });

    return {
      env: cfg.env,
      isLiveAccount,
      accountId,
      balance: Number(balance.toFixed(2)),
      leveragePct,
      moneyDigits,
      brokerTitle,
      positions,
      updatedAt: new Date().toISOString(),
    };
  } finally {
    session.close();
  }
}

export interface PepperstoneDemoOrderInput {
  pair: string;
  side: 'BUY' | 'SELL';
  lots: number;
  stopLossPips: number;
  takeProfitPips: number;
}

export async function placePepperstoneDemoOrder(input: PepperstoneDemoOrderInput) {
  const cleanPair = input.pair.trim().toUpperCase();
  if (!ALLOWED_PAIRS.has(cleanPair)) {
    throw new Error(`Unsupported pair: ${cleanPair}`);
  }
  const safeLots = Math.min(5, Math.max(0.01, Number(input.lots) || 0.01));
  const safeSlPips = Math.min(500, Math.max(3, Math.round(Number(input.stopLossPips) || 20)));
  const safeTpPips = Math.min(1000, Math.max(5, Math.round(Number(input.takeProfitPips) || 40)));

  const { session, cfg, accountId, isLiveAccount } = await openAuthorizedSession();
  try {
    if (isLiveAccount && !cfg.allowLive) {
      throw new Error('Blocked: live orders require CTRADER_ALLOW_LIVE=true.');
    }

    // 2114 = PROTO_OA_SYMBOLS_LIST_REQ
    const symbolsRes = await session.send(2114, { ctidTraderAccountId: accountId });
    const targetCode = cleanPair.replace('/', '');
    const symbolsList = (Array.isArray(symbolsRes.payload?.symbol)
      ? symbolsRes.payload!.symbol
      : []) as Array<{ symbolId?: number; symbolName?: string }>;
    const matched = symbolsList.find(
      (s) =>
        String(s.symbolName || '')
          .replace(/[^A-Za-z]/g, '')
          .toUpperCase()
          .startsWith(targetCode),
    );
    if (!matched || typeof matched.symbolId !== 'number') {
      throw new Error(`Symbol ${cleanPair} was not found on your Pepperstone cTrader account.`);
    }

    const isGold = cleanPair === 'XAU/USD';
    const isJpy = cleanPair.includes('JPY');
    const pipUnits = isGold ? 10_000 : isJpy ? 1000 : 10; // cTrader relative SL/TP = pipSize * 100,000 price units
    const unitsPerLot = isGold ? 100 * 100 : 100_000 * 100;
    const volume = Math.max(100, Math.round(safeLots * unitsPerLot));

    // 2106 = PROTO_OA_NEW_ORDER_REQ (orderType 1 = MARKET, tradeSide 1=BUY / 2=SELL)
    const orderRes = await session.send(2106, {
      ctidTraderAccountId: accountId,
      symbolId: matched.symbolId,
      orderType: 1,
      tradeSide: input.side === 'SELL' ? 2 : 1,
      volume,
      relativeStopLoss: Math.round(safeSlPips * pipUnits),
      relativeTakeProfit: Math.round(safeTpPips * pipUnits),
      comment: 'Aitken Trade Demo Desk',
    });

    return {
      ok: true,
      env: cfg.env,
      isLiveAccount,
      pair: cleanPair,
      side: input.side,
      lots: safeLots,
      executionType: orderRes.payload?.executionType ?? 'SENT',
      positionId: (orderRes.payload?.position as Record<string, unknown> | undefined)?.positionId ?? null,
    };
  } finally {
    session.close();
  }
}

export async function closePepperstonePosition(positionId: number, volumeCents: number) {
  if (!Number.isFinite(positionId) || positionId <= 0) {
    throw new Error('Invalid positionId.');
  }
  if (!Number.isFinite(volumeCents) || volumeCents <= 0) {
    throw new Error('Invalid volume.');
  }
  const { session, cfg, accountId, isLiveAccount } = await openAuthorizedSession();
  try {
    if (isLiveAccount && !cfg.allowLive) {
      throw new Error('Blocked: closing live orders requires CTRADER_ALLOW_LIVE=true.');
    }
    // 2111 = PROTO_OA_CLOSE_POSITION_REQ
    const res = await session.send(2111, {
      ctidTraderAccountId: accountId,
      positionId: Math.round(positionId),
      volume: Math.round(volumeCents),
    });
    return {
      ok: true,
      positionId: Math.round(positionId),
      executionType: res.payload?.executionType ?? 'CLOSED',
    };
  } finally {
    session.close();
  }
}
