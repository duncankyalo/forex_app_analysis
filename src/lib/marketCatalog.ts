import type { ForexPair } from '../types/trading';

export type MarketCategoryId = 'forex' | 'crypto' | 'commodities' | 'indices' | 'exotics';

export interface MarketCategorySpec {
  id: MarketCategoryId;
  title: string;
  shortTitle: string;
  subtitle: string;
  hoursLabel: string;
  is24x7: boolean;
}

export interface MarketInstrument {
  symbol: string;
  label: string;
  category: MarketCategoryId;
  yahooSymbol: string;
  tvSymbol: string;
  binanceSymbol?: string;
  decimals: number;
  pipSize: number;
  contractSize: number;
  typicalSpread: string;
  typicalSpreadPips: number;
  base: string;
  quote: string;
  is24x7: boolean;
  corePair?: ForexPair;
}

export const LS_MARKET_CATEGORY_KEY = 'aitken_market_category_v1';
export const LS_SELECTED_INSTRUMENT_KEY = 'aitken_selected_instrument_v1';

export const MARKET_CATEGORIES: MarketCategorySpec[] = [
  {
    id: 'forex',
    title: 'Forex Currencies',
    shortTitle: 'Forex',
    subtitle: 'Major & cross currency pairs',
    hoursLabel: '24/5 Interbank',
    is24x7: false,
  },
  {
    id: 'crypto',
    title: 'Cryptocurrency',
    shortTitle: 'Crypto',
    subtitle: 'Digital assets · Open weekends & holidays',
    hoursLabel: '24/7 Live',
    is24x7: true,
  },
  {
    id: 'commodities',
    title: 'Metals & Energy',
    shortTitle: 'Metals & Oil',
    subtitle: 'Precious metals & global energy futures',
    hoursLabel: '23/5 Global',
    is24x7: false,
  },
  {
    id: 'indices',
    title: 'Global Indices',
    shortTitle: 'Indices',
    subtitle: 'US & European equity benchmarks',
    hoursLabel: 'Session Hours',
    is24x7: false,
  },
  {
    id: 'exotics',
    title: 'African & Exotics',
    shortTitle: 'Exotics',
    subtitle: 'Kenya Shilling & emerging FX',
    hoursLabel: '24/5 Emerging',
    is24x7: false,
  },
];

