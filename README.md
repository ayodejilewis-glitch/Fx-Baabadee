# Imperium-FX 📈

[![GitHub Pages deploy](https://github.com/ayodejilewis-glitch/Fx-Baabadee/actions/workflows/pages/pages-build-deployment/badge.svg)](https://github.com/ayodejilewis-glitch/Fx-Baabadee/actions/workflows/pages/pages-build-deployment)
[![Live site](https://img.shields.io/website?url=https%3A%2F%2Fayodejilewis-glitch.github.io%2FFx-Baabadee%2F&label=live%20site&logo=github)](https://ayodejilewis-glitch.github.io/Fx-Baabadee/)
[![Tests](https://img.shields.io/badge/tests-32%2F32%20passing-brightgreen)](test/)

**Badges:** 🚀 **GitHub Pages deploy** — status of the latest automatic site deployment (every push to `main` rebuilds the site) · 🌐 **Live site** — whether the public app URL is up (click to open it) · ✅ **Tests** — the Node test suite covering the chart-vision analyzer, feeds, calendar, tools, journal and chat engine.

A self-contained forex analysis web app — upload a chart screenshot and get an expert-style **BUY / SELL / HOLD** verdict with a **confidence level**, live rates, trading tools and an interactive AI assistant.

> ⚠️ Educational tool only. Not financial advice.

## Features

| Area | What it does |
|---|---|
| **🤖 AI Chart Analysis** | Upload any MT4/MT5/TradingView screenshot. The vision engine extracts the price line or candles from the image, timeframe-aware: pick M1–W1 and the analysis adapts — holding-period guidance, stop/target calibration and a confidence multiplier per timeframe — plus trend (regression + EMA cross), momentum (RSI), market structure (HH/HL vs LH/LL), volatility and range position, then produces a verdict with entry / stop / TP1 / TP2, risk:reward and a calibrated **confidence %**. The uploaded chart is annotated with the trend line, support & resistance and the last-price marker. |
| **📡 Live Feeds** | Live reference rates for 10 major pairs & crosses from the free, key-less Frankfurter API (ECB data), with selectable 7d / 30d / 90d sparkline ranges and auto-refresh. Falls back to a clearly-labeled offline sample when there's no network. |
| **💬 AI Assistant** | Interactive chat: `"analyze GBPJPY"`, `"convert 500 usd to eur"`, `"position size 10000 risk 1 entry 1.0850 stop 1.0800"`, `"market sessions"`, `"my stats"`, `"explain confidence"` — with quick-reply chips. |
| **📅 Economic Calendar** | Upcoming releases from the live ForexFactory weekly feed (curated fallback with official FOMC/ECB dates), impact filters, countdowns, a **24h volatility risk advisory** for position sizing, and an **expert brief on every event** — why it moves markets, how professionals trade it, most-affected pairs, expected pip range. Also integrated into the AI assistant ("this week's events"). |
| **🧰 Trading Tools** | Position size calculator (uses live pip values), pip value & P/L calculator, risk:reward evaluator, currency converter, and a live market-sessions clock (Sydney/Tokyo/London/New York). |
| **📓 Trading Journal** | Log trades, auto-computed P/L from live rates, win rate, profit factor. |
| **📊 Dashboard** | Signal history, journal stats, market snapshot, daily signal usage (free plan: 3/day). |

## How the chart analysis works

1. The image is drawn to a canvas and pixels are classified (background / grid / green / red / line).
2. Per-column medians produce a normalized price series (works for both line charts and candlesticks).
3. Indicators are computed on the extracted series: linear-regression slope, EMA fast/slow, RSI(14), higher-highs/higher-lows structure, per-bar volatility, position-in-range.
4. A weighted score (−100…+100) maps to **BUY / SELL / HOLD**; confidence blends signal agreement, extraction quality and a volatility penalty.
5. If you supply the chart's visible high/low (and current price), levels are mapped to real prices; otherwise they're chart-relative.

## Security

- **Content-Security-Policy** locked to `'self'` scripts (no inline JS), `data:` images, and exactly four whitelisted API endpoints for network calls (`api.frankfurter.dev`, `api.frankfurter.app`, `open.er-api.com`, `nfs.faireconomy.media`) — anything else is blocked by the browser.
- **All untrusted content is HTML-escaped** before rendering: user input (chat messages, journal entries, pair names) *and* third-party data (calendar feed titles/forecasts, rate APIs) — a malicious or compromised feed cannot inject script into the page.
- **No backend, no accounts, no secrets**: everything runs client-side; journal/settings live only in your browser's `localStorage`. There is nothing server-side to breach.
- **No third-party code at all** — zero external scripts, fonts or CDNs; the entire bundle is self-contained and auditable.
- Referrer policy: `no-referrer`.

## Run it

No build step, no dependencies:

```bash
# any static server works
python3 -m http.server 8080
# or: npx serve .
```

Then open http://localhost:8080. Deploy by dropping the folder on any static host (GitHub Pages, Netlify, Vercel…).

> Live rates are fetched from the browser via `api.frankfurter.app` (free, no API key). Without network access the app still works using labeled sample data.

## Project layout

```
index.html          app shell + all views
css/styles.css      dark trading-terminal theme
js/analyzer.js      chart-vision engine (extract → indicators → signal → confidence)
js/feeds.js         live rates + history + offline fallback
js/tools.js         position size, P/L, R:R, sessions
js/journal.js       trade log + stats (localStorage)
js/chat.js          interactive assistant (intent matching over live data)
js/calendar.js      economic calendar + expert per-event analysis + risk advisory
js/app.js           views, rendering, events
test/               Node-based unit tests for the analyzer core
```

## Run tests

```bash
node --test
```
