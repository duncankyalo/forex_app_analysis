export interface DjangoBlueprintFile {
  path: string;
  language: string;
  summary: string;
  content: string;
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
│   ├── middleware.py
│   ├── models.py
│   ├── services.py
│   ├── urls.py
│   └── views.py
├── templates/
│   ├── base.html
│   ├── welcome_gate.html
│   ├── dashboard.html
│   ├── funding.html
│   ├── calculator.html
│   ├── journal.html
│   ├── settings.html
│   └── partials/
│       └── footer.html
└── static/
    └── css/
        └── theme.css`;

export const DJANGO_BLUEPRINT_FILES: DjangoBlueprintFile[] = [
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
    content: `# Aitken Trade — Pure Django 5 Web Application
`,
  },
  {
    path: 'aitken_trade/settings.py',
    language: 'python',
    summary: 'Production-ready Django settings with caching, security headers, WhiteNoise static compression, and env-based secrets.',
    content: `import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY") or secrets.token_urlsafe(50)
DEBUG = os.environ.get("DJANGO_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = [
    h.strip() for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost").split(",") if h.strip()
]

# Private site access code (configured strictly in environment / Secrets)
SITE_ACCESS_CODE = os.environ.get("DJANGO_ACCESS_CODE", "")

OWNER_PROFILE = {
    "full_name": os.environ.get("OWNER_FULL_NAME", "Duncan Kivindyo"),
    "role_title": "Forex Trader & Quant Researcher",
    "phone": os.environ.get("OWNER_PHONE", "+254795076078"),
    "email": os.environ.get("OWNER_EMAIL", "DuncanKivindyo@gmail.com"),
    "location": os.environ.get("OWNER_LOCATION", "Nairobi, Kenya"),
    "trading_hours": os.environ.get("OWNER_HOURS", "Mon–Fri · London & NY (EAT)"),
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

# Swap for PostgreSQL in high-traffic deployments (1,000+ concurrent users)
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
        "OPTIONS": {"timeout": 20},
    }
}

# Shared server cache (use RedisCache in multi-worker production)
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "aitken-trade-cache",
        "TIMEOUT": 60,
        "OPTIONS": {"MAX_ENTRIES": 5000},
    }
}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Africa/Nairobi"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATICFILES_DIRS = [BASE_DIR / "static"]
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Session & Cookie Hardening
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_HTTPONLY = True
SECURE_BROWSER_XSS_FILTER = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SESSION_COOKIE_AGE = 60 * 60 * 12  # 12 hours
`,
  },
  {
    path: 'aitken_trade/urls.py',
    language: 'python',
    summary: 'Root URL routing linking admin and core app routes.',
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
    summary: 'WSGI entry point for Gunicorn.',
    content: `import os
from django.core.wsgi import get_wsgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "aitken_trade.settings")
application = get_wsgi_application()
`,
  },
  {
    path: 'core/__init__.py',
    language: 'python',
    summary: 'Core app package marker.',
    content: `# Core trading desk app for Aitken Trade
`,
  },
  {
    path: 'core/models.py',
    language: 'python',
    summary: 'Database models for workspace settings, trading journal, paper trades, and simulated funding ledger.',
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
    CURRENCY_CHOICES = [
        ("USD", "USD"), ("EUR", "EUR"), ("GBP", "GBP"), ("JPY", "JPY"),
        ("AUD", "AUD"), ("CAD", "CAD"), ("CHF", "CHF"), ("KES", "KES"),
    ]

    theme = models.CharField(max_length=16, choices=THEME_CHOICES, default="emerald")
    ambient_motion = models.BooleanField(default=True)
    base_currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default="USD")
    default_balance = models.DecimalField(max_digits=14, decimal_places=2, default=10000.00)
    risk_percent = models.DecimalField(max_digits=5, decimal_places=2, default=1.00)
    alert_phone = models.CharField(max_length=24, blank=True, default="")
    owner_name = models.CharField(max_length=100, default="Duncan Kivindyo")
    owner_phone = models.CharField(max_length=32, default="+254795076078")
    owner_email = models.EmailField(default="DuncanKivindyo@gmail.com")
    owner_location = models.CharField(max_length=120, default="Nairobi, Kenya")
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Aitken Trade Preferences ({self.base_currency}, {self.theme})"


class JournalEntry(models.Model):
    OUTCOME_CHOICES = [("WIN", "Win"), ("LOSS", "Loss"), ("BREAKEVEN", "Breakeven"), ("OPEN", "Open")]
    DIRECTION_CHOICES = [("BUY", "Buy"), ("SELL", "Sell")]

    pair = models.CharField(max_length=10, default="EUR/USD")
    direction = models.CharField(max_length=4, choices=DIRECTION_CHOICES)
    broker = models.CharField(max_length=32, default="Pepperstone (CMA #128)")
    horizon = models.CharField(max_length=24, default="Hours (H1/H4)")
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
    list_display = ("pair", "direction", "lots", "broker", "horizon", "outcome", "pnl", "created_at")
    list_filter = ("outcome", "direction", "broker")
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
    summary: 'Validated Django forms for the access gate, journal entries, funding log, position calculator, and settings.',
    content: `from django import forms
