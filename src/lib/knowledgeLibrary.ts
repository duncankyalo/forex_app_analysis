import { MARKET_CATEGORIES, MARKET_INSTRUMENTS } from './marketCatalog.ts';
import { TRADING_STYLES } from './tradingStyles.ts';

export type LibrarySectionId = 'articles' | 'booklet' | 'proposals' | 'budgets';

export interface LibrarySubsection {
  heading: string;
  body: string[];
  callout?: string;
}

export interface LibraryDocument {
  id: string;
  section: 'articles' | 'booklet' | 'proposals';
  numberLabel: string;
  category: string;
  title: string;
  subtitle: string;
  readingTime: string;
  authorNote: string;
  pullQuote?: string;
  takeaways: string[];
  subsections: LibrarySubsection[];
}

export interface BudgetLineItem {
  item: string;
  notes: string;
  lowUsd: number;
  highUsd: number;
  cadence: 'One-Time' | 'Monthly' | 'Annual';
}

export interface BudgetSheet {
  id: string;
  numberLabel: string;
  title: string;
  subtitle: string;
  summary: string;
  currencyNote: string;
  lines: BudgetLineItem[];
  caveat: string;
}

export interface KnowledgeLibraryBundle {
  editionLabel: string;
  syncedAtIso: string;
  usdKesRate: number;
  ownerName: string;
  liveCounts: {
    categories: number;
    instruments: number;
    crypto24x7: number;
    styles: number;
    articles: number;
    chapters: number;
    proposals: number;
    budgets: number;
  };
  articles: LibraryDocument[];
  bookletChapters: LibraryDocument[];
  proposals: LibraryDocument[];
  budgets: BudgetSheet[];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEditionDate(date: Date): string {
  try {
    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function triggerBlobDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function buildKnowledgeLibrary(
  liveUsdKes?: number,
  ownerName = 'Duncan Kivindyo',
): KnowledgeLibraryBundle {
  const now = new Date();
  const syncedAtIso = now.toISOString();
  const editionLabel = `${formatEditionDate(now)} · Live Sync`;
  const usdKesRate =
    typeof liveUsdKes === 'number' && Number.isFinite(liveUsdKes) && liveUsdKes > 40
      ? liveUsdKes
      : 129.0;

  const categoryCount = MARKET_CATEGORIES.length;
  const instrumentCount = MARKET_INSTRUMENTS.length;
  const cryptoInstruments = MARKET_INSTRUMENTS.filter((m) => m.is24x7);
  const styleSummary = TRADING_STYLES.map((s) => `${s.label} (${s.holdingTime})`).join(', ');

  const categoryRosterLines = MARKET_CATEGORIES.map((cat) => {
    const items = MARKET_INSTRUMENTS.filter((m) => m.category === cat.id);
    const list = items.map((m) => `${m.symbol} (${m.typicalSpread})`).join(', ');
    return `${cat.title} [${items.length} instruments · ${cat.hoursLabel}]: ${list}.`;
  });

  const styleRosterLines = TRADING_STYLES.map(
    (s) =>
      `${s.label}: holds ${s.holdingTime}, typically ${s.frequency}. Primary chart ${s.primaryInterval} (alternatives: ${s.altIntervals.join(', ')}). Main friction cost: ${s.keyCost}. Default cap: ${Math.min(2.0, s.defaultRiskPct).toFixed(1)}% risk per trade, ${s.maxDailyLossPct.toFixed(1)}% daily stop.`,
  );

  const articles: LibraryDocument[] = [
    {
      id: 'art-liquidity',
      section: 'articles',
      numberLabel: 'Essay 01',
      category: 'Market Mechanics',
      title: 'Where Price Actually Comes From',
      subtitle: 'Forget magic lines for a minute. Watch who needs to get filled—and when they stop caring.',
      readingTime: '6 min read',
      authorNote: `Notes from the Nairobi desk · ${ownerName}`,
      pullQuote: 'A candlestick is not a mood ring. It is a receipt of buyers and sellers running out of patience at the same price.',
      takeaways: [
        'Every chart reflects two prices at once: what buyers pay now (ask) and what sellers accept now (bid).',
        'Thin hours distort charts. Spreads widen quietly between New York close and Sydney open.',
        'Real movement happens when resting orders above highs or below lows get swept to fill big institutional size.',
      ],
      subsections: [
        {
          heading: 'There is no single central room for Forex',
          body: [
            'Most beginners picture one big screen in London flashing a single price for EUR/USD. In practice, foreign exchange is stitched together across banks, prime brokers, and electronic venues. Your broker shows you a quote stream assembled from its own liquidity providers—which is why two terminals can disagree by half a pip during a busy minute.',
            'Crypto behaves differently again: order books sit on exchanges open 24 hours a day, including Sunday night when banks are dark. Indices track equity cash sessions and futures desks, and Gold reacts sharply whenever US bond yields or the Dollar move.',
          ],
        },
        {
          heading: 'Spread, slippage, and why quiet hours punish impatience',
          body: [
            'Say EUR/USD sits at 1.08400 bid and 1.08412 ask. You are already down 1.2 pips the second you click Buy. On a 15-pip scalp stop, that spread eats 8% of your room before price breathes. Try the same trade at 23:55 EAT during daily rollover and the spread can jump to 4 or 5 pips without warning.',
            'Slippage works the same way during fast news prints. A stop-loss is an instruction to sell at market once price touches your level—it is not a promise you will get that exact number when liquidity vanishes for two seconds.',
          ],
          callout: 'Rule of thumb from live screens: if the spread is wider than 15% of your stop distance, step back and let the market thicken up.',
        },
        {
          heading: 'Reading intent instead of memorizing pattern names',
          body: [
            'Ask one plain question on every swing high or low: who is trapped here? If price pokes above yesterday’s peak, grabs breakout buyers, and closes hard back inside the range, the real story is trapped buyers selling out—not a textbook drawing.',
          ],
        },
      ],
    },
    {
      id: 'art-structure',
      section: 'articles',
      numberLabel: 'Essay 02',
      category: 'Price Action',
      title: 'Reading Clean Structure Without Twenty Indicators',
      subtitle: 'Strip the rainbow off your chart until you can see the staircase from across the room.',
      readingTime: '5 min read',
      authorNote: 'Practical charting field guide',
      pullQuote: 'If you need three moving averages to agree before you can tell which way the market is leaning, the chart is probably chopping sideways.',
      takeaways: [
        'Start on the higher timeframe (4H or Daily) before touching a 15-minute trigger.',
        'Uptrends print higher highs and higher lows; ranges bounce repeatedly inside the same ceiling and floor.',
        'Wait for a close beyond structure rather than guessing on an intra-bar wick.',
      ],
      subsections: [
        {
          heading: 'The three-level map',
          body: [
            'Mark only what matters today: the previous day’s high and low, the current week’s open, and the nearest clean swing level where price turned decisively. That usually leaves four or five crisp horizontal lines—plenty to make a sober decision.',
            'When price lives between those lines with overlapping candles and long wicks on both sides, label it chop and refuse to force a trend strategy into a sideways box.',
          ],
        },
        {
          heading: 'Why two timeframes beat five',
          body: [
            'Use one timeframe to decide direction and one smaller timeframe to time the risk. Day traders on Aitken Trade typically check H4 for the lean and M15 or H1 for the entry. Swing traders read Daily structure and pull the trigger on H4. Mixing five conflicting charts only hands you an excuse to pick whichever one confirms your wish.',
          ],
        },
      ],
    },
    {
      id: 'art-risk-math',
      section: 'articles',
      numberLabel: 'Essay 03',
      category: 'Risk & Sizing',
      title: 'The Quiet Math That Keeps Accounts Alive',
      subtitle: 'Lot sizes are not guesses. Ten minutes with a pencil beats ten months of trying to win it back.',
      readingTime: '7 min read',
      authorNote: 'Core desk policy · Strict 1–2% cap',
      pullQuote: 'Lose 50% of an account and you do not need 50% to recover—you need 100%. That asymmetry ends more traders than bad entries ever will.',
      takeaways: [
        'Fix the dollar loss first (1% of equity), then let stop distance decide the lot size.',
        'A 25-pip stop on EUR/USD requires a completely different lot size than a 250-point stop on Nasdaq or BTC.',
        'Hard daily loss limits (3% max) protect you from turning one bad afternoon into a wiped month.',
      ],
      subsections: [
        {
          heading: 'Worked example: $1,000 account, 1% risk',
          body: [
            'One percent of $1,000 is $10. Suppose your EUR/USD setup needs a 20-pip stop-loss. Since 1 standard lot moves roughly $10 per pip, 0.01 lot (micro) moves $0.10 per pip. At 20 pips, 0.01 lot risks $2. To risk $10, your exact ceiling is 0.05 lots.',
            'Now shift to Gold (XAU/USD). Contract size is 100 oz per standard lot, so a $1 move on 0.01 lot equals $1. If your Gold stop sits $5 away from entry, 0.02 lots risks $10. Typing 0.05 lots on Gold out of habit would silently risk $25—2.5× your plan.',
          ],
          callout: 'Never copy a lot size between Forex, Gold, Indices, and Crypto. Size every single trade from contract size × stop distance.',
        },
        {
          heading: 'The drawdown cliff in plain numbers',
          body: [
            'A 10% drawdown needs an 11.1% gain to climb back to flat. A 25% drawdown needs 33.3%. A 50% hole demands doubling the entire account just to see zero again. Keeping normal trades at 0.5% to 1.0% risk means even six losers in a row leave you calm, solvent, and clear-headed.',
          ],
        },
      ],
    },
    {
      id: 'art-costs',
      section: 'articles',
      numberLabel: 'Essay 04',
      category: 'Execution Costs',
      title: 'Spreads, Swaps, and Why Most Scalpers Bleed Out',
      subtitle: 'Before you blame your timing, check what the broker kept on the way in and the way out.',
      readingTime: '6 min read',
      authorNote: 'Real cost breakdown',
      pullQuote: 'You can trade like a sniper and still lose money if you pay tolls on a highway that only moves twelve pips.',
      takeaways: [
        'Compare round-turn commission plus raw spread against zero-commission wide-spread accounts.',
        'Overnight swap fees flip positive or negative every day at 00:00 EAT / 17:00 NY, with triple swaps mid-week.',
        'Taking 40% fewer trades at cleaner times almost always lifts net profit faster than tweaking an indicator.',
      ],
      subsections: [
        {
          heading: 'The hidden tax of high frequency',
          body: [
            'Take 5 scalps a day with a $7 round-turn commission + spread cost per standard lot. Over 20 trading days that is $700 in friction before a single price target hits. On a $2,000 account trading 0.5 lots, friction alone demands 17.5% monthly return just to break even.',
            'Swing and day traders pay the same toll far less often, which leaves more room for imperfect execution.',
          ],
        },
        {
          heading: 'Watch triple-swap Wednesday',
          body: [
            'Holding spot Forex or Metals past New York close (5:00 PM ET) triggers a rollover fee reflecting interest-rate differences between the two currencies. Wednesday charges three days of swap to account for the weekend settlement window. If you swing trade exotic pairs like USD/MXN or USD/ZAR, check the swap table before clicking Buy.',
          ],
        },
      ],
    },
    {
      id: 'art-24x7-vs-24x5',
      section: 'articles',
      numberLabel: 'Essay 05',
      category: 'Multi-Asset Reality',
      title: 'Crypto Never Sleeps. Banks Do.',
      subtitle: `How to switch between ${cryptoInstruments.length} live 24/7 digital assets and 24/5 interbank desks without getting whiplash.`,
      readingTime: '5 min read',
      authorNote: 'Multi-asset desk notes',
      pullQuote: 'A Saturday night chart is silent on EUR/USD for a reason. That same Saturday on Bitcoin is wide open and full of thin-book traps.',
      takeaways: [
        'Traditional Forex, Metals, Energy, and Indices follow institutional banking and exchange calendars.',
        'Crypto runs 24/7 on global exchanges—weekends bring lower liquidity and sharp stop hunts.',
        'Keep separate playbooks for FX sessions and Crypto funding/weekend swings.',
      ],
      subsections: [
        {
          heading: 'Why Forex freezes on Friday night',
          body: [
            'Interbank FX wraps around 22:00 UTC Friday (01:00 EAT Saturday) and wakes up Sunday evening. Metals pause briefly every weekday and close weekends; stock indices follow cash market hours in New York and Frankfurt. Seeing a flat chart after hours does not mean your internet died—it means the settlement desks went home.',
          ],
        },
        {
          heading: 'Weekend Crypto is a different animal',
          body: [
            'When Wall Street ETFs and CME futures desks close, spot Crypto still ticks. Smaller books make breakout fakes much easier to engineer. Cut your position size on Saturday and Sunday or treat weekends strictly as planning time for Monday’s London open.',
          ],
        },
      ],
    },
    {
      id: 'art-news',
      section: 'articles',
      numberLabel: 'Essay 06',
      category: 'Macro & News',
      title: 'Surviving CPI, NFP, and Central Bank Days',
      subtitle: 'Big headlines are entertainment for TV channels and spread traps for impatient retail accounts.',
      readingTime: '5 min read',
      authorNote: 'Event discipline notes',
      pullQuote: 'You do not get paid extra for predicting a number before the press release drops. You get paid for managing price after everyone else has stopped panicking.',
      takeaways: [
        'Mark high-impact USD, EUR, GBP, and JPY releases every Monday morning.',
        'Avoid opening fresh positions 15 minutes before and 15 minutes after major prints.',
        'Re-read spreads and candle structure once the first wild 5-minute bar closes.',
      ],
      subsections: [
        {
          heading: 'Why the first spike lies',
          body: [
            'Algorithms parse headline numbers in milliseconds, pulling resting bids and asks at the exact instant the figure prints. The result is often a jagged two-way whip that hits both tight buy stops and tight sell stops inside thirty seconds. Real direction frequently shows up twenty minutes later during the press conference or New York equity open.',
          ],
        },
        {
          heading: 'Using Aitken Trade’s blackout habit',
          body: [
            'Check the Sessions & News page before every session. When a live high-impact release approaches, Entry Shield flags the pause window. Honour it—missing one spike costs nothing compared to paying triple slippage on a stop-loss.',
          ],
        },
      ],
    },
    {
      id: 'art-psychology',
      section: 'articles',
      numberLabel: 'Essay 07',
      category: 'Psychology',
      title: 'The Art of Stopping While You Are Still Sharp',
      subtitle: 'Most blowing-up stories start right after a normal small loss—never from the first trade of the day.',
      readingTime: '6 min read',
      authorNote: 'Written after hard lessons',
      pullQuote: 'Closing the laptop at −1% feels boring. Closing it at −18% after four angry revenge clicks ruins the whole week.',
      takeaways: [
        'Write down your maximum daily trades (usually 2 to 3) before markets open.',
        'Winning streaks create subtle overconfidence—keep lot sizes flat for an entire month before scaling.',
        'Journal the mistake honestly, not just the P&L.',
      ],
      subsections: [
        {
          heading: 'Revenge trading wears a clever disguise',
          body: [
            'Nobody announces “I am going to revenge trade now.” Instead it whispers: “I just want to make back that $18 so today looks green.” Notice the shift—suddenly you are trading your mood instead of the chart.',
          ],
        },
        {
          heading: 'Two rules that beat willpower',
          body: [
            'First, stand up physically after any loss and walk away from the screen for twenty minutes. Second, lock in a hard stop for the day after two consecutive losing trades. Tomorrow’s market will still be there at London open; your capital only stays if you guard it.',
          ],
        },
      ],
    },
    {
      id: 'art-models',
      section: 'articles',
      numberLabel: 'Essay 08',
      category: 'Quant Literacy',
      title: 'What the 18-Model Engine Actually Does (and Never Does)',
      subtitle: 'Plain-English guide to probabilities, agreement scores, and why no algorithm owns a crystal ball.',
      readingTime: '6 min read',
      authorNote: 'How Aitken Trade thinks',
      pullQuote: 'A consensus score tells you whether independent measurements lean the same way right now—it is not a guarantee of the next candle.',
      takeaways: [
        'Combining trend, mean-reversion, volatility, and statistical models reduces single-indicator blind spots.',
        'Mixed signals (near 50/50 split) are a loud invitation to sit on your hands.',
        'Always verify price structure, live spread, and news calendar manually before clicking in a broker.',
      ],
      subsections: [
        {
          heading: 'Why several simple votes beat one complicated curve',
          body: [
            'Every single formula has a blind spot. Moving averages shine during smooth trends and get chewed up in flat ranges. Oscillators catch turning points inside boxes and sell too early in breakouts. By scoring multiple distinct families side by side—trend persistence, volatility compression, momentum divergence, and mean reversion—Aitken Trade highlights when markets agree versus when they are arguing.',
          ],
        },
        {
          heading: 'Healthy skepticism is your best edge',
          body: [
            'Never risk real money purely because a dashboard turns bright green. Treat any model reading as the start of a checklist: Does the higher timeframe agree? Is the spread tight? Is high-impact news clear? Does the stop sit at a logical invalidation point?',
          ],
        },
      ],
    },
    {
      id: 'art-nairobi-routine',
      section: 'articles',
      numberLabel: 'Essay 09',
      category: 'Daily Workflow',
      title: 'The Nairobi Pre-Market Routine (EAT Clock)',
      subtitle: 'Living in East Africa lines you up beautifully with both London and New York—if you protect your hours.',
      readingTime: '5 min read',
      authorNote: 'Built around GMT+3 (EAT)',
      pullQuote: 'You do not need to trade twelve hours a day. Ninety clean minutes during the London/New York overlap beat eight sleepy hours.',
      takeaways: [
        '10:00–12:00 EAT captures the London morning move with fresh European volume.',
        '15:00–18:00 EAT catches the highest-liquidity overlap between London and New York.',
        'Skip late-night chasing past 21:00 EAT unless you strictly manage swing stops.',
      ],
      subsections: [
        {
          heading: 'A realistic 30-minute morning brief',
          body: [
            '09:30 EAT: Check the live USD/KES reference and economic calendar for red-folder events. 09:40 EAT: Scan your active watch list across Forex, Gold, Indices, and Crypto—narrow it down to two clean charts, not twenty. 09:50 EAT: Write your invalidation level and max dollar risk on paper before price moves.',
            '10:00–12:30 EAT: Execute only if your pre-planned level trades cleanly. Close the platform at lunch if nothing triggered. Doing nothing when no setup qualifies is a professional result.',
          ],
        },
      ],
    },
    {
      id: 'art-live-readiness',
      section: 'articles',
      numberLabel: 'Essay 10',
      category: 'Go-Live Checklist',
      title: 'Paper to Live: Earning the Right to Risk Real Cash',
      subtitle: 'Nobody moves from driving school to Nairobi Expressway on day one. Graduate by proof, not impatience.',
      readingTime: '6 min read',
      authorNote: 'Honest graduation standard',
      pullQuote: 'If you cannot follow your own rules on demo for thirty straight trades, real money will not magically teach you discipline.',
      takeaways: [
        'Complete at least 30 logged paper trades across changing market moods before funding a live broker.',
        'Start live with micro size (0.01 lots) strictly to learn real emotions, slippage, and spreads.',
        'Scale risk up only after three positive, rule-compliant months—never after one lucky week.',
      ],
      subsections: [
        {
          heading: 'Six green lights before depositing live funds',
          body: [
            '1. Positive expectancy across 30+ logged demo trades with realistic spreads turned on. 2. Zero rule breaks on stop-loss placement or daily loss cap. 3. Verified licensed broker chosen (never an unverified Telegram/DM platform). 4. Money you can leave untouched for a year without hurting rent, school fees, or business cash flow. 5. Written withdrawal rule—pay yourself a slice of winning quarters instead of letting everything ride. 6. Calm acceptance that every single trade can lose.',
          ],
        },
      ],
    },
  ];

  const bookletChapters: LibraryDocument[] = [
    {
      id: 'bk-01-overview',
      section: 'booklet',
      numberLabel: 'Chapter 01',
      category: 'Aitken Trade Handbook',
      title: 'Welcome to the Desk',
      subtitle: `Auto-synced manual · ${categoryCount} market categories · ${instrumentCount} live instruments · ${TRADING_STYLES.length} trading styles.`,
      readingTime: '4 min read',
      authorNote: `Edition: ${editionLabel}`,
      pullQuote: 'Built to slow you down right before an impulsive click—and give you clean math when a real setup appears.',
      takeaways: [
        'Aitken Trade is a research, multi-asset charting, risk-sizing, and journaling desk built around strict 1–2% risk discipline.',
        'Every quote displayed in active execution desks comes from live public feeds (Swissquote, Binance, Yahoo Finance)—no fabricated prices.',
        'This handbook updates itself automatically whenever instruments, categories, or trading styles change in code.',
      ],
      subsections: [
        {
          heading: 'What this edition covers right now',
          body: [
            `This live handbook reflects the exact configuration compiled into Aitken Trade as of ${editionLabel}: ${categoryCount} asset categories, ${instrumentCount} tradable instruments (${cryptoInstruments.length} open 24/7), and ${TRADING_STYLES.length} synchronized trading styles.`,
            ...categoryRosterLines,
          ],
        },
        {
          heading: 'How to move through the app without overwhelm',
          body: [
            'Begin in Overview to pick your asset category and symbol, check Entry Shield and live spread status, and verify model agreement. Open Live Charts when you want uninterrupted full-screen analysis with status bars tied to your exact asset. Use Position Calc before placing any trade in a real broker, and log every result inside Journal.',
          ],
        },
      ],
    },
    {
      id: 'bk-02-styles',
      section: 'booklet',
      numberLabel: 'Chapter 02',
      category: 'Aitken Trade Handbook',
      title: 'Trading Styles & The Multi-Model Sync',
      subtitle: 'How timeframe switches automatically align charts, risk limits, and model horizons.',
      readingTime: '4 min read',
      authorNote: `Synced directly with tradingStyles.ts (${TRADING_STYLES.length} styles)`,
      takeaways: [
        `Active styles: ${styleSummary}.`,
        'Switching chart interval automatically aligns your style readiness label (GO / WAIT / AVOID).',
        'Every instrument shares the same unified Trading Desk state—changing from Crypto to Forex updates charts, bias, and tickets together.',
      ],
      subsections: [
        {
          heading: 'Current style specifications',
          body: styleRosterLines,
        },
        {
          heading: 'Entry Shield safety checks',
          body: [
            'Entry Shield stands between impulse and execution. It monitors whether quotes are live or closed/after-hours, whether high-impact news sits in the pause window, and whether your chosen risk stays within the desk’s 1–2% maximum per-trade cap. After hours (weekends or feed pauses), traditional desks clearly mark closed markets while Crypto stays open 24/7.',
          ],
        },
      ],
    },
    {
      id: 'bk-03-broker-terminal',
      section: 'booklet',
      numberLabel: 'Chapter 03',
      category: 'Aitken Trade Handbook',
      title: 'Practice Terminal, Broker Desk & Security Locks',
      subtitle: 'Connecting official broker APIs honestly, locking sensitive tabs, and protecting your session.',
      readingTime: '5 min read',
      authorNote: 'Architecture & safety guide',
      takeaways: [
        'Practice MT5-style tickets run safely on live quotes without touching real funds.',
        'Real-life broker execution flows through licensed third-party broker APIs (such as Pepperstone cTrader Open API) configured strictly server-side.',
        'Sensitive tabs (Broker Desk, Settings, Journal, Algo Bot, and Proposals/Budgets) can be protected with server-hashed passcodes.',
      ],
      subsections: [
        {
          heading: 'Why API credentials never live in the browser',
          body: [
            'API tokens, access codes, SMS gateway keys, and Tab Lock passcodes stay strictly on the server (or in short-lived signed Bearer tokens held only in React memory). Locking or refreshing the browser clears unlock tokens immediately so nobody walking past your screen inherits an open Broker Desk or Settings tab.',
          ],
        },
        {
          heading: 'How to connect a live broker honestly',
          body: [
            'Aitken Trade never pretends to hold custody of client money. To trade real capital through the Live Broker Desk, configure server-side credentials for a licensed broker API (for example Pepperstone cTrader Open API via CTRADER_* env variables), keep CTRADER_ALLOW_LIVE="false" while testing on demo, and only flip live execution on once you have verified orders manually on your broker statement.',
          ],
        },
      ],
    },
    {
      id: 'bk-04-library-updates',
      section: 'booklet',
      numberLabel: 'Chapter 04',
      category: 'Aitken Trade Handbook',
      title: 'Keeping This Library Automatically Up to Date',
      subtitle: 'Why nothing in this booklet goes stale when you add a pair, category, or new feature.',
      readingTime: '3 min read',
      authorNote: 'Auto-sync architecture',
      pullQuote: 'Write the guide once from the same catalog that drives the screens, and the documentation stops drifting away from the product.',
      takeaways: [
        'All counts, symbol rosters, typical spreads, market hours, and trading styles pull live from marketCatalog.ts and tradingStyles.ts.',
        'All budget estimates automatically convert USD to live KES whenever the FX feed refreshes.',
        'Every download stamps the exact edition date and live configuration snapshot.',
      ],
      subsections: [
        {
          heading: 'What updates automatically',
          body: [
            'Whenever you add a new currency pair, crypto coin, commodity, index, or trading style in code, the Handbook chapter rosters, Proposal asset coverage lines, Django Blueprint export, and downloadable dossiers rebuild themselves immediately—no manual PDF rewriting required.',
          ],
        },
        {
          heading: 'Offline downloads that work everywhere',
          body: [
            'Every article, chapter, proposal, and budget exports cleanly as a self-contained file: PDF-ready HTML (with print layout ready for Save as PDF), clean Markdown (.md) for editing or Notion, and Spreadsheet CSV (.csv) for budgets. Nothing depends on popup windows or external servers.',
          ],
        },
      ],
    },
  ];

  const proposals: LibraryDocument[] = [
    {
      id: 'prop-trading-capital',
      section: 'proposals',
      numberLabel: 'Proposal 01',
      category: 'Trading Plan & Capital',
      title: 'Structured Trading Capital Proposal',
      subtitle: 'Three honest tiers ($250 Starter · $1,000 Disciplined · $5,000 Desk) built around survival first and steady compounding second.',
      readingTime: '6 min read',
      authorNote: `Live FX reference: 1 USD ≈ KSh ${usdKesRate.toFixed(2)}`,
      pullQuote: 'Investors do not fund excitement. They fund clear downside caps, auditable journals, and rules that stay identical on bad days.',
      takeaways: [
        'Every tier obeys the same hard risk ceiling: 0.5%–1.0% per trade, 3.0% daily stop, 8%–10% monthly review gate.',
        'No guaranteed returns are promised—targets describe disciplined execution process and R-multiple expectations.',
        'Capital stays strictly inside the trader’s own licensed brokerage account, never pooled informally.',
      ],
      subsections: [
        {
          heading: 'Executive Summary',
          body: [
            `This proposal outlines a disciplined multi-asset trading program run on Aitken Trade across ${instrumentCount} live instruments (${categoryCount} asset classes). All decisions require documented chart invalidation, verified spread conditions, and post-trade journaling. Capital remains in a regulated brokerage account held directly in the account holder’s legal name.`,
          ],
        },
        {
          heading: 'Three Capital Tiers',
          body: [
            `Tier A — Micro / Proof ($250 · approx. KSh ${Math.round(250 * usdKesRate).toLocaleString()}): Designed to bridge demo habits into live micro-lot execution (0.01 lot). Risk per trade capped at $2.50 (1%). Goal: 60 rule-compliant live trades with verified emotional discipline.`,
            `Tier B — Disciplined Solo ($1,000 · approx. KSh ${Math.round(1000 * usdKesRate).toLocaleString()}): Full risk-sizing precision across major FX, Gold, and liquid indices. Risk per trade $5–$10 (0.5%–1.0%). Daily stop $30. Quarterly profit-skim rule: withdraw 30% of net profits when equity hits a fresh peak.`,
            `Tier C — Desk Allocation ($5,000 · approx. KSh ${Math.round(5000 * usdKesRate).toLocaleString()}): Suitable only after 6+ months of audited positive journal results. Diversified watch list, lower 0.5%–0.75% risk per position ($25–$37.50), maximum two correlated trades open at once.`,
          ],
        },
        {
          heading: 'Governance & Reporting Cadence',
          body: [
            'Every Sunday: review exported CSV trade journal covering win rate, average R-multiple, slippage/spread drag, and rule adherence score. Any breach of the 3% daily loss limit triggers an automatic 48-hour trading pause and written review before resuming.',
          ],
        },
      ],
    },
    {
      id: 'prop-broker-platform',
      section: 'proposals',
      numberLabel: 'Proposal 02',
      category: 'Platform & Brokerage Roadmap',
      title: 'Aitken Trade Platform & Brokerage Partnership Proposal',
      subtitle: 'Realistic path from private research & education desk to licensed Introducing Broker, White-Label, or full retail brokerage.',
      readingTime: '7 min read',
      authorNote: `Edition: ${editionLabel}`,
      pullQuote: 'Build the trust, tools, and education audience first. Add regulatory licensing in stages—never put client money at risk ahead of legal authorization.',
      takeaways: [
        'Phase 1 (Immediate): Education desk, live analytics, paid handbooks, and disciplined journaling subscriptions.',
        'Phase 2 (6–12 months): Official Introducing Broker (IB) partnership or API bridge with an already regulated broker (CMA Kenya / FSCA / CySEC).',
        'Phase 3 (18–36 months): White-label execution or formal regulatory license application with segregated trust banking, AML/KYC officers, and compliance audits.',
      ],
      subsections: [
        {
          heading: 'The Problem We Solve',
          body: [
            'Retail traders in East Africa and emerging markets face two ugly extremes: noisy signal groups promising guaranteed riches with zero risk math, or intimidating institutional software disconnected from M-Pesa realities, EAT session clocks, and honest spread costs. Aitken Trade sits in the calm middle—practical multi-asset tools paired with plain-English discipline.',
          ],
        },
        {
          heading: 'Honest Legal & Brokerage Path',
          body: [
            'Holding real client deposits and matching real orders legally requires formal licensing (for example: Capital Markets Authority of Kenya non-dealing online FX broker license, South Africa FSCA, Cyprus CySEC, or UK FCA), segregated client trust accounts at Tier-1 banks, automated KYC/AML screening, negative-balance protection, and external financial audits.',
            'Because premature custody exposes founders to severe legal and financial liability, this proposal sequences revenue honestly: monetize analytics & curated Field Library editions first, connect users to regulated brokers via official APIs or transparent IB partnerships second, and only pursue direct brokerage licensing once capital reserves and compliance talent are secured.',
          ],
          callout: 'A broker without a verifiable license number on a public regulator register should never receive a single shilling of client deposits.',
        },
        {
          heading: 'Revenue Model (Zero Fake Promises)',
          body: [
            '1. Pro Workspace Subscriptions ($12–$29/month): Multi-asset desk, quant lab, journal cloud sync, alerts, and Tab Locks. 2. Downloadable Education Packs ($19–$49 one-time): Field Library booklets, strategy checklists, and live workshops. 3. Transparent Partner Revenue: Disclosed affiliate/IB rebates from regulated brokers where clients trade directly in their own names.',
          ],
        },
      ],
    },
  ];

  const budgets: BudgetSheet[] = [
    {
      id: 'bud-trader-setup',
      numberLabel: 'Budget 01',
      title: 'Personal Trader Setup & Learning Budget',
      subtitle: 'Realistic starter vs. committed trader expenses before risking serious capital.',
      currencyNote: `Converted using 1 USD ≈ KSh ${usdKesRate.toFixed(2)}`,
      summary: 'Keep fixed costs tiny while you learn. Every dollar saved on flashy courses or oversized screens belongs in your risk buffer.',
      lines: [
        { item: 'Reliable laptop / phone & UPS backup', notes: 'Prevents dropped connections during open trades', lowUsd: 280, highUsd: 750, cadence: 'One-Time' },
        { item: 'Core books & curated education', notes: 'Risk, market structure, and trading psychology', lowUsd: 40, highUsd: 160, cadence: 'One-Time' },
        { item: 'Fiber internet + mobile data failover', notes: 'Always keep a backup hotspot ready', lowUsd: 28, highUsd: 55, cadence: 'Monthly' },
        { item: 'Charting & research software', notes: 'Free tier works fine early; Pro optional', lowUsd: 0, highUsd: 30, cadence: 'Monthly' },
        { item: 'Starter live micro-account buffer', notes: 'Only after 30+ logged rule-compliant demo trades', lowUsd: 150, highUsd: 500, cadence: 'One-Time' },
        { item: 'Emergency non-trading cash reserve', notes: 'Separate bank/M-Pesa reserve for living bills', lowUsd: 300, highUsd: 1200, cadence: 'One-Time' },
      ],
      caveat: 'Do not buy expensive signal groups or funded-challenge resets before proving consistent execution on a free demo journal.',
    },
    {
      id: 'bud-app-infra',
      numberLabel: 'Budget 02',
      title: 'Aitken Trade App Hosting & Data Infrastructure',
      subtitle: 'Running the web app, database, live quotes, SMS alerts, and M-Pesa rails sustainably.',
      currencyNote: `Converted using 1 USD ≈ KSh ${usdKesRate.toFixed(2)}`,
      summary: 'Starts lean on free/developer cloud tiers and scales smoothly once paying subscribers cover monthly API costs.',
      lines: [
        { item: 'Custom domain (.com / .co.ke) & DNS', notes: 'Brand email + SSL certificates', lowUsd: 15, highUsd: 45, cadence: 'Annual' },
        { item: 'Cloud hosting (Node/Express + Vite)', notes: 'Starter Cloud Run / VPS vs dedicated growth', lowUsd: 10, highUsd: 85, cadence: 'Monthly' },
        { item: 'Database & Auth (Firebase / Postgres)', notes: 'Pay-as-you-go free tier early, scales with users', lowUsd: 0, highUsd: 60, cadence: 'Monthly' },
        { item: 'Commercial market data feed upgrade', notes: 'Optional TwelveData / Polygon commercial license', lowUsd: 29, highUsd: 249, cadence: 'Monthly' },
        { item: 'SMS alert gateway (Africa’s Talking / Twilio)', notes: 'Usage-based trade & session reminders', lowUsd: 8, highUsd: 65, cadence: 'Monthly' },
        { item: 'M-Pesa Daraja / card payment fees', notes: 'Standard PSP setup & per-transaction percentages', lowUsd: 0, highUsd: 40, cadence: 'Monthly' },
        { item: 'External security & legal Terms review', notes: 'Privacy notice, risk disclosure, code audit', lowUsd: 400, highUsd: 1800, cadence: 'One-Time' },
      ],
      caveat: 'Commercial redistribution of live quotes requires paid exchange/vendor licenses before charging external subscribers.',
    },
    {
      id: 'bud-broker-licensing',
      numberLabel: 'Budget 03',
      title: 'Real-Life Brokerage vs. Partner Licensing Reality',
      subtitle: 'Honest cost comparison: Introducing Broker vs. White-Label vs. Full Licensed Broker.',
      currencyNote: `Converted using 1 USD ≈ KSh ${usdKesRate.toFixed(2)}`,
      summary: 'Most founders underestimate regulatory capital reserves by 10×. Compare the three legal routes side by side before spending.',
      lines: [
        { item: 'Route 1: Introducing Broker (IB) / Affiliate', notes: 'Company registration, website, compliance disclosures', lowUsd: 500, highUsd: 3500, cadence: 'One-Time' },
        { item: 'Route 2: MT5 / cTrader White-Label Setup', notes: 'Branded frontend on licensed broker infrastructure', lowUsd: 15000, highUsd: 55000, cadence: 'One-Time' },
        { item: 'Route 2: Monthly White-Label & Bridge Fee', notes: 'Server hosting, liquidity bridge, support desk', lowUsd: 2500, highUsd: 8500, cadence: 'Monthly' },
        { item: 'Route 3: Non-Dealing FX Broker Legal & Filing', notes: 'CMA Kenya / FSCA-style counsel, AML manuals, audits', lowUsd: 45000, highUsd: 180000, cadence: 'One-Time' },
        { item: 'Route 3: Paid-Up Regulatory Capital Reserve', notes: 'Locked minimum capital (varies strictly by regulator)', lowUsd: 250000, highUsd: 1000000, cadence: 'One-Time' },
        { item: 'Route 3: KYC/AML Vendor & Compliance Officer', notes: 'Ongoing screening, reporting, segregated bank audits', lowUsd: 6000, highUsd: 20000, cadence: 'Monthly' },
      ],
      caveat: 'Figures are realistic planning ranges for due diligence only, not legal or regulatory fee quotes. Always confirm exact statutory capital with licensed local counsel.',
    },
  ];

  return {
    editionLabel,
    syncedAtIso,
    usdKesRate,
    ownerName,
    liveCounts: {
      categories: categoryCount,
      instruments: instrumentCount,
      crypto24x7: cryptoInstruments.length,
      styles: TRADING_STYLES.length,
      articles: articles.length,
      chapters: bookletChapters.length,
      proposals: proposals.length,
      budgets: budgets.length,
    },
    articles,
    bookletChapters,
    proposals,
    budgets,
  };
}

function renderDocumentMarkdown(doc: LibraryDocument, editionLabel: string): string {
  const lines: string[] = [
    `# ${doc.title}`,
    `_${doc.subtitle}_`,
    '',
    `**${doc.numberLabel}** · ${doc.category} · ${doc.readingTime} · Edition: ${editionLabel}`,
    '',
  ];
  if (doc.pullQuote) {
    lines.push(`> "${doc.pullQuote}"`, '');
  }
  lines.push('## Key Takeaways', '');
  for (const t of doc.takeaways) {
    lines.push(`- ${t}`);
  }
  lines.push('');
  for (const sub of doc.subsections) {
    lines.push(`## ${sub.heading}`, '');
    for (const p of sub.body) {
      lines.push(p, '');
    }
    if (sub.callout) {
      lines.push(`> **Desk Note:** ${sub.callout}`, '');
    }
  }
  return lines.join('\n');
}

function renderBudgetMarkdown(sheet: BudgetSheet, usdKesRate: number): string {
  const lines: string[] = [
    `# ${sheet.title}`,
    `_${sheet.subtitle}_`,
    '',
    sheet.summary,
    '',
    `| Item | Cadence | Low (USD) | High (USD) | Low (KES) | High (KES) | Notes |`,
    `| :--- | :--- | ---: | ---: | ---: | ---: | :--- |`,
  ];
  for (const l of sheet.lines) {
    lines.push(
      `| ${l.item} | ${l.cadence} | $${l.lowUsd.toLocaleString()} | $${l.highUsd.toLocaleString()} | KSh ${Math.round(l.lowUsd * usdKesRate).toLocaleString()} | KSh ${Math.round(l.highUsd * usdKesRate).toLocaleString()} | ${l.notes} |`,
    );
  }
  lines.push('', `> **Note:** ${sheet.caveat}`, '');
  return lines.join('\n');
}

function wrapPrintableHtml(title: string, subtitle: string, bodyHtml: string, editionLabel: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Aitken Trade</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 40px 20px;
      font-family: Georgia, "Times New Roman", serif;
      color: #1c1917;
      background: #fafaf7;
      line-height: 1.65;
    }
    .sheet {
      max-width: 780px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e7e5e4;
      padding: 48px 52px;
      border-radius: 6px;
    }
    .eyebrow {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #065f46;
      margin-bottom: 10px;
    }
    h1 { font-size: 32px; line-height: 1.15; margin: 0 0 10px; color: #0c0a09; }
    h2 { font-size: 20px; line-height: 1.25; margin: 28px 0 8px; color: #1c1917; border-bottom: 1px solid #e7e5e4; padding-bottom: 6px; }
    h3 { font-size: 15px; margin: 18px 0 6px; color: #065f46; font-family: system-ui, -apple-system, sans-serif; }
    p { margin: 0 0 12px; font-size: 15px; }
    .subtitle { font-size: 17px; color: #57534e; font-style: italic; margin-bottom: 18px; }
    .meta {
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 12px;
      color: #78716c;
      border-top: 1px solid #e7e5e4;
      border-bottom: 1px solid #e7e5e4;
      padding: 10px 0;
      margin-bottom: 24px;
    }
    blockquote {
      margin: 20px 0;
      padding: 12px 18px;
      border-left: 3px solid #b45309;
      background: #fffbeb;
      font-style: italic;
      color: #292524;
    }
    .callout {
      margin: 16px 0;
      padding: 12px 16px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      border-radius: 4px;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 13px;
      color: #064e3b;
    }
    ul { padding-left: 20px; margin: 8px 0 18px; }
    li { margin-bottom: 6px; font-size: 14px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-family: system-ui, -apple-system, sans-serif; font-size: 12.5px; }
    th, td { border-bottom: 1px solid #e7e5e4; padding: 8px 6px; text-align: left; vertical-align: top; }
    th { font-weight: 600; color: #44403c; background: #f5f5f4; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .page-break { page-break-before: always; break-before: page; margin-top: 40px; padding-top: 24px; border-top: 2px solid #1c1917; }
    .footer {
      margin-top: 36px;
      padding-top: 14px;
      border-top: 1px solid #e7e5e4;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 11px;
      color: #78716c;
      display: flex;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { border: none; padding: 0; max-width: 100%; }
    }
  </style>
</head>
<body>
  <article class="sheet">
    <div class="eyebrow">Aitken Trade · Field Library</div>
    <h1>${escapeHtml(title)}</h1>
    <div class="subtitle">${escapeHtml(subtitle)}</div>
    <div class="meta">Edition: ${escapeHtml(editionLabel)} · Print or choose “Save as PDF” in your browser for a crisp PDF copy.</div>
    ${bodyHtml}
    <div class="footer">
      <span>Aitken Trade — Education, Research &amp; Risk Discipline</span>
      <span>Educational &amp; planning material only. Not investment or legal advice.</span>
    </div>
  </article>
</body>
</html>`;
}

function renderDocumentBodyHtml(doc: LibraryDocument): string {
  const quote = doc.pullQuote ? `<blockquote>${escapeHtml(doc.pullQuote)}</blockquote>` : '';
  const takeaways = `<h3>Key Takeaways</h3><ul>${doc.takeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
  const sections = doc.subsections
    .map((s) => {
      const paras = s.body.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
      const callout = s.callout ? `<div class="callout"><strong>Desk Note:</strong> ${escapeHtml(s.callout)}</div>` : '';
      return `<h2>${escapeHtml(s.heading)}</h2>${paras}${callout}`;
    })
    .join('');
  return `<div class="eyebrow">${escapeHtml(doc.numberLabel)} · ${escapeHtml(doc.category)} · ${escapeHtml(doc.readingTime)}</div>${quote}${takeaways}${sections}`;
}

function renderBudgetTableHtml(sheet: BudgetSheet, usdKesRate: number): string {
  const rows = sheet.lines
    .map(
      (l) => `<tr>
        <td><strong>${escapeHtml(l.item)}</strong><br/><span style="color:#57534e;font-size:11.5px;">${escapeHtml(l.notes)}</span></td>
        <td>${escapeHtml(l.cadence)}</td>
        <td class="num">$${l.lowUsd.toLocaleString()}</td>
        <td class="num">$${l.highUsd.toLocaleString()}</td>
        <td class="num">KSh ${Math.round(l.lowUsd * usdKesRate).toLocaleString()}</td>
        <td class="num">KSh ${Math.round(l.highUsd * usdKesRate).toLocaleString()}</td>
      </tr>`,
    )
    .join('');
  return `<p>${escapeHtml(sheet.summary)}</p>
    <table>
      <thead>
        <tr>
          <th>Line Item</th>
          <th>Cadence</th>
          <th class="num">Low (USD)</th>
          <th class="num">High (USD)</th>
          <th class="num">Low (KES)</th>
          <th class="num">High (KES)</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="callout"><strong>Important:</strong> ${escapeHtml(sheet.caveat)}</div>`;
}

export function exportItemAsMarkdown(doc: LibraryDocument, editionLabel: string): void {
  const safeName = doc.id.replace(/[^a-z0-9-_]/gi, '_');
  triggerBlobDownload(
    `aitken-trade-${safeName}.md`,
    renderDocumentMarkdown(doc, editionLabel),
    'text/markdown;charset=utf-8',
  );
}

export function exportItemAsPrintableHtml(doc: LibraryDocument, editionLabel: string): void {
  const safeName = doc.id.replace(/[^a-z0-9-_]/gi, '_');
  const html = wrapPrintableHtml(doc.title, doc.subtitle, renderDocumentBodyHtml(doc), editionLabel);
  triggerBlobDownload(`aitken-trade-${safeName}.html`, html, 'text/html;charset=utf-8');
}

export function exportBudgetAsCsv(sheet: BudgetSheet, usdKesRate: number): void {
  const header = ['Item', 'Cadence', 'Low (USD)', 'High (USD)', 'Low (KES)', 'High (KES)', 'Notes'];
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = sheet.lines.map((l) =>
    [
      q(l.item),
      q(l.cadence),
      l.lowUsd,
      l.highUsd,
      Math.round(l.lowUsd * usdKesRate),
      Math.round(l.highUsd * usdKesRate),
      q(l.notes),
    ].join(','),
  );
  const csv = [header.map(q).join(','), ...rows].join('\r\n');
  const safeName = sheet.id.replace(/[^a-z0-9-_]/gi, '_');
  triggerBlobDownload(`aitken-trade-${safeName}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportBudgetAsPrintableHtml(
  sheet: BudgetSheet,
  usdKesRate: number,
  editionLabel: string,
): void {
  const safeName = sheet.id.replace(/[^a-z0-9-_]/gi, '_');
  const html = wrapPrintableHtml(
    sheet.title,
    sheet.subtitle,
    renderBudgetTableHtml(sheet, usdKesRate),
    `${editionLabel} · ${sheet.currencyNote}`,
  );
  triggerBlobDownload(`aitken-trade-${safeName}.html`, html, 'text/html;charset=utf-8');
}

export function exportCompleteDossierHtml(library: KnowledgeLibraryBundle): void {
  const tocItems = [
    ...library.articles.map((d) => `<li><strong>${escapeHtml(d.numberLabel)}:</strong> ${escapeHtml(d.title)}</li>`),
    ...library.bookletChapters.map((d) => `<li><strong>${escapeHtml(d.numberLabel)}:</strong> ${escapeHtml(d.title)}</li>`),
    ...library.proposals.map((d) => `<li><strong>${escapeHtml(d.numberLabel)}:</strong> ${escapeHtml(d.title)}</li>`),
    ...library.budgets.map((b) => `<li><strong>${escapeHtml(b.numberLabel)}:</strong> ${escapeHtml(b.title)}</li>`),
  ].join('');

  const body = `
    <p>Compiled automatically from live Aitken Trade configuration: <strong>${library.liveCounts.categories} categories</strong>, <strong>${library.liveCounts.instruments} instruments</strong> (${library.liveCounts.crypto24x7} live 24/7 Crypto), and <strong>${library.liveCounts.styles} trading styles</strong>. Live FX conversion reference: <strong>1 USD ≈ KSh ${library.usdKesRate.toFixed(2)}</strong>.</p>
    <h2>Table of Contents</h2>
    <ul>${tocItems}</ul>
    ${library.articles
      .map(
        (d) => `<div class="page-break"><h1>${escapeHtml(d.title)}</h1><div class="subtitle">${escapeHtml(d.subtitle)}</div>${renderDocumentBodyHtml(d)}</div>`,
      )
      .join('')}
    ${library.bookletChapters
      .map(
        (d) => `<div class="page-break"><h1>${escapeHtml(d.title)}</h1><div class="subtitle">${escapeHtml(d.subtitle)}</div>${renderDocumentBodyHtml(d)}</div>`,
      )
      .join('')}
    ${library.proposals
      .map(
        (d) => `<div class="page-break"><h1>${escapeHtml(d.title)}</h1><div class="subtitle">${escapeHtml(d.subtitle)}</div>${renderDocumentBodyHtml(d)}</div>`,
      )
      .join('')}
    ${library.budgets
      .map(
        (b) => `<div class="page-break"><div class="eyebrow">${escapeHtml(b.numberLabel)} · Budget Sheet</div><h1>${escapeHtml(b.title)}</h1><div class="subtitle">${escapeHtml(b.subtitle)}</div>${renderBudgetTableHtml(b, library.usdKesRate)}</div>`,
      )
      .join('')}
  `;

  const html = wrapPrintableHtml(
    'Aitken Trade — Complete Field Dossier',
    'Curated trading education essays, live-synced app handbook, executive proposals, and USD/KES itemized budgets.',
    body,
    library.editionLabel,
  );
  triggerBlobDownload('aitken-trade-complete-field-dossier.html', html, 'text/html;charset=utf-8');
}

export function exportCompleteDossierMarkdown(library: KnowledgeLibraryBundle): void {
  const parts: string[] = [
    `# Aitken Trade — Complete Field Dossier`,
    `_Edition: ${library.editionLabel} · ${library.liveCounts.categories} categories · ${library.liveCounts.instruments} instruments · 1 USD ≈ KSh ${library.usdKesRate.toFixed(2)}_`,
    '',
    '---',
    '',
    ...library.articles.map((d) => renderDocumentMarkdown(d, library.editionLabel) + '\n---\n'),
    ...library.bookletChapters.map((d) => renderDocumentMarkdown(d, library.editionLabel) + '\n---\n'),
    ...library.proposals.map((d) => renderDocumentMarkdown(d, library.editionLabel) + '\n---\n'),
    ...library.budgets.map((b) => renderBudgetMarkdown(b, library.usdKesRate) + '\n---\n'),
  ];
  triggerBlobDownload(
    'aitken-trade-complete-field-dossier.md',
    parts.join('\n'),
    'text/markdown;charset=utf-8',
  );
}
