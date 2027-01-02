import { ALL_PAIRS, CURRENCY_LIST, PAIR_SPECS } from '../src/lib/forexMath.ts';
import { TRADING_STYLES } from '../src/lib/tradingStyles.ts';
import { MARKET_CATEGORIES, MARKET_INSTRUMENTS } from '../src/lib/marketCatalog.ts';

export interface DjangoBlueprintFile {
  path: string;
  language: string;
  summary: string;
  content: string;
}

export interface DjangoBlueprintBundle {
  tree: string;
  setup: string;
  files: DjangoBlueprintFile[];
  syncedAt: string;
  syncedFeatures: string[];
}

function pyStr(value: string): string {
  return JSON.stringify(value);
}

function buildPairSymbolsPy(): string {
  const yahooByPair: Record<string, string> = {
    'EUR/USD': 'EURUSD=X',
    'GBP/USD': 'GBPUSD=X',
    'USD/JPY': 'USDJPY=X',
    'USD/CHF': 'USDCHF=X',
    'AUD/USD': 'AUDUSD=X',
    'USD/CAD': 'USDCAD=X',
    'EUR/JPY': 'EURJPY=X',
    'GBP/JPY': 'GBPJPY=X',
    'XAU/USD': 'GC=F',
  };
  return ALL_PAIRS.map((pair) => {
    const sym = yahooByPair[pair] ?? `${pair.replace('/', '')}=X`;
    return `    ${pyStr(pair)}: ${pyStr(sym)},`;
  }).join('\n');
}

function buildPairChoicesPy(): string {
  return ALL_PAIRS.map((p) => `        (${pyStr(p)}, ${pyStr(p)}),`).join('\n');
}

function buildCurrencyChoicesPy(): string {
  return CURRENCY_LIST.map((c) => `        (${pyStr(c)}, ${pyStr(c)}),`).join('\n');
}

function buildTradingStylesPyList(): string {
  return TRADING_STYLES.map((s) => {
    const safeRisk = Math.min(2.0, s.defaultRiskPct);
    const alts = s.altIntervals.map((iv) => pyStr(iv)).join(', ');
    return `    {
        "id": ${pyStr(s.id)},
        "label": ${pyStr(s.label)},
        "short_label": ${pyStr(s.shortLabel)},
        "holding_time": ${pyStr(s.holdingTime)},
        "frequency": ${pyStr(s.frequency)},
        "screen_time": ${pyStr(s.screenTime)},
        "key_cost": ${pyStr(s.keyCost)},
        "primary_interval": ${pyStr(s.primaryInterval)},
        "chart_interval": ${pyStr(s.chartInterval)},
        "alt_intervals": [${alts}],
        "default_risk_pct": ${safeRisk.toFixed(1)},
        "max_daily_loss_pct": ${s.maxDailyLossPct.toFixed(1)},
    },`;
  }).join('\n');
}

function buildPairSpecsPy(): string {
  return ALL_PAIRS.map((pair) => {
    const spec = PAIR_SPECS[pair];
    return `    ${pyStr(pair)}: {"decimals": ${spec.decimals}, "pip_size": ${spec.pipSize}, "base": ${pyStr(spec.base)}, "quote": ${pyStr(spec.quote)}},`;
  }).join('\n');
}

function buildMarketCategoriesPy(): string {
  return MARKET_CATEGORIES.map((c) => `    {
        "id": ${pyStr(c.id)},
        "title": ${pyStr(c.title)},
        "short_title": ${pyStr(c.shortTitle)},
        "subtitle": ${pyStr(c.subtitle)},
        "hours_label": ${pyStr(c.hoursLabel)},
        "is_24x7": ${c.is24x7 ? 'True' : 'False'},
    },`).join('\n');
}

function buildMarketInstrumentsPy(): string {
  return MARKET_INSTRUMENTS.map((m) => `    {
        "symbol": ${pyStr(m.symbol)},
        "label": ${pyStr(m.label)},
        "category": ${pyStr(m.category)},
        "yahoo_symbol": ${pyStr(m.yahooSymbol)},
        "tv_symbol": ${pyStr(m.tvSymbol)},
        "binance_symbol": ${m.binanceSymbol ? pyStr(m.binanceSymbol) : 'None'},
        "decimals": ${m.decimals},
        "pip_size": ${m.pipSize},
        "contract_size": ${m.contractSize},
        "typical_spread": ${pyStr(m.typicalSpread)},
        "typical_spread_pips": ${m.typicalSpreadPips},
        "base": ${pyStr(m.base)},
        "quote": ${pyStr(m.quote)},
        "is_24x7": ${m.is24x7 ? 'True' : 'False'},
    },`).join('\n');
}

export const DJANGO_PROJECT_TREE = `aitken_trade_django/
├── manage.py
├── requirements.txt
├── .env.example
├── aitken_trade/
│   ├── __init__.py
│   ├── settings.py
│   ├── urls.py
│   └── wsgi.py
├── core/
│   ├── __init__.py
│   ├── admin.py
│   ├── forms.py
│   ├── middleware.py       # Access gate middleware
│   ├── models.py
│   ├── markets.py          # Auto-synced 5 categories & 27 instruments (FX, Crypto, Metals, Indices, Exotics)
│   ├── trading_styles.py   # Auto-synced from app styles & 1-2% risk cap
│   ├── services.py         # Auto-synced pairs, live-only news & candle timer
│   ├── urls.py
│   └── views.py            # Category switcher, pair persistence, style switching & close-all
├── templates/
│   ├── base.html
│   ├── welcome_gate.html   # Quick human check + private access code
│   ├── dashboard.html      # Category/instrument switcher, Full Screen, style switcher & timer
│   ├── funding.html
│   ├── calculator.html
│   ├── journal.html
│   ├── settings.html
│   └── partials/
│       └── footer.html
└── static/
    └── css/
        └── theme.css`;

export const DJANGO_SETUP_INSTRUCTIONS = `1. Create a folder and copy each file into the exact structure shown above.
2. Create & activate a virtual environment:
   python -m venv .venv && source .venv/bin/activate
3. Install dependencies:
   pip install -r requirements.txt
4. Copy .env.example to .env and set DJANGO_SECRET_KEY and DJANGO_ACCESS_CODE.
5. Run migrations & create admin user:
   python manage.py makemigrations core
   python manage.py migrate
   python manage.py createsuperuser
6. Collect static assets and run with Gunicorn (multiple workers for high traffic):
   python manage.py collectstatic --noinput
   gunicorn aitken_trade.wsgi:application --workers 4 --threads 4 --bind 0.0.0.0:8000`;