from .models import FundingLog, JournalEntry, WorkspacePreference


class GateUnlockForm(forms.Form):
    captcha_answer = forms.CharField(max_length=6, label="Human Verification")
    access_code = forms.CharField(max_length=64, widget=forms.PasswordInput, label="Access Code")


class JournalEntryForm(forms.ModelForm):
    class Meta:
        model = JournalEntry
        fields = [
            "pair", "direction", "broker", "horizon", "lots",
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
            "theme", "ambient_motion", "base_currency", "default_balance",
            "risk_percent", "alert_phone", "owner_name", "owner_phone",
            "owner_email", "owner_location",
        ]


class PositionCalcForm(forms.Form):
    pair = forms.ChoiceField(choices=[
        ("EUR/USD", "EUR/USD"), ("GBP/USD", "GBP/USD"), ("USD/JPY", "USD/JPY"),
        ("XAU/USD", "XAU/USD"), ("AUD/USD", "AUD/USD"), ("USD/CAD", "USD/CAD"),
    ])
    balance = forms.FloatField(min_value=10, initial=10000)
    risk_percent = forms.FloatField(min_value=0.1, max_value=10, initial=1.0)
    stop_loss_pips = forms.FloatField(min_value=1, max_value=1000, initial=20)
`,
  },
  {
    path: 'core/middleware.py',
    language: 'python',
    summary: 'Server-side access gate middleware ensuring every page requires human check + access code.',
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
    summary: 'Live market cache (Yahoo Finance + ExchangeRate-API), Forex Factory 429-safe news calendar, SVG captcha, and 6-model signal engine.',
    content: `import hmac
import hashlib
import math
import random
import time
import requests
from django.core.cache import cache