export const MARKET_INSTRUMENTS: MarketInstrument[] = [
  // Forex Currencies
  { symbol: 'EUR/USD', label: 'Euro / US Dollar', category: 'forex', yahooSymbol: 'EURUSD=X', tvSymbol: 'FX:EURUSD', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.1p', typicalSpreadPips: 1.1, base: 'EUR', quote: 'USD', is24x7: false, corePair: 'EUR/USD' },
  { symbol: 'GBP/USD', label: 'British Pound / USD', category: 'forex', yahooSymbol: 'GBPUSD=X', tvSymbol: 'FX:GBPUSD', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.4p', typicalSpreadPips: 1.4, base: 'GBP', quote: 'USD', is24x7: false, corePair: 'GBP/USD' },
  { symbol: 'USD/JPY', label: 'US Dollar / Yen', category: 'forex', yahooSymbol: 'USDJPY=X', tvSymbol: 'FX:USDJPY', decimals: 3, pipSize: 0.01, contractSize: 100000, typicalSpread: '1.2p', typicalSpreadPips: 1.2, base: 'USD', quote: 'JPY', is24x7: false, corePair: 'USD/JPY' },
  { symbol: 'USD/CHF', label: 'US Dollar / Franc', category: 'forex', yahooSymbol: 'USDCHF=X', tvSymbol: 'FX:USDCHF', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.5p', typicalSpreadPips: 1.5, base: 'USD', quote: 'CHF', is24x7: false, corePair: 'USD/CHF' },
  { symbol: 'AUD/USD', label: 'Australian Dollar / USD', category: 'forex', yahooSymbol: 'AUDUSD=X', tvSymbol: 'FX:AUDUSD', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.3p', typicalSpreadPips: 1.3, base: 'AUD', quote: 'USD', is24x7: false, corePair: 'AUD/USD' },
  { symbol: 'USD/CAD', label: 'US Dollar / CAD', category: 'forex', yahooSymbol: 'USDCAD=X', tvSymbol: 'FX:USDCAD', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.6p', typicalSpreadPips: 1.6, base: 'USD', quote: 'CAD', is24x7: false, corePair: 'USD/CAD' },
  { symbol: 'EUR/JPY', label: 'Euro / Japanese Yen', category: 'forex', yahooSymbol: 'EURJPY=X', tvSymbol: 'FX:EURJPY', decimals: 3, pipSize: 0.01, contractSize: 100000, typicalSpread: '1.8p', typicalSpreadPips: 1.8, base: 'EUR', quote: 'JPY', is24x7: false, corePair: 'EUR/JPY' },
  { symbol: 'GBP/JPY', label: 'Pound / Japanese Yen', category: 'forex', yahooSymbol: 'GBPJPY=X', tvSymbol: 'FX:GBPJPY', decimals: 3, pipSize: 0.01, contractSize: 100000, typicalSpread: '2.4p', typicalSpreadPips: 2.4, base: 'GBP', quote: 'JPY', is24x7: false, corePair: 'GBP/JPY' },
  { symbol: 'NZD/USD', label: 'New Zealand Dollar / USD', category: 'forex', yahooSymbol: 'NZDUSD=X', tvSymbol: 'FX:NZDUSD', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.8p', typicalSpreadPips: 1.8, base: 'NZD', quote: 'USD', is24x7: false },
  { symbol: 'EUR/GBP', label: 'Euro / British Pound', category: 'forex', yahooSymbol: 'EURGBP=X', tvSymbol: 'FX:EURGBP', decimals: 5, pipSize: 0.0001, contractSize: 100000, typicalSpread: '1.5p', typicalSpreadPips: 1.5, base: 'EUR', quote: 'GBP', is24x7: false },

  // Cryptocurrency (24/7 Live via Binance public order book & klines, Yahoo fallback)
  { symbol: 'BTC/USD', label: 'Bitcoin', category: 'crypto', yahooSymbol: 'BTC-USD', tvSymbol: 'BINANCE:BTCUSDT', binanceSymbol: 'BTCUSDT', decimals: 2, pipSize: 1.0, contractSize: 1, typicalSpread: '$18', typicalSpreadPips: 18, base: 'BTC', quote: 'USD', is24x7: true },
  { symbol: 'ETH/USD', label: 'Ethereum', category: 'crypto', yahooSymbol: 'ETH-USD', tvSymbol: 'BINANCE:ETHUSDT', binanceSymbol: 'ETHUSDT', decimals: 2, pipSize: 0.1, contractSize: 1, typicalSpread: '$1.8', typicalSpreadPips: 18, base: 'ETH', quote: 'USD', is24x7: true },
  { symbol: 'SOL/USD', label: 'Solana', category: 'crypto', yahooSymbol: 'SOL-USD', tvSymbol: 'BINANCE:SOLUSDT', binanceSymbol: 'SOLUSDT', decimals: 2, pipSize: 0.01, contractSize: 1, typicalSpread: '$0.15', typicalSpreadPips: 15, base: 'SOL', quote: 'USD', is24x7: true },
  { symbol: 'BNB/USD', label: 'BNB', category: 'crypto', yahooSymbol: 'BNB-USD', tvSymbol: 'BINANCE:BNBUSDT', binanceSymbol: 'BNBUSDT', decimals: 2, pipSize: 0.05, contractSize: 1, typicalSpread: '$0.40', typicalSpreadPips: 8, base: 'BNB', quote: 'USD', is24x7: true },
  { symbol: 'XRP/USD', label: 'XRP', category: 'crypto', yahooSymbol: 'XRP-USD', tvSymbol: 'BINANCE:XRPUSDT', binanceSymbol: 'XRPUSDT', decimals: 4, pipSize: 0.0001, contractSize: 1, typicalSpread: '$0.002', typicalSpreadPips: 20, base: 'XRP', quote: 'USD', is24x7: true },

  // Metals & Energy
  { symbol: 'XAU/USD', label: 'Gold Spot', category: 'commodities', yahooSymbol: 'GC=F', tvSymbol: 'OANDA:XAUUSD', decimals: 2, pipSize: 0.1, contractSize: 100, typicalSpread: '3.5p', typicalSpreadPips: 3.5, base: 'XAU', quote: 'USD', is24x7: false, corePair: 'XAU/USD' },
  { symbol: 'XAG/USD', label: 'Silver Spot', category: 'commodities', yahooSymbol: 'SI=F', tvSymbol: 'OANDA:XAGUSD', decimals: 3, pipSize: 0.01, contractSize: 5000, typicalSpread: '3.0c', typicalSpreadPips: 3.0, base: 'XAG', quote: 'USD', is24x7: false },
  { symbol: 'WTI/USD', label: 'WTI Crude Oil', category: 'commodities', yahooSymbol: 'CL=F', tvSymbol: 'TVC:USOIL', decimals: 2, pipSize: 0.01, contractSize: 1000, typicalSpread: '3.0c', typicalSpreadPips: 3.0, base: 'WTI', quote: 'USD', is24x7: false },
  { symbol: 'NG/USD', label: 'Natural Gas', category: 'commodities', yahooSymbol: 'NG=F', tvSymbol: 'TVC:NATURALGAS', decimals: 3, pipSize: 0.001, contractSize: 10000, typicalSpread: '0.008', typicalSpreadPips: 8.0, base: 'NG', quote: 'USD', is24x7: false },

  // Global Indices
  { symbol: 'SPX/USD', label: 'S&P 500', category: 'indices', yahooSymbol: '^GSPC', tvSymbol: 'SP:SPX', decimals: 2, pipSize: 1.0, contractSize: 1, typicalSpread: '0.5pt', typicalSpreadPips: 0.5, base: 'SPX', quote: 'USD', is24x7: false },
  { symbol: 'NDX/USD', label: 'Nasdaq 100', category: 'indices', yahooSymbol: '^NDX', tvSymbol: 'NASDAQ:NDX', decimals: 2, pipSize: 1.0, contractSize: 1, typicalSpread: '1.2pt', typicalSpreadPips: 1.2, base: 'NDX', quote: 'USD', is24x7: false },
  { symbol: 'DJI/USD', label: 'Dow Jones 30', category: 'indices', yahooSymbol: '^DJI', tvSymbol: 'TVC:DJI', decimals: 2, pipSize: 1.0, contractSize: 1, typicalSpread: '2.0pt', typicalSpreadPips: 2.0, base: 'DJI', quote: 'USD', is24x7: false },
  { symbol: 'GER40', label: 'DAX 40 Germany', category: 'indices', yahooSymbol: '^GDAXI', tvSymbol: 'XETR:DAX', decimals: 2, pipSize: 1.0, contractSize: 1, typicalSpread: '1.5pt', typicalSpreadPips: 1.5, base: 'GER40', quote: 'EUR', is24x7: false },

  // African & Exotics
  { symbol: 'USD/KES', label: 'US Dollar / Kenyan Shilling', category: 'exotics', yahooSymbol: 'USDKES=X', tvSymbol: 'FX_IDC:USDKES', decimals: 2, pipSize: 0.01, contractSize: 100000, typicalSpread: '0.30', typicalSpreadPips: 30, base: 'USD', quote: 'KES', is24x7: false },
  { symbol: 'USD/ZAR', label: 'US Dollar / SA Rand', category: 'exotics', yahooSymbol: 'ZAR=X', tvSymbol: 'FX:USDZAR', decimals: 4, pipSize: 0.0001, contractSize: 100000, typicalSpread: '0.008', typicalSpreadPips: 80, base: 'USD', quote: 'ZAR', is24x7: false },
  { symbol: 'USD/NGN', label: 'US Dollar / Nigerian Naira', category: 'exotics', yahooSymbol: 'NGN=X', tvSymbol: 'FX_IDC:USDNGN', decimals: 2, pipSize: 0.01, contractSize: 100000, typicalSpread: '1.50', typicalSpreadPips: 150, base: 'USD', quote: 'NGN', is24x7: false },
  { symbol: 'USD/MXN', label: 'US Dollar / Mexican Peso', category: 'exotics', yahooSymbol: 'MXN=X', tvSymbol: 'FX:USDMXN', decimals: 4, pipSize: 0.0001, contractSize: 100000, typicalSpread: '0.006', typicalSpreadPips: 60, base: 'USD', quote: 'MXN', is24x7: false },
];

export const ALL_INSTRUMENT_SYMBOLS: string[] = MARKET_INSTRUMENTS.map((m) => m.symbol);

export function getMarketCategorySpec(id: MarketCategoryId): MarketCategorySpec {
  return MARKET_CATEGORIES.find((c) => c.id === id) ?? MARKET_CATEGORIES[0];
}

export function getInstrumentsByCategory(id: MarketCategoryId): MarketInstrument[] {
  return MARKET_INSTRUMENTS.filter((item) => item.category === id);
}

export function findMarketInstrument(symbol: string): MarketInstrument | null {
  const norm = symbol.trim().toUpperCase();
  return MARKET_INSTRUMENTS.find((item) => item.symbol === norm) ?? null;
}

export function getInstrumentSpec(symbol: string): MarketInstrument {
  return findMarketInstrument(symbol) ?? MARKET_INSTRUMENTS[0];
}

export function formatInstrumentPrice(price: number, symbol: string): string {
  if (!Number.isFinite(price) || price <= 0) return '—';
  const spec = getInstrumentSpec(symbol);
  return price.toFixed(spec.decimals);
}

export function loadSavedMarketCategory(): MarketCategoryId {
  try {
    const raw = localStorage.getItem(LS_MARKET_CATEGORY_KEY);
    if (
      raw === 'forex' ||
      raw === 'crypto' ||
      raw === 'commodities' ||
      raw === 'indices' ||
      raw === 'exotics'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'forex';
}

export function saveMarketCategory(id: MarketCategoryId): void {
  try {
    localStorage.setItem(LS_MARKET_CATEGORY_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function loadSavedInstrument(): string {
  try {
    const raw = localStorage.getItem(LS_SELECTED_INSTRUMENT_KEY);
    if (raw && findMarketInstrument(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return 'EUR/USD';
}

export function saveSelectedInstrument(symbol: string): void {
  try {
    localStorage.setItem(LS_SELECTED_INSTRUMENT_KEY, symbol);
  } catch {
    // ignore storage errors
  }
}