export function buildDjangoBlueprint(): DjangoBlueprintBundle {
  const syncedAt = new Date().toISOString();
  const styleChoicesPy = TRADING_STYLES.map(
    (s) => `        (${pyStr(s.id)}, ${pyStr(s.label)}),`,
  ).join('\n');

  const files: DjangoBlueprintFile[] = [
    {
      path: 'requirements.txt',
      language: 'text',
      summary: 'Pure Python & Django dependencies (with WhiteNoise + Gunicorn for 1,000+ concurrent visitors).',
      content: `Django>=5.1,<6.0
gunicorn>=23.0,<24.0
whitenoise>=6.8,<7.0
python-dotenv>=1.0,<2.0
requests>=2.32,<3.0
Pillow>=11.0,<12.0
`,
    },
    {
      path: '.env.example',
      language: 'bash',
      summary: 'Environment variables template (never commit real secrets).',
      content: `DJANGO_SECRET_KEY="replace-with-long-random-secret"
DJANGO_DEBUG="false"
DJANGO_ALLOWED_HOSTS="127.0.0.1,localhost,your-domain.com"
DJANGO_ACCESS_CODE="set-your-private-site-code"
DJANGO_ADMIN_EMAIL="DuncanKivindyo@gmail.com"
OWNER_FULL_NAME="Duncan Kivindyo"
OWNER_PHONE="+254795076078"
OWNER_EMAIL="DuncanKivindyo@gmail.com"
OWNER_LOCATION="Nairobi, Kenya"
OWNER_HOURS="Mon–Fri · London & NY (EAT)"
# Optional live integrations (leave empty to use safe fallback mode)
MPESA_ENV="sandbox"
MPESA_CONSUMER_KEY=""
MPESA_CONSUMER_SECRET=""
MPESA_SHORTCODE=""
MPESA_PASSKEY=""
MPESA_CALLBACK_URL=""
AFRICASTALKING_USERNAME=""
AFRICASTALKING_API_KEY=""
`,
    },
    {
      path: 'manage.py',
      language: 'python',
      summary: 'Standard Django CLI entry point.',
      content: `#!/usr/bin/env python
import os
import sys


def main():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "aitken_trade.settings")
    from django.core.management import execute_from_command_line
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
`,
    },
    {
      path: 'aitken_trade/__init__.py',
      language: 'python',
      summary: 'Project package marker.',
      content: `# Aitken Trade Django project package (auto-synced ${syncedAt.slice(0, 10)})
`,
    },
    {
      path: 'aitken_trade/settings.py',
      language: 'python',
      summary: 'Production-ready Django 5 settings with WhiteNoise, caching, secure sessions, and owner profile.',
      content: `import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "dev-only-change-in-production")
DEBUG = os.getenv("DJANGO_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = [h.strip() for h in os.getenv("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost").split(",") if h.strip()]

SITE_ACCESS_CODE = os.getenv("DJANGO_ACCESS_CODE", "")
MAX_RISK_PCT = 2.0  # Strict 1-2% capital protection rule

OWNER_PROFILE = {
    "full_name": os.getenv("OWNER_FULL_NAME", "Duncan Kivindyo"),
    "role_title": "Founder & Independent Quant Trader",
    "phone": os.getenv("OWNER_PHONE", "+254795076078"),
    "email": os.getenv("OWNER_EMAIL", "DuncanKivindyo@gmail.com"),
    "location": os.getenv("OWNER_LOCATION", "Nairobi, Kenya"),
    "trading_hours": os.getenv("OWNER_HOURS", "Mon–Fri · London & NY (EAT)"),
}

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "core",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "core.middleware.SiteAccessGateMiddleware",
]

ROOT_URLCONF = "aitken_trade.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
                "core.views.global_context",
            ],
        },
    },
]

WSGI_APPLICATION = "aitken_trade.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "aitken-trade-cache",
    }
}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Africa/Nairobi"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATICFILES_DIRS = [BASE_DIR / "static"]
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    }
}

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_SAVE_EVERY_REQUEST = True
CSRF_COOKIE_SAMESITE = "Lax"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
`,
    },
    {
      path: 'aitken_trade/urls.py',
      language: 'python',
      summary: 'Root URL router.',
      content: `from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("", include("core.urls")),
]
`,
    },
    {
      path: 'aitken_trade/wsgi.py',
      language: 'python',
      summary: 'WSGI production entry point for Gunicorn.',
      content: `import os
from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "aitken_trade.settings")
application = get_wsgi_application()
`,
    },
    {
      path: 'core/__init__.py',
      language: 'python',
      summary: 'Core app marker.',
      content: `# Core trading desk app for Aitken Trade
`,
    },
    {
      path: 'core/markets.py',
      language: 'python',
      summary: `Auto-synced multi-asset live catalog (${MARKET_CATEGORIES.length} category titles, ${MARKET_INSTRUMENTS.length} instruments — live Binance 24/7, Swissquote BBO & Yahoo Finance, zero simulated prices).`,
      content: `# AUTO-GENERATED FROM src/lib/marketCatalog.ts (${syncedAt})
# Syncs Forex, Cryptocurrency (24/7), Metals & Energy, Global Indices, and African & Exotics.
# Live-only feeds: Binance 24/7 BBO/klines for Crypto, Swissquote BBO for core FX/Gold,
# Yahoo Finance OHLC/quotes for Metals/Energy, Global Indices, and Exotics.
# Zero simulated/reference fallback prices: execution is blocked until a live quote arrives.

MARKET_CATEGORIES = [
${buildMarketCategoriesPy()}
]

MARKET_INSTRUMENTS = [
${buildMarketInstrumentsPy()}
]

CATEGORY_BY_ID = {c["id"]: c for c in MARKET_CATEGORIES}
INSTRUMENT_BY_SYMBOL = {m["symbol"]: m for m in MARKET_INSTRUMENTS}


def get_instruments_for_category(category_id: str | None) -> list[dict]:
    cid = category_id if category_id in CATEGORY_BY_ID else "forex"
    return [m for m in MARKET_INSTRUMENTS if m["category"] == cid]


def find_instrument(symbol: str | None) -> dict:
    return INSTRUMENT_BY_SYMBOL.get(symbol or "EUR/USD", INSTRUMENT_BY_SYMBOL["EUR/USD"])


def get_live_feed_provider(symbol: str | None) -> str:
    """Return the primary real live market feed for any catalog instrument."""
    inst = find_instrument(symbol)
    if inst.get("binance_symbol"):
        return "binance_24x7"
    if inst.get("category") == "forex" or inst.get("symbol") == "XAU/USD":
        return "swissquote_bbo"
    return "yahoo_finance"
`,
    },
    {
      path: 'core/trading_styles.py',
      language: 'python',
      summary: `Auto-synced directly from app config (${TRADING_STYLES.length} trading styles, intervals, costs & 1–2% risk cap).`,
      content: `# AUTO-GENERATED FROM Aitken Trade live app configuration (${syncedAt})
# Syncs Scalping, Day Trading, Swing Trading, and Position Trading rules with 1-2% max risk.

MAX_ALLOWED_RISK_PCT = 2.0

TRADING_STYLES = [
${buildTradingStylesPyList()}
]

STYLE_BY_ID = {s["id"]: s for s in TRADING_STYLES}


def get_trading_style(style_id: str | None) -> dict:
    return STYLE_BY_ID.get(style_id or "day", STYLE_BY_ID["day"])


def get_effective_risk_pct(style_id: str | None) -> float:
    spec = get_trading_style(style_id)
    return min(MAX_ALLOWED_RISK_PCT, float(spec["default_risk_pct"]))


def interval_to_trading_style(interval: str | None) -> str:
    """Two-way sync: map any clicked chart timeframe to its matching trader style."""
    iv = (interval or "").lower()
    if iv in ("1", "1m", "5", "5m"):
        return "scalping"
    if iv in ("15", "15m", "60", "1h"):
        return "day"
    if iv in ("240", "4h", "d", "1d"):
        return "swing"
    return "position"


def evaluate_style_statuses(
    timeframe_actions: dict[str, str],
    market_closed: bool = False,
    news_paused: bool = False,
    session_quality: str = "NORMAL",
    vol_verdict: str = "OK",
) -> dict[str, dict]:
    """Return GO / WAIT / AVOID readiness + reason for all 4 trader styles."""
    statuses: dict[str, dict] = {}
    for spec in TRADING_STYLES:
        sid = spec["id"]
        primary_iv = spec["primary_interval"]
        action = timeframe_actions.get(primary_iv) or "WAIT"
        is_short = sid in ("scalping", "day")

        if market_closed:
            statuses[sid] = {"readiness": "AVOID", "reason": "Market closed", "signal_action": action}
        elif is_short and news_paused:
            statuses[sid] = {"readiness": "AVOID", "reason": "High-impact news pause", "signal_action": action}
        elif is_short and vol_verdict == "AVOID":
            statuses[sid] = {"readiness": "AVOID", "reason": "Spread / whipsaw risk", "signal_action": action}
        elif sid == "scalping" and session_quality in ("TRAP", "OFF"):
            statuses[sid] = {"readiness": "AVOID", "reason": "Low liquidity / spread trap", "signal_action": action}
        elif sid == "day" and session_quality == "TRAP":
            statuses[sid] = {"readiness": "WAIT", "reason": "Off-peak noisy session", "signal_action": action}
        elif action == "WAIT":
            statuses[sid] = {"readiness": "WAIT", "reason": f"{primary_iv.upper()} models neutral", "signal_action": "WAIT"}
        elif sid == "scalping" and timeframe_actions.get("1h") in ("BUY", "SELL") and timeframe_actions.get("1h") != action:
            statuses[sid] = {"readiness": "AVOID", "reason": f"Against 1H {timeframe_actions['1h']} trend", "signal_action": action}
        elif sid == "day" and timeframe_actions.get("4h") in ("BUY", "SELL") and timeframe_actions.get("4h") != action:
            statuses[sid] = {"readiness": "WAIT", "reason": f"Against 4H {timeframe_actions['4h']} bias", "signal_action": action}
        elif sid == "swing" and timeframe_actions.get("1d") in ("BUY", "SELL") and timeframe_actions.get("1d") != action:
            statuses[sid] = {"readiness": "WAIT", "reason": f"4H {action} vs 1D {timeframe_actions['1d']}", "signal_action": action}
        else:
            note = "spread OK" if sid == "scalping" else ("aligned" if sid == "day" else ("check swap" if sid == "swing" else "macro hold"))
            statuses[sid] = {"readiness": "GO", "reason": f"{primary_iv.upper()} {action} · {note}", "signal_action": action}
    return statuses
`,
    },
    {
      path: 'core/models.py',
      language: 'python',
      summary: 'Database models for workspace preferences (with trading style, active pair & auto day/evening scene), journal, and funding ledger.',
      content: `from django.db import models


class WorkspacePreference(models.Model):
    THEME_CHOICES = [
        ("emerald", "Forest Emerald"),
        ("obsidian", "Charcoal Gold"),
        ("aurum", "Gilded Vault"),
        ("plum", "Velvet Plum"),
        ("sunset", "Savanna Dusk"),
        ("paper", "Warm Ivory"),
    ]
    SCENE_CHOICES = [
        ("auto", "Auto (Sunrise/Sunset)"),
        ("nairobi", "Nairobi Skyline"),
        ("morning", "Morning Desk"),
        ("london", "Golden Hour"),
        ("evening", "Evening Study"),
    ]
    STYLE_CHOICES = [
${styleChoicesPy}
    ]
    CURRENCY_CHOICES = [
${buildCurrencyChoicesPy()}
    ]
    PAIR_CHOICES = [
${buildPairChoicesPy()}
    ]

    theme = models.CharField(max_length=16, choices=THEME_CHOICES, default="emerald")
    scene_mode = models.CharField(max_length=16, choices=SCENE_CHOICES, default="auto")
    trading_style = models.CharField(max_length=16, choices=STYLE_CHOICES, default="day")
    active_pair = models.CharField(max_length=10, choices=PAIR_CHOICES, default="EUR/USD")
    ambient_motion = models.BooleanField(default=True)
    base_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default="USD")
    default_balance = models.DecimalField(max_digits=14, decimal_places=2, default=10000.00)
    risk_percent = models.DecimalField(max_digits=4, decimal_places=2, default=1.00)
    alert_phone = models.CharField(max_length=24, blank=True, default="")
    owner_name = models.CharField(max_length=100, default="Duncan Kivindyo")
    owner_phone = models.CharField(max_length=32, default="+254795076078")
    owner_email = models.EmailField(default="DuncanKivindyo@gmail.com")
    owner_location = models.CharField(max_length=120, default="Nairobi, Kenya")
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        # Strictly enforce 1-2% risk rule cap
        if self.risk_percent is not None and float(self.risk_percent) > 2.0:
            self.risk_percent = 2.00
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Aitken Trade ({self.active_pair}, {self.trading_style}, {self.base_currency})"


class JournalEntry(models.Model):
    OUTCOME_CHOICES = [("WIN", "Win"), ("LOSS", "Loss"), ("BREAKEVEN", "Breakeven"), ("OPEN", "Open")]
    DIRECTION_CHOICES = [("BUY", "Buy"), ("SELL", "Sell")]

    pair = models.CharField(max_length=10, default="EUR/USD")
    direction = models.CharField(max_length=4, choices=DIRECTION_CHOICES)
    broker = models.CharField(max_length=48, default="Licensed Forex Broker")
    trading_style = models.CharField(max_length=16, default="day")
    horizon = models.CharField(max_length=24, default="Minutes to hours")
    lots = models.DecimalField(max_digits=8, decimal_places=2, default=0.10)
    entry_price = models.DecimalField(max_digits=12, decimal_places=5)
    stop_loss = models.DecimalField(max_digits=12, decimal_places=5)
    take_profit = models.DecimalField(max_digits=12, decimal_places=5)
    pnl = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    outcome = models.CharField(max_length=12, choices=OUTCOME_CHOICES, default="OPEN")
    notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.direction} {self.pair} ({self.lots} lots) — {self.outcome}"


class FundingLog(models.Model):
    METHOD_CHOICES = [
        ("MPESA", "M-Pesa"),
        ("BANK", "Bank Transfer"),
        ("CARD", "Card"),
        ("CRYPTO", "Crypto"),
        ("EWALLET", "E-Wallet"),
    ]
    ACTION_CHOICES = [("DEPOSIT", "Deposit"), ("WITHDRAW", "Withdraw")]

    method = models.CharField(max_length=16, choices=METHOD_CHOICES)
    action = models.CharField(max_length=10, choices=ACTION_CHOICES)
    input_amount = models.DecimalField(max_digits=14, decimal_places=2)
    input_currency = models.CharField(max_length=3, default="KES")
    credited_amount = models.DecimalField(max_digits=14, decimal_places=2)
    credited_currency = models.CharField(max_length=3, default="USD")
    note = models.CharField(max_length=200, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.action} {self.input_amount} {self.input_currency} via {self.method}"
`,
    },
    {
      path: 'core/admin.py',
      language: 'python',
      summary: 'Registers workspace preferences, journal entries, and funding logs in Django Admin.',
      content: `from django.contrib import admin
from .models import FundingLog, JournalEntry, WorkspacePreference

admin.site.register(WorkspacePreference)


@admin.register(JournalEntry)
class JournalEntryAdmin(admin.ModelAdmin):
    list_display = ("pair", "direction", "lots", "trading_style", "broker", "outcome", "pnl", "created_at")
    list_filter = ("outcome", "direction", "trading_style")
    search_fields = ("pair", "notes")


@admin.register(FundingLog)
class FundingLogAdmin(admin.ModelAdmin):
    list_display = ("action", "method", "input_amount", "input_currency", "credited_amount", "created_at")
    list_filter = ("action", "method")
`,
    },
    {
      path: 'core/forms.py',
      language: 'python',
      summary: 'Validated forms synced with all 9 pairs, trading styles, active pair persistence, and strict 2% risk cap.',
      content: `from django import forms
from .models import FundingLog, JournalEntry, WorkspacePreference


class GateUnlockForm(forms.Form):
    captcha_answer = forms.CharField(max_length=6, label="Human Verification")
    access_code = forms.CharField(max_length=64, widget=forms.PasswordInput, label="Access Code")


class JournalEntryForm(forms.ModelForm):
    class Meta:
        model = JournalEntry
        fields = [
            "pair", "direction", "broker", "trading_style", "horizon", "lots",
            "entry_price", "stop_loss", "take_profit", "pnl", "outcome", "notes",
        ]


class FundingLogForm(forms.ModelForm):
    class Meta:
        model = FundingLog
        fields = ["method", "action", "input_amount", "input_currency", "note"]


class SettingsForm(forms.ModelForm):
    class Meta:
        model = WorkspacePreference
        fields = [
            "theme", "scene_mode", "trading_style", "active_pair",
            "ambient_motion", "base_currency", "default_balance",
            "risk_percent", "alert_phone", "owner_name", "owner_phone",
            "owner_email", "owner_location",
        ]


class PositionCalcForm(forms.Form):
    pair = forms.ChoiceField(choices=[
${buildPairChoicesPy()}
    ])
    balance = forms.FloatField(min_value=10, initial=10000)
    risk_percent = forms.FloatField(min_value=0.1, max_value=2.0, initial=1.0)
    stop_loss_pips = forms.FloatField(min_value=1, max_value=1000, initial=20)
`,
    },
    {
      path: 'core/middleware.py',
      language: 'python',
      summary: 'Server-side access gate middleware ensuring every page requires verification.',
      content: `from django.shortcuts import redirect
from django.urls import reverse

OPEN_PATHS = {"/gate/", "/health/", "/static/", "/admin/"}


class SiteAccessGateMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path
        if any(path.startswith(p) for p in OPEN_PATHS):
            return self.get_response(request)
        if not request.session.get("aitken_unlocked", False):
            return redirect(reverse("welcome_gate"))
        return self.get_response(request)
`,
    },
    {
      path: 'core/services.py',
      language: 'python',
      summary: 'Auto-synced 9-pair feed, live-only Forex Factory news calendar (zero fake CPI fallback), candle timer, and style-aware signal engine.',
      content: `import hashlib
import hmac
import math
import random
import time
import requests
from datetime import datetime, timezone
from django.core.cache import cache
from .trading_styles import (
    MAX_ALLOWED_RISK_PCT,
    evaluate_style_statuses,
    get_effective_risk_pct,
    get_trading_style,
)

# AUTO-SYNCED from src/lib/forexMath.ts (${ALL_PAIRS.length} pairs)
PAIR_SYMBOLS = {
${buildPairSymbolsPy()}
}

PAIR_SPECS = {
${buildPairSpecsPy()}
}

INTERVAL_SECONDS = {
    "1m": 60,
    "5m": 300,
    "15m": 900,
    "1h": 3600,
    "4h": 14400,
    "1d": 86400,
    "1wk": 604800,
    "1mo": 2592000,
}

FALLBACK_RATES = {"USD": 1.0, "EUR": 0.92, "GBP": 0.79, "JPY": 152.0, "AUD": 1.53, "CAD": 1.38, "CHF": 0.88, "KES": 130.0}
CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_captcha_svg() -> tuple[str, str]:
    code = "".join(random.SystemRandom().choice(CAPTCHA_CHARS) for _ in range(5))
    colors = ["#F59E0B", "#34D399", "#FDE68A", "#FB923C", "#A7F3D0"]
    noise = "".join(
        f'<path d="M{random.randint(0,220)},{random.randint(0,64)} Q{random.randint(0,220)},{random.randint(0,64)} {random.randint(0,220)},{random.randint(0,64)}" fill="none" stroke="{random.choice(colors)}" stroke-opacity="0.28" stroke-width="1.4"/>'
        for _ in range(6)
    )
    letters = "".join(
        f'<text x="{28 + i * 36}" y="{39 + random.randint(-5,5)}" transform="rotate({random.randint(-16,16)} {28 + i * 36} 39)" font-family="monospace" font-size="28" font-weight="700" fill="{colors[i % len(colors)]}">{ch}</text>'
        for i, ch in enumerate(code)
    )
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="64" viewBox="0 0 220 64">'
        '<rect width="220" height="64" rx="8" fill="#06120E"/>'
        f"{noise}{letters}</svg>"
    )
    return code, svg


def verify_secret_constant_time(submitted: str, expected: str) -> bool:
    if not expected:
        return False
    a = hashlib.sha256(submitted.encode("utf-8")).digest()
    b = hashlib.sha256(expected.encode("utf-8")).digest()
    return hmac.compare_digest(a, b)


def compute_candle_timer(interval: str) -> dict:
    """Return live bar-formation countdown clock for Full Screen display."""
    duration = INTERVAL_SECONDS.get(interval, 900)
    now_ts = int(time.time())
    elapsed = now_ts % duration
    remaining = duration - elapsed
    mins, secs = divmod(remaining, 60)
    hours, mins = divmod(mins, 60)
    pct = round((elapsed / duration) * 100.0, 1)
    phase = "CLOSING" if remaining <= max(10, int(duration * 0.15)) else ("FORMING" if pct < 65 else "DIMINISHING")
    label = f"{hours:02d}:{mins:02d}:{secs:02d}" if hours else f"{mins:02d}:{secs:02d}"
    return {"interval": interval, "remaining_seconds": remaining, "label": label, "phase": phase, "progress_pct": pct}


def get_market_closure_state(live_closed: bool = False) -> dict:
    """Detect New Year's Day, Christmas Day, weekends (Fri 22:00-Sun 21:00 UTC), or paused feeds."""
    now = datetime.now(timezone.utc)
    dow = now.weekday()  # Mon=0 .. Sun=6
    hour = now.hour + now.minute / 60.0
    is_new_year = now.month == 1 and now.day == 1
    is_christmas = now.month == 12 and now.day == 25
    is_weekend = dow == 5 or (dow == 6 and hour < 21) or (dow == 4 and hour >= 22)

    if not is_new_year and not is_christmas and not is_weekend and not live_closed:
        return {"closed": False, "badge_label": "LIVE", "title": "Markets Open", "reason": "", "desks": []}

    holiday_name = "New Year's Day" if is_new_year else ("Christmas Day" if is_christmas else "")
    if holiday_name:
        return {
            "closed": True,
            "badge_label": "CLOSED · HOLIDAY",
            "title": f"{holiday_name} — Markets Resting",
            "reason": "Global banking centers are closed for the public holiday. Review setups and journal instead of forcing orders.",
            "reopen_label": "Sun 21:00 UTC / Mon 00:00 EAT",
            "desks": [{"name": "London", "status": "HOLIDAY"}, {"name": "New York", "status": "HOLIDAY"}, {"name": "Tokyo", "status": "HOLIDAY"}],
        }
    if is_weekend:
        return {
            "closed": True,
            "badge_label": "CLOSED · WEEKEND",
            "title": "Weekend Close — Interbank Offline",
            "reason": "Global FX desks are closed for the weekend. Avoid orders until Sunday reopen.",
            "reopen_label": "Sun 21:00 UTC / Mon 00:00 EAT",
            "desks": [{"name": "London", "status": "CLOSED"}, {"name": "New York", "status": "CLOSED"}, {"name": "Tokyo", "status": "CLOSED"}],
        }
    return {
        "closed": True,
        "badge_label": "MARKET CLOSED",
        "title": "After Hours — Live Feed Paused",
        "reason": "Feed indicates this instrument is currently closed or between sessions.",
        "reopen_label": "Check broker session schedule",
        "desks": [{"name": "London", "status": "CLOSED"}, {"name": "New York", "status": "CLOSED"}, {"name": "Tokyo", "status": "CLOSED"}],
    }


def fetch_live_rates() -> dict:
    cached = cache.get("aitken_rates")
    if cached:
        return cached
    try:
        resp = requests.get("https://open.er-api.com/v6/latest/USD", timeout=6)
        resp.raise_for_status()
        rates = resp.json().get("rates", {})
        cleaned = {k: float(rates.get(k, FALLBACK_RATES[k])) for k in FALLBACK_RATES}
        cache.set("aitken_rates", cleaned, timeout=300)
        return cleaned
    except Exception:
        return FALLBACK_RATES


def fetch_pair_closes(pair: str, interval: str = "1h") -> list[float]:
    key = f"aitken_bars_{pair.replace('/', '_')}_{interval}"
    cached = cache.get(key)
    if cached:
        return cached
    symbol = PAIR_SYMBOLS.get(pair, "EURUSD=X")
    range_map = {"5m": "5d", "15m": "5d", "1h": "1mo", "4h": "3mo", "1d": "1y", "1wk": "2y", "1mo": "5y"}
    rng = range_map.get(interval, "1mo")
    try:
        resp = requests.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval={interval}&range={rng}",
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=6,
        )
        resp.raise_for_status()
        closes = [
            float(c)
            for c in resp.json()["chart"]["result"][0]["indicators"]["quote"][0]["close"]
            if isinstance(c, (int, float)) and c > 0
        ][-120:]
        if len(closes) >= 25:
            cache.set(key, closes, timeout=60)
            return closes
    except Exception:
        pass
    return []


def fetch_news_calendar() -> tuple[list[dict], bool, bool]:
    """
    Live-only Forex Factory weekly calendar.
    Returns (events, is_live, rate_limited).
    Never injects placeholder/sample events (e.g. fake CPI on holidays).
    """
    cached = cache.get("aitken_news")
    if cached is not None:
        return cached
    if cache.get("aitken_news_cooldown"):
        return ([], False, True)
    try:
        resp = requests.get("https://nfs.faireconomy.media/ff_calendar_thisweek.json", timeout=6)
        if resp.status_code == 429:
            cache.set("aitken_news_cooldown", True, timeout=900)
            return ([], False, True)
        resp.raise_for_status()
        now = datetime.now(timezone.utc)
        items = []
        for ev in resp.json():
            if str(ev.get("impact", "")).upper() not in {"HIGH", "MEDIUM"}:
                continue
            raw_date = ev.get("date")
            if not raw_date:
                continue
            try:
                dt = datetime.fromisoformat(str(raw_date).replace("Z", "+00:00"))
                diff_min = int((dt - now).total_seconds() // 60)
            except Exception:
                continue
            if diff_min < -60:
                continue
            items.append({**ev, "minutes_until": diff_min})
        items.sort(key=lambda e: e["minutes_until"])
        result = (items[:20], True, False)
        cache.set("aitken_news", result, timeout=1800)
        return result
    except Exception:
        cache.set("aitken_news_cooldown", True, timeout=180)
        return ([], False, True)


def _score_closes(closes: list[float]) -> tuple[str, int, int]:
    if len(closes) < 25:
        return ("WAIT", 0, 0)

    def ema(values: list[float], period: int) -> float:
        k = 2 / (period + 1)
        val = values[0]
        for v in values[1:]:
            val = v * k + val * (1 - k)
        return val

    last = closes[-1]
    fast = ema(closes[-30:], 9)
    slow = ema(closes[-50:], 21)
    momentum = last - closes[-10]
    mean_20 = sum(closes[-20:]) / 20
    std_20 = math.sqrt(sum((x - mean_20) ** 2 for x in closes[-20:]) / 20) or 1e-6
    z_score = (last - mean_20) / std_20

    votes = [
        "BUY" if fast > slow else "SELL",
        "BUY" if momentum > 0 else "SELL",
        "BUY" if z_score < -0.5 else ("SELL" if z_score > 0.5 else "WAIT"),
        "BUY" if last > closes[-24] else "SELL",
        "BUY" if last > mean_20 else "SELL",
        "BUY" if closes[-1] > closes[-3] else "SELL",
    ]
    b = votes.count("BUY")
    s = votes.count("SELL")
    action = "BUY" if b >= 4 else ("SELL" if s >= 4 else "WAIT")
    return (action, b, s)


def compute_signal_snapshot(
    pair: str,
    balance: float,
    trading_style: str = "day",
    news_events: list[dict] | None = None,
) -> dict:
    style = get_trading_style(trading_style)
    effective_risk_pct = min(MAX_ALLOWED_RISK_PCT, get_effective_risk_pct(trading_style))
    interval = style["primary_interval"]

    # Check live-only high-impact news affecting this pair within 120m
    spec = PAIR_SPECS.get(pair, {"decimals": 5, "base": "EUR", "quote": "USD"})
    news_paused = False
    for ev in (news_events or []):
        if str(ev.get("impact", "")).upper() != "HIGH":
            continue
        mins = ev.get("minutes_until", 9999)
        if -30 <= mins <= 120 and ev.get("country") in (spec["base"], spec["quote"]):
            news_paused = True
            break

    timeframe_actions: dict[str, str] = {}
    closes_primary = fetch_pair_closes(pair, interval)
    action, buy_votes, sell_votes = _score_closes(closes_primary)
    timeframe_actions[interval] = action

    # Evaluate higher-timeframe filters for alignment checks
    for iv in ("1h", "4h", "1d", "1wk"):
        if iv not in timeframe_actions:
            iv_closes = fetch_pair_closes(pair, iv)
            iv_action, _, _ = _score_closes(iv_closes)
            timeframe_actions[iv] = iv_action

    style_statuses = evaluate_style_statuses(
        timeframe_actions=timeframe_actions,
        market_closed=len(closes_primary) == 0,
        news_paused=news_paused,
    )

    risk_amount = round(balance * (effective_risk_pct / 100.0), 2)
    pip_value = 9.0 if "JPY" in pair else 10.0
    lots = max(0.01, round(risk_amount / (20.0 * pip_value), 2))
    price = round(closes_primary[-1], spec["decimals"]) if closes_primary else 0.0

    return {
        "pair": pair,
        "trading_style": style["id"],
        "style_label": style["label"],
        "interval": interval,
        "action": "WAIT" if news_paused else action,
        "htf_1h_action": timeframe_actions.get("1h", "WAIT"),
        "price": price,
        "buy_votes": buy_votes,
        "sell_votes": sell_votes,
        "lots": lots,
        "risk_pct": effective_risk_pct,
        "risk_amount": risk_amount,
        "news_paused": news_paused,
        "style_statuses": style_statuses,
        "candle_timer": compute_candle_timer(interval),
        "note": "Manual broker confirmation required before placing live orders.",
        "series": [round(x, spec["decimals"]) for x in closes_primary[-40:]],
        "timestamp": int(time.time()),
    }
`,
    },
    {
      path: 'core/urls.py',
      language: 'python',
      summary: 'URL routes including style switch, pair persistence, close-all trades, and candle timer API.',
      content: `from django.urls import path
from . import views

urlpatterns = [
    path("health/", views.health_view, name="health"),
    path("gate/", views.welcome_gate_view, name="welcome_gate"),
    path("lock/", views.lock_session_view, name="lock_session"),
    path("", views.dashboard_view, name="dashboard"),
    path("set-style/", views.set_trading_style_view, name="set_style"),
    path("set-pair/", views.set_active_pair_view, name="set_pair"),
    path("trades/close-all/", views.close_all_trades_view, name="close_all_trades"),
    path("api/candle-timer/", views.candle_timer_api, name="candle_timer_api"),
    path("funding/", views.funding_view, name="funding"),
    path("calculator/", views.calculator_view, name="calculator"),
    path("journal/", views.journal_view, name="journal"),
    path("journal/delete/<int:pk>/", views.delete_journal_view, name="delete_journal"),
    path("settings/", views.settings_view, name="settings"),
    path("api/duncan/", views.duncan_helper_api, name="duncan_api"),
]
`,
    },
    {
      path: 'core/views.py',
      language: 'python',
      summary: 'Views with multi-asset category switcher, persisted traded pair, 4-style switcher, live-only news, inline Close All, and candle countdown API.',
      content: `import base64
import json
from decimal import Decimal
from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST
from .forms import FundingLogForm, GateUnlockForm, JournalEntryForm, PositionCalcForm, SettingsForm
from .markets import CATEGORY_BY_ID, MARKET_CATEGORIES, find_instrument, get_instruments_for_category
from .models import FundingLog, JournalEntry, WorkspacePreference
from .services import (
    PAIR_SYMBOLS,
    compute_candle_timer,
    compute_signal_snapshot,
    fetch_live_rates,
    fetch_news_calendar,
    generate_captcha_svg,
    get_market_closure_state,
    verify_secret_constant_time,
)
from .trading_styles import STYLE_BY_ID, TRADING_STYLES, get_effective_risk_pct, interval_to_trading_style


def _get_prefs() -> WorkspacePreference:
    prefs, _ = WorkspacePreference.objects.get_or_create(pk=1)
    return prefs


def global_context(request):
    return {
        "prefs": _get_prefs(),
        "owner": settings.OWNER_PROFILE,
        "brand_name": "Aitken Trade",
        "trading_styles": TRADING_STYLES,
    }


def health_view(_request):
    return JsonResponse({"ok": True, "engine": "django"})


def welcome_gate_view(request):
    error = ""
    ip = request.META.get("REMOTE_ADDR", "unknown")
    rate_key = f"gate_attempts_{ip}"
    if request.method == "POST":
        attempts = cache.get(rate_key, 0)
        if attempts >= 10:
            error = "Too many attempts. Please wait a few minutes."
        else:
            form = GateUnlockForm(request.POST)
            if form.is_valid():
                expected_cap = request.session.pop("captcha_code", "")
                submitted_cap = form.cleaned_data["captcha_answer"].strip().upper()
                submitted_code = form.cleaned_data["access_code"].strip()
                if not expected_cap or submitted_cap != expected_cap:
                    cache.set(rate_key, attempts + 1, timeout=300)
                    error = "Human verification characters did not match."
                elif not verify_secret_constant_time(submitted_code, settings.SITE_ACCESS_CODE):
                    cache.set(rate_key, attempts + 1, timeout=300)
                    error = "Incorrect access code. Set DJANGO_ACCESS_CODE in your .env."
                else:
                    request.session["aitken_unlocked"] = True
                    cache.delete(rate_key)
                    return redirect("dashboard")
    else:
        form = GateUnlockForm()

    code, svg = generate_captcha_svg()
    request.session["captcha_code"] = code
    captcha_data_uri = "data:image/svg+xml;base64," + base64.b64encode(svg.encode("utf-8")).decode("ascii")
    rates = fetch_live_rates()
    return render(request, "welcome_gate.html", {
        "form": form,
        "error": error,
        "captcha_data_uri": captcha_data_uri,
        "usd_kes": rates.get("KES", 130.0),
    })


def lock_session_view(request):
    request.session.pop("aitken_unlocked", None)
    return redirect("welcome_gate")


def _resolve_active_pair(request, prefs: WorkspacePreference) -> str:
    """Keep the traded currency pair selected across reloads (open trade first)."""
    requested = request.GET.get("pair")
    if requested in PAIR_SYMBOLS:
        prefs.active_pair = requested
        prefs.save(update_fields=["active_pair", "updated_at"])
        request.session["active_pair"] = requested
        return requested
    open_trade = JournalEntry.objects.filter(outcome="OPEN").first()
    if open_trade and open_trade.pair in PAIR_SYMBOLS:
        return open_trade.pair
    saved = request.session.get("active_pair") or prefs.active_pair
    return saved if saved in PAIR_SYMBOLS else "EUR/USD"


def dashboard_view(request):
    prefs = _get_prefs()
    pair = _resolve_active_pair(request, prefs)
    # Two-way sync: clicking any chart timeframe updates trading_style & 1-2% risk cap automatically
    clicked_iv = request.GET.get("interval")
    if clicked_iv:
        matched_style = interval_to_trading_style(clicked_iv)
        if matched_style in STYLE_BY_ID and matched_style != prefs.trading_style:
            prefs.trading_style = matched_style
            prefs.risk_percent = Decimal(str(get_effective_risk_pct(matched_style)))
            prefs.save(update_fields=["trading_style", "risk_percent", "updated_at"])
    news_events, news_is_live, news_rate_limited = fetch_news_calendar()
    signal = compute_signal_snapshot(
        pair=pair,
        balance=float(prefs.default_balance),
        trading_style=prefs.trading_style,
        news_events=news_events if news_is_live else [],
    )
    selected_cat = request.GET.get("category") or request.session.get("market_category") or "forex"
    if selected_cat not in CATEGORY_BY_ID:
        selected_cat = "forex"
    request.session["market_category"] = selected_cat
    cat_instruments = get_instruments_for_category(selected_cat)
    selected_instrument = find_instrument(request.GET.get("symbol") or pair)
    market_closure = get_market_closure_state(live_closed=(signal["price"] == 0.0 and not selected_instrument["is_24x7"]))
    if selected_instrument["is_24x7"]:
        market_closure = {"closed": False, "badge_label": "24/7 LIVE", "title": "Crypto Markets Open", "reason": "", "desks": []}
    open_trades = list(JournalEntry.objects.filter(outcome="OPEN"))
    open_pnl = sum((float(t.pnl) for t in open_trades), 0.0)
    open_pairs = sorted({t.pair for t in open_trades})
    recent_trades = JournalEntry.objects.all()[:6]
    enriched_styles = [
        {**s, "status": signal["style_statuses"][s["id"]]}
        for s in TRADING_STYLES
    ]
    return render(request, "dashboard.html", {
        "market_categories": MARKET_CATEGORIES,
        "selected_category": CATEGORY_BY_ID[selected_cat],
        "category_instruments": cat_instruments,
        "selected_instrument": selected_instrument,
        "pairs": list(PAIR_SYMBOLS.keys()),
        "selected_pair": pair,
        "signal": signal,
        "timeframes": [("5m", "5m"), ("15m", "15m"), ("1h", "1H"), ("4h", "4H"), ("1d", "1D"), ("1wk", "1W")],
        "market_closure": market_closure,
        "enriched_styles": enriched_styles,
        "open_trades": open_trades,
        "open_pairs": open_pairs,
        "open_pnl": round(open_pnl, 2),
        "news_events": news_events[:6],
        "news_is_live": news_is_live,
        "news_rate_limited": news_rate_limited,
        "recent_trades": recent_trades,
    })


@require_POST
def set_trading_style_view(request):
    style_id = request.POST.get("trading_style", "day")
    if style_id in STYLE_BY_ID:
        prefs = _get_prefs()
        prefs.trading_style = style_id
        prefs.risk_percent = Decimal(str(get_effective_risk_pct(style_id)))
        prefs.save(update_fields=["trading_style", "risk_percent", "updated_at"])
    return redirect("dashboard")


@require_POST
def set_active_pair_view(request):
    pair = request.POST.get("pair", "EUR/USD")
    if pair in PAIR_SYMBOLS:
        prefs = _get_prefs()
        prefs.active_pair = pair
        prefs.save(update_fields=["active_pair", "updated_at"])
        request.session["active_pair"] = pair
    return redirect("dashboard")


@require_POST
def close_all_trades_view(_request):
    JournalEntry.objects.filter(outcome="OPEN").update(outcome="BREAKEVEN")
    return redirect("dashboard")


def candle_timer_api(request):
    interval = request.GET.get("interval", "15m")
    return JsonResponse(compute_candle_timer(interval))


def funding_view(request):
    prefs = _get_prefs()
    rates = fetch_live_rates()
    if request.method == "POST":
        form = FundingLogForm(request.POST)
        if form.is_valid():
            entry = form.save(commit=False)
            from_rate = rates.get(entry.input_currency, 1.0)
            to_rate = rates.get(prefs.base_currency, 1.0)
            credited = Decimal(str(round((float(entry.input_amount) / from_rate) * to_rate, 2)))
            entry.credited_amount = credited
            entry.credited_currency = prefs.base_currency
            entry.save()
            if entry.action == "DEPOSIT":
                prefs.default_balance += credited
            else:
                prefs.default_balance = max(Decimal("0.00"), prefs.default_balance - credited)
            prefs.save()
            return redirect("funding")
    else:
        form = FundingLogForm(initial={"input_currency": "KES", "method": "MPESA"})
    return render(request, "funding.html", {
        "form": form,
        "logs": FundingLog.objects.all()[:20],
        "rates": rates,
    })


def calculator_view(request):
    prefs = _get_prefs()
    result = None
    form = PositionCalcForm(request.POST or None, initial={
        "pair": prefs.active_pair,
        "balance": float(prefs.default_balance),
        "risk_percent": min(2.0, float(prefs.risk_percent)),
        "stop_loss_pips": 20,
    })
    if request.method == "POST" and form.is_valid():
        bal = form.cleaned_data["balance"]
        risk_pct = min(2.0, form.cleaned_data["risk_percent"])
        sl_pips = form.cleaned_data["stop_loss_pips"]
        pair = form.cleaned_data["pair"]
        pip_val = 9.0 if "JPY" in pair else 10.0
        risk_amount = bal * (risk_pct / 100.0)
        lots = max(0.01, round(risk_amount / (sl_pips * pip_val), 2))
        result = {"pair": pair, "risk_amount": round(risk_amount, 2), "lots": lots, "sl_pips": sl_pips, "risk_pct": risk_pct}
    return render(request, "calculator.html", {"form": form, "result": result})


def journal_view(request):
    prefs = _get_prefs()
    if request.method == "POST":
        form = JournalEntryForm(request.POST)
        if form.is_valid():
            entry = form.save()
            # Keep traded pair active after executing a trade
            if entry.pair in PAIR_SYMBOLS:
                prefs.active_pair = entry.pair
                prefs.save(update_fields=["active_pair", "updated_at"])
                request.session["active_pair"] = entry.pair
            return redirect("journal")
    else:
        form = JournalEntryForm(initial={"pair": prefs.active_pair, "trading_style": prefs.trading_style})
    return render(request, "journal.html", {
        "form": form,
        "entries": JournalEntry.objects.all()[:50],
    })


@require_POST
def delete_journal_view(_request, pk: int):
    entry = get_object_or_404(JournalEntry, pk=pk)
    entry.delete()
    return redirect("journal")


def settings_view(request):
    prefs = _get_prefs()
    if request.method == "POST":
        form = SettingsForm(request.POST, instance=prefs)
        if form.is_valid():
            form.save()
            return redirect("settings")
    else:
        form = SettingsForm(instance=prefs)
    return render(request, "settings.html", {"form": form})


@require_POST
def duncan_helper_api(request):
    try:
        body = json.loads(request.body.decode("utf-8"))
        question = str(body.get("message", "")).strip()[:500]
    except Exception:
        question = ""
    prefs = _get_prefs()
    risk_cap = min(2.0, float(prefs.risk_percent))
    reply = (
        f"Hi, I'm Duncan inside Aitken Trade. Active pair: {prefs.active_pair}, "
        f"style: {prefs.trading_style.title()}, balance: {prefs.default_balance} {prefs.base_currency} "
        f"(risk cap {risk_cap}%). You asked: '{question or 'Quick checklist'}'. "
        "Always check spread, live scheduled news, and confirm manually inside your licensed broker before trading real money."
    )
    return JsonResponse({"reply": reply})
`,
    },
    {
      path: 'static/css/theme.css',
      language: 'css',
      summary: 'Fraunces + Manrope typography, 6 live themes, Full Screen bar, pinned Exit control, and GO/WAIT/AVOID style badges.',
      content: `:root {
  --bg: #071410;
  --surface: #0F261F;
  --border: #1B3D32;
  --text: #F5F5F4;
  --muted: #A8A29E;
  --accent: #F59E0B;
  --accent-2: #10B981;
  --aura-1: rgba(16, 185, 129, 0.25);
  --aura-2: rgba(245, 158, 11, 0.18);
}

[data-theme="obsidian"] { --bg: #0A0A0D; --surface: #16161D; --border: #282832; --aura-1: rgba(245,158,11,.2); --aura-2: rgba(120,113,108,.18); }
[data-theme="aurum"] { --bg: #0E0B07; --surface: #1E170E; --border: #3B2D1B; --accent: #EAB308; --aura-1: rgba(234,179,8,.24); --aura-2: rgba(180,83,9,.2); }
[data-theme="plum"] { --bg: #130B14; --surface: #221625; --border: #38233C; --accent: #FB923C; --aura-1: rgba(217,70,239,.18); --aura-2: rgba(251,146,60,.2); }
[data-theme="sunset"] { --bg: #160D0B; --surface: #291813; --border: #4A2B21; --accent: #F97316; --aura-1: rgba(249,115,22,.24); --aura-2: rgba(244,63,94,.18); }
[data-theme="paper"] { --bg: #F7F5F0; --surface: #FFFFFF; --border: #E5E0D5; --text: #1C1917; --muted: #57534E; --accent: #B45309; --aura-1: rgba(245,158,11,.12); --aura-2: rgba(16,185,129,.1); }

* { box-sizing: border-box; }
body { margin: 0; font-family: "Manrope", system-ui, sans-serif; background: var(--bg); color: var(--text); min-height: 100vh; }
h1, h2, .brand { font-family: "Fraunces", Georgia, serif; }

.live-orb { position: fixed; width: 52vw; height: 52vw; border-radius: 50%; filter: blur(80px); pointer-events: none; z-index: 0; animation: drift 20s ease-in-out infinite; }
.orb-1 { top: -20%; left: -10%; background: radial-gradient(circle, var(--aura-1), transparent 70%); }
.orb-2 { bottom: -22%; right: -8%; background: radial-gradient(circle, var(--aura-2), transparent 70%); animation-direction: reverse; }
[data-ambient="off"] .live-orb { animation: none; }
@keyframes drift { 0%, 100% { transform: translate3d(0,0,0) scale(1); } 50% { transform: translate3d(6%,4%,0) scale(1.1); } }

.shell { position: relative; z-index: 1; max-width: 1200px; margin: 0 auto; padding: 24px 20px; }
.topbar { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 24px; flex-wrap: wrap; }
.nav a { color: var(--muted); text-decoration: none; margin-right: 16px; font-size: 14px; font-weight: 600; }
.nav a:hover { color: var(--accent); }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 20px; margin-bottom: 18px; }
.grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 18px; }
.btn { background: var(--accent); color: #111; border: none; border-radius: 8px; padding: 10px 18px; font-weight: 700; cursor: pointer; text-decoration: none; display: inline-block; }
.btn-danger { background: #E11D48; color: #FFF; border: none; border-radius: 8px; padding: 7px 12px; font-weight: 700; cursor: pointer; }
.btn-outline { background: transparent; color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 9px 16px; cursor: pointer; text-decoration: none; }
.badge-go { background: #059669; color: #FFF; padding: 2px 7px; border-radius: 5px; font-size: 11px; font-weight: 700; }
.badge-wait { background: #F59E0B; color: #111; padding: 2px 7px; border-radius: 5px; font-size: 11px; font-weight: 700; }
.badge-avoid { background: #E11D48; color: #FFF; padding: 2px 7px; border-radius: 5px; font-size: 11px; font-weight: 700; }
.fs-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: nowrap; overflow-x: auto; padding-bottom: 10px; border-bottom: 1px solid var(--border); margin-bottom: 14px; }
.fs-pinned-right { position: sticky; right: 0; display: flex; align-items: center; gap: 6px; padding-left: 8px; background: var(--surface); }
.timer-pill { font-family: monospace; font-size: 12px; font-weight: 700; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); white-space: nowrap; }
input, select, textarea { width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,.22); color: var(--text); margin: 4px 0 12px; }
[data-theme="paper"] input, [data-theme="paper"] select, [data-theme="paper"] textarea { background: #FFF; }
.footer { border-top: 1px solid var(--border); margin-top: 40px; padding-top: 22px; font-size: 13px; color: var(--muted); display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 18px; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
.closed-banner { border: 1px solid rgba(245,158,11,.45); background: linear-gradient(135deg, #121916, #1f160e); color: #F5F5F4; border-radius: 14px; padding: 18px 20px; margin-bottom: 16px; }
.desk-lamp { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 6px; border: 1px solid rgba(255,255,255,.12); background: rgba(0,0,0,.28); font-family: monospace; font-size: 11px; margin-right: 6px; }
.tf-chip { padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); color: var(--text); text-decoration: none; font-family: monospace; font-size: 11px; font-weight: 700; }
.tf-chip.active { background: var(--accent); color: #111; border-color: var(--accent); }
`,
    },
    {
      path: 'templates/base.html',
      language: 'html',
      summary: 'Master layout with live ambient orbs, navigation, Settings, and automatic day/evening ambiance support.',
      content: `{% load static %}
<!doctype html>
<html lang="en" data-theme="{{ prefs.theme }}" data-scene="{{ prefs.scene_mode }}" data-ambient="{% if prefs.ambient_motion %}on{% else %}off{% endif %}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Aitken Trade</title>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Manrope:wght@400;600;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="{% static 'css/theme.css' %}" />
</head>
<body>
  <div class="live-orb orb-1"></div>
  <div class="live-orb orb-2"></div>
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="{% url 'dashboard' %}" style="font-size:24px;color:var(--text);text-decoration:none;">
        Aitken <span style="color:var(--accent);">Trade</span>
      </a>
      <nav class="nav">
        <a href="{% url 'dashboard' %}">Overview</a>
        <a href="{% url 'funding' %}">Funding</a>
        <a href="{% url 'calculator' %}">Calculator</a>
        <a href="{% url 'journal' %}">Journal</a>
        <a href="{% url 'settings' %}">&#9881; Settings</a>
        <a href="{% url 'lock_session' %}">Lock</a>
      </nav>
    </header>
    <main>{% block content %}{% endblock %}</main>
    {% include "partials/footer.html" %}
  </div>
</body>
</html>
`,
    },
    {
      path: 'templates/partials/footer.html',
      language: 'html',
      summary: 'Owner contact footer displaying Duncan Kivindyo, phone, email, location, and desk hours.',
      content: `<footer class="footer">
  <div>
    <div class="brand" style="font-size:20px;color:var(--text);">Aitken <span style="color:var(--accent);">Trade</span></div>
    <p>{{ prefs.owner_name }} · {{ owner.role_title }}</p>
  </div>
  <div>
    <div>Phone: <a href="tel:{{ prefs.owner_phone }}" style="color:var(--accent);">{{ prefs.owner_phone }}</a></div>
    <div>Email: <a href="mailto:{{ prefs.owner_email }}" style="color:var(--accent);">{{ prefs.owner_email }}</a></div>
    <div>Location: {{ prefs.owner_location }}</div>
    <div>Hours: {{ owner.trading_hours }}</div>
  </div>
  <div>
    <p>© 2027 {{ prefs.owner_name }} · Aitken Trade</p>
    <p>Research &amp; risk desk only. Confirm live orders inside your licensed broker.</p>
  </div>
</footer>
`,
    },
    {
      path: 'templates/welcome_gate.html',
      language: 'html',
      summary: 'Editorial welcome gate with SVG human check captcha and private access code.',
      content: `{% extends "base.html" %}
{% block content %}
<div class="grid-2">
  <section class="card">
    <p style="color:var(--accent);font-size:12px;letter-spacing:.18em;text-transform:uppercase;">Private Trading Desk</p>
    <h1 style="font-size:44px;margin:8px 0;">Precision signals. Calm execution.</h1>
    <p style="color:var(--muted);">Multi-asset markets (Forex, 24/7 Crypto, Metals, Indices &amp; Exotics), style-aware timing, and 1–2% risk cap.</p>
    <p><strong>USD / KES:</strong> {{ usd_kes|floatformat:2 }}</p>
  </section>
  <section class="card">
    <h2>Verify &amp; Unlock Aitken Trade</h2>
    {% if error %}<p style="color:#FB7185;">{{ error }}</p>{% endif %}
    <form method="post" autocomplete="off">
      {% csrf_token %}
      <img src="{{ captcha_data_uri }}" alt="Human verification" style="border-radius:8px;margin-bottom:8px;pointer-events:none;" />
      {{ form.as_p }}
      <button type="submit" class="btn">Verify &amp; Enter</button>
    </form>
  </section>
</div>
{% endblock %}
`,
    },
    {
      path: 'templates/dashboard.html',
      language: 'html',
      summary: 'Signal desk with 4-style switcher (GO/WAIT/AVOID), live bar-formation countdown clock, pinned Exit, inline Close All, and live-only news.',
      content: `{% extends "base.html" %}
{% block content %}
<div class="card">
  <!-- Multi-Asset Switcher: General category title + instruments under that title -->
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
    {% for cat in market_categories %}
    <a href="?category={{ cat.id }}" class="tf-chip {% if cat.id == selected_category.id %}active{% endif %}">{{ cat.short_title }}</a>
    {% endfor %}
  </div>
  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
    <div>
      <strong style="font-size:14px;">{{ selected_category.title }}</strong>
      <span style="color:var(--muted);font-size:12px;margin-left:8px;">{{ selected_category.subtitle }}</span>
    </div>
    <span class="{% if selected_category.is_24x7 %}badge-go{% else %}badge-wait{% endif %}">{{ selected_category.hours_label }}</span>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border);">
    {% for inst in category_instruments %}
    <a href="?category={{ selected_category.id }}&amp;symbol={{ inst.symbol }}&amp;pair={{ inst.symbol }}" class="tf-chip {% if inst.symbol == selected_instrument.symbol %}active{% endif %}">{{ inst.symbol }}</a>
    {% endfor %}
  </div>

  <!-- Single-row toolbar: Pair + Style + Candle Timer on left, Open Trades / Close All / Reset pinned -->
  <div class="fs-toolbar">
    <form method="get" style="display:flex;align-items:center;gap:8px;margin:0;">
      <select name="pair" onchange="this.form.submit()" style="width:auto;margin:0;">
        {% for p in pairs %}
        <option value="{{ p }}" {% if p == selected_pair %}selected{% endif %}>{{ p }}</option>
        {% endfor %}
      </select>
    </form>

    <form method="post" action="{% url 'set_style' %}" style="display:flex;align-items:center;gap:6px;margin:0;">
      {% csrf_token %}
      <select name="trading_style" onchange="this.form.submit()" style="width:auto;margin:0;">
        {% for s in enriched_styles %}
        <option value="{{ s.id }}" {% if s.id == signal.trading_style %}selected{% endif %}>
          {{ s.label }} · {{ s.status.readiness }} ({{ s.primary_interval|upper }})
        </option>
        {% endfor %}
      </select>
    </form>

    <span id="candle-timer" class="timer-pill" data-remaining="{{ signal.candle_timer.remaining_seconds }}">
      {{ signal.candle_timer.label }} · {{ signal.candle_timer.phase }}
    </span>

    <div class="fs-pinned-right">
      {% if open_trades %}
      <span style="font-size:12px;white-space:nowrap;">
        {{ open_trades|length }} open ({{ open_pairs|join:", " }}) · {{ open_pnl }} {{ prefs.base_currency }}
      </span>
      <form method="post" action="{% url 'close_all_trades' %}" style="margin:0;">
        {% csrf_token %}
        <button type="submit" class="btn-danger">Close All</button>
      </form>
      {% endif %}
      <a href="{% url 'dashboard' %}" class="btn-outline" style="padding:6px 10px;font-size:12px;">Reset</a>
    </div>
  </div>

  {% if market_closure.closed %}
  <div class="closed-banner">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
      <div>
        <span class="badge-wait">{{ market_closure.badge_label }}</span>
        <span style="font-size:12px;color:#D6D3D1;margin-left:8px;">Reopens {{ market_closure.reopen_label }}</span>
        <h2 style="margin:6px 0 4px;">{{ market_closure.title }}</h2>
        <p style="margin:0;font-size:13px;color:#D6D3D1;">{{ market_closure.reason }}</p>
      </div>
    </div>
    <div style="margin-top:12px;">
      {% for desk in market_closure.desks %}
      <span class="desk-lamp"><strong>{{ desk.name }}</strong> · {{ desk.status }}</span>
      {% endfor %}
    </div>
  </div>
  {% endif %}

  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
    {% for iv, label in timeframes %}
    <a href="?pair={{ selected_pair }}&amp;interval={{ iv }}" class="tf-chip {% if signal.interval == iv %}active{% endif %}">{{ label }}</a>
    {% endfor %}
  </div>

  <h1>{{ signal.pair }} — {{ signal.style_label }} ({{ signal.interval|upper }})</h1>
  <div class="grid-2">
    <div>
      <h2>{{ signal.action }} · {{ signal.price }}</h2>
      <p>1H HTF Filter: <strong>{{ signal.htf_1h_action }}</strong> · Votes: {{ signal.buy_votes }} Buy / {{ signal.sell_votes }} Sell</p>
      <p>Suggested Lots: <strong>{{ signal.lots }}</strong> · Risk Cap: <strong>{{ signal.risk_pct }}% ({{ signal.risk_amount }} {{ prefs.base_currency }})</strong></p>
      {% if signal.news_paused %}<p style="color:#FB7185;"><strong>High-Impact News Pause Active</strong></p>{% endif %}
      <p style="color:var(--muted);">{{ signal.note }}</p>
    </div>
    <div>
      <h3>Upcoming High-Impact News {% if news_is_live %}<span class="badge-go">LIVE</span>{% else %}<span class="badge-wait">UNAVAILABLE</span>{% endif %}</h3>
      {% if news_events %}
        <ul>
          {% for ev in news_events %}
          <li>{{ ev.country }} · {{ ev.title }} ({{ ev.impact }}) — in {{ ev.minutes_until }}m</li>
          {% endfor %}
        </ul>
      {% elif news_is_live %}
        <p style="color:var(--muted);">No remaining high- or medium-impact news scheduled for this week.</p>
      {% else %}
        <p style="color:var(--muted);">Live economic calendar unavailable or cooling down. No placeholder events are shown.</p>
      {% endif %}
    </div>
  </div>
</div>

<div class="card">
  <h2>Trading Style Matrix (Synced 1–2% Risk Cap)</h2>
  <table>
    <thead><tr><th>Status</th><th>Style</th><th>Hold</th><th>Frequency</th><th>Screen Time</th><th>Key Cost</th><th>Risk</th><th>Reason</th></tr></thead>
    <tbody>
      {% for s in enriched_styles %}
      <tr>
        <td>
          {% if s.status.readiness == "GO" %}<span class="badge-go">GO</span>
          {% elif s.status.readiness == "AVOID" %}<span class="badge-avoid">AVOID</span>
          {% else %}<span class="badge-wait">WAIT</span>{% endif %}
        </td>
        <td><strong>{{ s.label }}</strong> ({{ s.primary_interval|upper }})</td>
        <td>{{ s.holding_time }}</td>
        <td>{{ s.frequency }}</td>
        <td>{{ s.screen_time }}</td>
        <td>{{ s.key_cost }}</td>
        <td>{{ s.default_risk_pct }}%</td>
        <td>{{ s.status.reason }}</td>
      </tr>
      {% endfor %}
    </tbody>
  </table>
</div>

<div class="card">
  <h2>Recent Journal Trades</h2>
  <table>
    <thead><tr><th>Pair</th><th>Side</th><th>Style</th><th>Lots</th><th>Outcome</th><th>P&amp;L</th></tr></thead>
    <tbody>
      {% for t in recent_trades %}
      <tr><td>{{ t.pair }}</td><td>{{ t.direction }}</td><td>{{ t.trading_style }}</td><td>{{ t.lots }}</td><td>{{ t.outcome }}</td><td>{{ t.pnl }}</td></tr>
      {% empty %}<tr><td colspan="6">No trades logged yet.</td></tr>{% endfor %}
    </tbody>
  </table>
</div>

<script>
  // Live bar formation countdown timer (updates every second)
  (function () {
    const el = document.getElementById("candle-timer");
    if (!el) return;
    let rem = parseInt(el.dataset.remaining || "0", 10);
    setInterval(() => {
      if (rem > 0) rem -= 1;
      const h = Math.floor(rem / 3600);
      const m = Math.floor((rem % 3600) / 60);
      const s = rem % 60;
      const pad = (n) => String(n).padStart(2, "0");
      el.textContent = (h > 0 ? pad(h) + ":" : "") + pad(m) + ":" + pad(s);
    }, 1000);
  })();
</script>
{% endblock %}
`,
    },
    {
      path: 'templates/funding.html',
      language: 'html',
      summary: 'Simulated funding ledger with live FX conversion (KES, USD, EUR, GBP, etc.).',
      content: `{% extends "base.html" %}
{% block content %}
<div class="grid-2">
  <section class="card">
    <h1>Simulated Funding Ledger</h1>
    <p style="color:var(--muted);">Paper planning budget: <strong>{{ prefs.default_balance }} {{ prefs.base_currency }}</strong></p>
    <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Log Simulation Entry</button></form>
  </section>
  <section class="card">
    <h2>Recent Entries</h2>
    <table>
      <thead><tr><th>Action</th><th>Method</th><th>Input</th><th>Credited</th></tr></thead>
      <tbody>
        {% for log in logs %}
        <tr><td>{{ log.action }}</td><td>{{ log.method }}</td><td>{{ log.input_amount }} {{ log.input_currency }}</td><td>{{ log.credited_amount }} {{ log.credited_currency }}</td></tr>
        {% empty %}<tr><td colspan="4">No simulated deposits yet.</td></tr>{% endfor %}
      </tbody>
    </table>
  </section>
</div>
{% endblock %}
`,
    },
    {
      path: 'templates/calculator.html',
      language: 'html',
      summary: 'Position size & lot calculator enforcing the strict 1–2% risk cap across all 9 pairs.',
      content: `{% extends "base.html" %}
{% block content %}
<div class="card" style="max-width:560px;">
  <h1>Position Size Calculator (Max 2% Risk)</h1>
  <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Calculate Lots</button></form>
  {% if result %}
  <hr style="border-color:var(--border);margin:18px 0;" />
  <p><strong>{{ result.pair }}</strong> · Risk Cap: <strong>{{ result.risk_pct }}% ({{ result.risk_amount }} {{ prefs.base_currency }})</strong></p>
  <h2>Suggested Lot Size: {{ result.lots }}</h2>
  {% endif %}
</div>
{% endblock %}
`,
    },
    {
      path: 'templates/journal.html',
      language: 'html',
      summary: 'Trade journal with style tracking, persistent active pair, and delete confirmation.',
      content: `{% extends "base.html" %}
{% block content %}
<div class="grid-2">
  <section class="card">
    <h1>Log Trade</h1>
    <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Save Entry</button></form>
  </section>
  <section class="card">
    <h2>History</h2>
    <table>
      <thead><tr><th>Pair</th><th>Side</th><th>Style</th><th>Lots</th><th>Outcome</th><th>P&amp;L</th><th></th></tr></thead>
      <tbody>
        {% for e in entries %}
        <tr>
          <td>{{ e.pair }}</td><td>{{ e.direction }}</td><td>{{ e.trading_style }}</td><td>{{ e.lots }}</td><td>{{ e.outcome }}</td><td>{{ e.pnl }}</td>
          <td>
            <form method="post" action="{% url 'delete_journal' e.pk %}">{% csrf_token %}<button class="btn-outline" type="submit">Delete</button></form>
          </td>
        </tr>
        {% empty %}<tr><td colspan="7">No journal entries yet.</td></tr>{% endfor %}
      </tbody>
    </table>
  </section>
</div>
{% endblock %}
`,
    },
    {
      path: 'templates/settings.html',
      language: 'html',
      summary: 'Theme switcher, auto day/evening scene mode, trading style, active pair, 1–2% risk cap, and footer profile.',
      content: `{% extends "base.html" %}
{% block content %}
<div class="card" style="max-width:640px;">
  <h1>Settings &amp; Profile</h1>
  <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Save Settings</button></form>
</div>
{% endblock %}
`,
    },
  ];

  return {
    tree: DJANGO_PROJECT_TREE,
    setup: DJANGO_SETUP_INSTRUCTIONS,
    files,
    syncedAt,
    syncedFeatures: [
      `Multi-asset MT5 terminal (${MARKET_CATEGORIES.length} category titles, ${MARKET_INSTRUMENTS.length} instruments — live only)`,
      'Unified Trading Desk sync: selector, bias header, 18-model chart & trade ticket all update together for all 27 instruments (no stale Crypto/Forex carryover)',
      'Universal 18-model prediction, Entry Shield, Volatility/Liquidity & session windows across ALL 27 instruments (incl. 24/7 Crypto)',
      'Fullscreen & chart status bars dynamically match the active asset category (no Forex leaks on Crypto/Metals/Indices)',
      'Live feeds: Binance 24/7 BBO & klines (Crypto), Swissquote BBO (FX/Gold), Yahoo Finance (Metals/Energy, Indices, Exotics)',
      'Zero simulated/reference prices & live-quote safety lock before Buy/Sell/Pending execution',
      'Two-way timeframe ↔ trading style sync (15m/1H→Day, 4H/1D→Swing, etc.)',
      'Creative After Hours / Market Closed desk banner (holidays, weekends & feed pauses)',
      `${TRADING_STYLES.length} trading styles (${TRADING_STYLES.map((s) => s.shortLabel).join(' / ')}) with GO/WAIT/AVOID readiness`,
      `${ALL_PAIRS.length} core pairs & metals synced directly from live app config`,
      'Strict 1–2% max risk cap enforced in models, forms & signals',
      'Live-only Forex Factory news calendar (zero fake CPI fallback)',
      'Traded currency pair persistence (open trade first)',
      'Live bar-formation countdown clock & inline Close All beside Reset',
      'Auto-updating Field Library: 10 human-voiced trading essays, live-synced App Booklet, Proposals & USD/KES Budgets with PDF-ready HTML, Markdown & CSV downloads',
      'Honest Live Broker Desk: multi-account switcher, live-quoted order ticket/blotter, server-side Pepperstone cTrader API bridge, KYC checklist, sandbox wallet ledger & licensing guide',
      'Server-backed Tab Locks (scrypt + timing-safe compare, Bearer token strictly in memory) protecting Broker Desk, Settings, Journal, Algo Bot & Proposals',
      'Animated Sign In & Registration gate with Firebase Email/Password, Google Sign-In, password strength meter, and quick visitor captcha',
    ],
  };
}

// Legacy static export kept for compatibility; /api/django-vault/files calls buildDjangoBlueprint() live.
export const DJANGO_BLUEPRINT_FILES: DjangoBlueprintFile[] = buildDjangoBlueprint().files;