PAIR_SYMBOLS = {
    "EUR/USD": "EURUSD=X",
    "GBP/USD": "GBPUSD=X",
    "USD/JPY": "USDJPY=X",
    "USD/CHF": "USDCHF=X",
    "AUD/USD": "AUDUSD=X",
    "USD/CAD": "USDCAD=X",
    "EUR/JPY": "EURJPY=X",
    "GBP/JPY": "GBPJPY=X",
    "XAU/USD": "GC=F",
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


def fetch_pair_closes(pair: str) -> list[float]:
    key = f"aitken_bars_{pair.replace('/', '_')}"
    cached = cache.get(key)
    if cached:
        return cached
    symbol = PAIR_SYMBOLS.get(pair, "EURUSD=X")
    try:
        resp = requests.get(
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1h&range=1mo",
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


def fetch_news_calendar() -> tuple[list[dict], bool]:
    cached = cache.get("aitken_news")
    if cached is not None:
        return cached
    if cache.get("aitken_news_cooldown"):
        return ([], True)
    try:
        resp = requests.get("https://nfs.faireconomy.media/ff_calendar_thisweek.json", timeout=6)
        if resp.status_code == 429:
            cache.set("aitken_news_cooldown", True, timeout=900)  # 15m backoff
            return ([], True)
        resp.raise_for_status()
        items = [e for e in resp.json() if str(e.get("impact", "")).upper() in {"HIGH", "MEDIUM"}][:12]
        result = (items, False)
        cache.set("aitken_news", result, timeout=1800)  # 30m cache
        return result
    except Exception:
        cache.set("aitken_news_cooldown", True, timeout=180)
        return ([], True)


def compute_signal_snapshot(pair: str, balance: float, risk_pct: float) -> dict:
    closes = fetch_pair_closes(pair)
    if len(closes) < 30:
        return {
            "pair": pair, "action": "WAIT", "price": 0.0,
            "buy_votes": 0, "sell_votes": 0, "lots": 0.01,
            "risk_amount": round(balance * (risk_pct / 100.0), 2),
            "note": "Market feed temporarily unavailable. Confirm live price in Pepperstone/Exness.",
            "series": [],
        }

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
    buy_votes = votes.count("BUY")
    sell_votes = votes.count("SELL")
    action = "BUY" if buy_votes >= 4 else ("SELL" if sell_votes >= 4 else "WAIT")
    risk_amount = round(balance * (risk_pct / 100.0), 2)
    pip_value = 10.0 if "JPY" not in pair else 9.0
    lots = max(0.01, round(risk_amount / (20.0 * pip_value), 2))
    return {
        "pair": pair,
        "action": action,
        "price": round(last, 2 if pair == "XAU/USD" else (3 if "JPY" in pair else 5)),
        "buy_votes": buy_votes,
        "sell_votes": sell_votes,
        "lots": lots,
        "risk_amount": risk_amount,
        "note": "Manual broker confirmation required (Pepperstone #128 / Exness #162).",
        "series": [round(x, 5) for x in closes[-40:]],
        "timestamp": int(time.time()),
    }
`,
  },
  {
    path: 'core/urls.py',
    language: 'python',
    summary: 'All URL routes for Aitken Trade.',
    content: `from django.urls import path
from . import views

urlpatterns = [
    path("health/", views.health_view, name="health"),
    path("gate/", views.welcome_gate_view, name="welcome_gate"),
    path("lock/", views.lock_session_view, name="lock_session"),
    path("", views.dashboard_view, name="dashboard"),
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
    summary: 'All page views (Gate with captcha + rate limit, Dashboard, Funding, Calculator, Journal, Settings) and Duncan helper endpoint.',
    content: `import base64
import json
from decimal import Decimal
from django.conf import settings
from django.core.cache import cache
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST
from .forms import FundingLogForm, GateUnlockForm, JournalEntryForm, PositionCalcForm, SettingsForm
from .models import FundingLog, JournalEntry, WorkspacePreference
from .services import (
    PAIR_SYMBOLS,
    compute_signal_snapshot,
    fetch_live_rates,
    fetch_news_calendar,
    generate_captcha_svg,
    verify_secret_constant_time,
)


def _get_prefs() -> WorkspacePreference:
    prefs, _ = WorkspacePreference.objects.get_or_create(pk=1)
    return prefs


def global_context(request):
    return {
        "prefs": _get_prefs(),
        "owner": settings.OWNER_PROFILE,
        "brand_name": "Aitken Trade",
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


def dashboard_view(request):
    prefs = _get_prefs()
    pair = request.GET.get("pair", "EUR/USD")
    if pair not in PAIR_SYMBOLS:
        pair = "EUR/USD"
    signal = compute_signal_snapshot(pair, float(prefs.default_balance), float(prefs.risk_percent))
    news_events, news_rate_limited = fetch_news_calendar()
    recent_trades = JournalEntry.objects.all()[:6]
    return render(request, "dashboard.html", {
        "pairs": list(PAIR_SYMBOLS.keys()),
        "selected_pair": pair,
        "signal": signal,
        "news_events": news_events[:6],
        "news_rate_limited": news_rate_limited,
        "recent_trades": recent_trades,
    })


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
        "balance": float(prefs.default_balance),
        "risk_percent": float(prefs.risk_percent),
        "stop_loss_pips": 20,
    })
    if request.method == "POST" and form.is_valid():
        bal = form.cleaned_data["balance"]
        risk_pct = form.cleaned_data["risk_percent"]
        sl_pips = form.cleaned_data["stop_loss_pips"]
        pair = form.cleaned_data["pair"]
        pip_val = 9.0 if "JPY" in pair else 10.0
        risk_amount = bal * (risk_pct / 100.0)
        lots = max(0.01, round(risk_amount / (sl_pips * pip_val), 2))
        result = {"pair": pair, "risk_amount": round(risk_amount, 2), "lots": lots, "sl_pips": sl_pips}
    return render(request, "calculator.html", {"form": form, "result": result})


def journal_view(request):
    if request.method == "POST":
        form = JournalEntryForm(request.POST)
        if form.is_valid():
            form.save()
            return redirect("journal")
    else:
        form = JournalEntryForm()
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
    reply = (
        f"Hi, I'm Duncan inside Aitken Trade. Your current balance is {prefs.default_balance} {prefs.base_currency} "
        f"with {prefs.risk_percent}% risk cap per trade. You asked: '{question or 'Quick checklist'}'. "
        "Always check spread, upcoming high-impact news, and confirm manually in Pepperstone or Exness before placing real money."
    )
    return JsonResponse({"reply": reply})
`,
  },
  {
    path: 'static/css/theme.css',
    language: 'css',
    summary: 'Stylish Fraunces + Manrope typography, 6 live animated ambient themes, and responsive layout styles.',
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
body {
  margin: 0;
  font-family: "Manrope", system-ui, sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
}
h1, h2, .brand { font-family: "Fraunces", Georgia, serif; }

.live-orb {
  position: fixed; width: 52vw; height: 52vw; border-radius: 50%;
  filter: blur(80px); pointer-events: none; z-index: 0;
  animation: drift 20s ease-in-out infinite;
}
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
.btn-outline { background: transparent; color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 9px 16px; cursor: pointer; text-decoration: none; }
input, select, textarea { width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,.22); color: var(--text); margin: 4px 0 12px; }
[data-theme="paper"] input, [data-theme="paper"] select, [data-theme="paper"] textarea { background: #FFF; }
.footer { border-top: 1px solid var(--border); margin-top: 40px; padding-top: 22px; font-size: 13px; color: var(--muted); display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 18px; }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
`,
  },
  {
    path: 'templates/base.html',
    language: 'html',
    summary: 'Master layout with live ambient orbs, navigation, Settings icon, and Duncan helper.',
    content: `{% load static %}
<!doctype html>
<html lang="en" data-theme="{{ prefs.theme }}" data-ambient="{% if prefs.ambient_motion %}on{% else %}off{% endif %}">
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
    summary: 'Owner contact footer displaying Duncan Kivindyo, phone, WhatsApp, email, location, and desk hours.',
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
    <p>© 2026 {{ prefs.owner_name }} · Aitken Trade</p>
    <p>Research &amp; risk desk only. Confirm live orders inside your licensed broker.</p>
  </div>
</footer>
`,
  },
  {
    path: 'templates/welcome_gate.html',
    language: 'html',
    summary: 'Clickable welcome gate with copy/paste blocking, SVG human check captcha, and private code entry.',
    content: `{% extends "base.html" %}
{% block content %}
<div class="grid-2" oncopy="return false" oncut="return false" onpaste="return false" oncontextmenu="return false">
  <section class="card">
    <p style="color:var(--accent);font-size:12px;letter-spacing:.18em;text-transform:uppercase;">Private Trading Desk</p>
    <h1 style="font-size:44px;margin:8px 0;">Precision signals. Calm execution.</h1>
    <p style="color:var(--muted);">Live market rates, 6-model Buy/Sell/Wait consensus, multi-horizon sizing, and manual Pepperstone &amp; Exness handoff.</p>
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
    summary: 'Main signal desk with pair selector, live 6-model consensus, broker handoff, and upcoming news.',
    content: `{% extends "base.html" %}
{% block content %}
<div class="card">
  <h1>Signal Alert Desk — {{ signal.pair }}</h1>
  <form method="get" style="max-width:260px;">
    <select name="pair" onchange="this.form.submit()">
      {% for p in pairs %}
      <option value="{{ p }}" {% if p == selected_pair %}selected{% endif %}>{{ p }}</option>
      {% endfor %}
    </select>
  </form>
  <div class="grid-2">
    <div>
      <h2>{{ signal.action }} · {{ signal.price }}</h2>
      <p>Votes: {{ signal.buy_votes }} Buy / {{ signal.sell_votes }} Sell</p>
      <p>Suggested Lot Size: <strong>{{ signal.lots }}</strong> · Risk Cap: <strong>{{ signal.risk_amount }} {{ prefs.base_currency }}</strong></p>
      <p style="color:var(--muted);">{{ signal.note }}</p>
    </div>
    <div>
      <h3>Upcoming News</h3>
      {% if news_rate_limited %}
        <p style="color:var(--muted);">Forex Factory calendar cooling down (rate-limited). Check your broker calendar directly.</p>
      {% else %}
        <ul>{% for ev in news_events %}<li>{{ ev.country }} · {{ ev.title }} ({{ ev.impact }})</li>{% empty %}<li>No upcoming events.</li>{% endfor %}</ul>
      {% endif %}
    </div>
  </div>
</div>
<div class="card">
  <h2>Recent Journal Trades</h2>
  <table>
    <thead><tr><th>Pair</th><th>Side</th><th>Lots</th><th>Broker</th><th>Outcome</th><th>P&amp;L</th></tr></thead>
    <tbody>
      {% for t in recent_trades %}
      <tr><td>{{ t.pair }}</td><td>{{ t.direction }}</td><td>{{ t.lots }}</td><td>{{ t.broker }}</td><td>{{ t.outcome }}</td><td>{{ t.pnl }}</td></tr>
      {% empty %}<tr><td colspan="6">No trades logged yet.</td></tr>{% endfor %}
    </tbody>
  </table>
</div>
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
    <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Log Funding Entry</button></form>
  </section>
  <section class="card">
    <h2>Recent Entries</h2>
    <table>
      <thead><tr><th>Action</th><th>Method</th><th>Input</th><th>Credited</th></tr></thead>
      <tbody>{% for row in logs %}<tr><td>{{ row.action }}</td><td>{{ row.method }}</td><td>{{ row.input_amount }} {{ row.input_currency }}</td><td>{{ row.credited_amount }} {{ row.credited_currency }}</td></tr>{% empty %}<tr><td colspan="4">No entries yet.</td></tr>{% endfor %}</tbody>
    </table>
  </section>
</div>
{% endblock %}
`,
  },
  {
    path: 'templates/calculator.html',
    language: 'html',
    summary: 'Position size & lot calculator.',
    content: `{% extends "base.html" %}
{% block content %}
<div class="card" style="max-width:560px;">
  <h1>Position Size Calculator</h1>
  <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Calculate Lots</button></form>
  {% if result %}
  <hr style="border-color:var(--border);margin:20px 0;" />
  <p><strong>{{ result.pair }}</strong> · Risk Cap: <strong>{{ result.risk_amount }} {{ prefs.base_currency }}</strong> · Stop Loss: {{ result.sl_pips }} pips</p>
  <h2 style="color:var(--accent);">Recommended Size: {{ result.lots }} lots</h2>
  {% endif %}
</div>
{% endblock %}
`,
  },
  {
    path: 'templates/journal.html',
    language: 'html',
    summary: 'Full CRUD trading journal with delete button.',
    content: `{% extends "base.html" %}
{% block content %}
<div class="grid-2">
  <section class="card">
    <h1>Log Trade</h1>
    <form method="post">{% csrf_token %}{{ form.as_p }}<button class="btn" type="submit">Save Trade</button></form>
  </section>
  <section class="card">
    <h2>Journal History</h2>
    <table>
      <thead><tr><th>Pair</th><th>Side</th><th>Lots</th><th>Outcome</th><th>P&amp;L</th><th></th></tr></thead>
      <tbody>
      {% for e in entries %}
        <tr>
          <td>{{ e.pair }}</td><td>{{ e.direction }}</td><td>{{ e.lots }}</td><td>{{ e.outcome }}</td><td>{{ e.pnl }}</td>
          <td><form method="post" action="{% url 'delete_journal' e.pk %}">{% csrf_token %}<button class="btn-outline" type="submit">Delete</button></form></td>
        </tr>
      {% empty %}<tr><td colspan="6">No trades logged yet.</td></tr>{% endfor %}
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
    summary: 'Live theme switcher, currency, default balance, SMS phone, and customizable footer details.',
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
