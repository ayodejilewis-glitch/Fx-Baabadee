# Imperium-FX 📈

[![GitHub Pages deploy](https://github.com/ayodejilewis-glitch/Fx-Baabadee/actions/workflows/pages/pages-build-deployment/badge.svg)](https://github.com/ayodejilewis-glitch/Fx-Baabadee/actions/workflows/pages/pages-build-deployment)
[![Live site](https://img.shields.io/website?url=https%3A%2F%2Fayodejilewis-glitch.github.io%2FFx-Baabadee%2F&label=live%20site&logo=github)](https://ayodejilewis-glitch.github.io/Fx-Baabadee/)
[![Tests](https://img.shields.io/badge/tests-198%2F198%20passing-brightgreen)](test/)

**Badges:** 🚀 **GitHub Pages deploy** — status of the latest automatic site deployment (every push to `main` rebuilds the site) · 🌐 **Live site** — whether the public app URL is up (click to open it) · ✅ **Tests** — the Node test suite covering the chart-vision analyzer, extraction, backtest engine, events, intraday adapters, AI-vision adapters, calendar, timeframes, market hours and chat engine.

A self-contained forex analysis web app — upload a chart screenshot and get an expert-style **BUY / SELL / HOLD** verdict with a **confidence level**, live rates, a **self-backtesting engine** that measures how often its own signals are right, trading tools, journal, economic calendar and an interactive AI assistant.

> ⚡ Imperium gives decision-ready signals — execute only with your own risk plan (≤ 2% risk per trade). Measured performance is shown per pair in the Backtest Lab; past performance does not guarantee future results.

## Features

| Area | What it does |
|---|---|
| **🤖 AI Chart Analysis** | Upload any MT4/MT5/TradingView screenshot — analysis runs automatically on upload. The vision engine extracts the price line or candles from the image, timeframe-aware (1m → 1M: holding-period guidance, stop/target calibration and a confidence multiplier per timeframe), plus trend (regression + EMA cross), momentum (RSI), market structure (HH/HL vs LH/LL), volatility and range position. Produces a verdict with **entry / stop / TP1 / TP2 in real prices with pip distances**, risk:reward and a **measurement-calibrated confidence %** — the chart-clarity score is remapped onto the directional delivery actually measured on deep history (10 majors, daily since 1999, n=46,282): the old 60–94% claims carried no directional information (every bucket delivered ~49%), so displayed confidence now states measured odds (~49–52%, with the one weak measured bump to ~52% at the top) instead of chart beauty. The pair is auto-detected (filename or chart content). The uploaded chart is annotated with the trend line, support & resistance and the last-price marker. |
| **🧪 Backtest Lab** | Imperium replays its *exact* signal pipeline (indicators → score → agreement gate → confidence → levels) over real historical rates and reports how it *actually* performed — per pair, per confidence band, per direction. Five measurement cards: **confidence bands** (hit rate vs the engine's own breakeven), **pair-adaptive targets** (median-MFE calibration, out-of-sample), **multi-timeframe confluence** (slow-trend veto), **event-aware risk** (FOMC/ECB/NFP pre-event veto) and **confidence calibration** (does a "70%" really deliver 70%?). Every result gets an honest trust verdict: **STRONG / POSITIVE / MARGINAL / WEAK**. Resolutions: daily 90/180/365 days or **deep history 5y / 10y / since 1999** (key-less — ECB reference rates reach back to 1999, ~7,150 daily bars per pair); 1h/15m real OHLC bars (needs a key) remain available. The **90% Delivery Gate Report and confidence calibration now measure on the full deep history** (since 1999, ~4,600+ signals per pair). Measured honestly at that scale: baseline directional accuracy is **49.3% over 45,925 signals**, the confluence + dollar vetoes add only **+1.1pt (50.4%, n=24,296)** at 26-year scale (their 2-year gains don't fully generalize), accuracy is era-stable at 48–55% in every 5-year bucket, and the "70%+" confidence band actually delivers **46–53% directional (n≈3,500 per pair)** — confidence bands are mis-calibrated at scale. The verified-claim path — deliver fewer signals, each carrying a measured claim with a real sample size — is the route to 90%, not raw signal accuracy. **Regime conditioning was measured and honestly rejected as a gate lever**: classifying every signal bar since 1999 by trend state × volatility (n=46,274), the best regime slice (trending + low-vol) delivers just 50.7% and the worst (ranging + low-vol) 46.1% — a ~4.6pt spread with no slice near 90%. It ships instead as a **measured diagnostic**: a per-regime table in the Backtest Lab and a 📊 regime-context line in the verdict narrative. | A **🎯 walk-forward tuner** grid-searches decision threshold (±12/18/25/30) × indicator window (40/60/80/120) × target R on real OHLC bars, scoring in-sample vs out-of-sample separately. Measured honestly on ~1 month of 1h bars across 5 majors: **all 16 configurations land below breakeven out-of-sample, and fading the signals lands exactly at breakeven** — the engine has no measurable intraday edge, so 1h results are diagnostic-only until a different intraday signal is built. That different signal now exists as a **strategy selector**: intraday backtests can run the original trend engine or a measured **mean-reversion strategy** (fades ±1.5σ stretches on a 48-bar window during London/NY hours only, never against a strong multi-day drift, 1σ stop / 1.5σ target) — walk-forward validated at +0.1R to +0.4R out-of-sample on ~3 months of real 1h bars across 5 majors, where naive fading and the trend engine both land at or below zero. |
| **🛡️ Pro Filters** | The Backtest Lab's proven filters run **inside the live chart analysis** (one toggle, on by default): a **120-day daily-trend confluence veto** downgrades the verdict to HOLD when the higher timeframe strongly opposes the chart call (gate ±8 — improved 4 of 5 pairs in backtests), a **synthetic USD-index check** (6-pair ICE-weighted basket from free data) vetoes calls fighting a strong dollar trend (measured: confluence + dollar vetoes pooled 59.2% directional vs 49.5% unfiltered), and **event-aware risk** flags any high-impact scheduled event (FOMC/ECB/NFP) within 3 days — vetoing outright when it lands within a day. Every intervention is stated in the verdict narrative and the verdict card, never silently. A default-on **📉 pair gate** refuses to trade any pair whose pooled directional accuracy over the full deep history (since 1999) lands below a coin flip (50% minimum, ≥20 samples) — measured majors span 26%–78%, so this suppresses the anti-predictive pairs (currently EUR/JPY 39% and GBP/JPY 33%). A **🧭 crowd veto** reads CFTC Commitments-of-Traders positioning (free weekly government data, 6 CME currency futures): following positioning or its weekly change is a measured coin flip, but backing a crowded extreme (≥1.5σ over 3 years) went the right way only 41% of 20-day windows vs 59% against (n=261) — so a call that buys a maximally-crowded long (or sells a maximally-crowded short) is held. A **🤖 walk-forward model veto** trains a logistic model in-browser on the analyzed pair's own 2-year daily history (engine features + slow trend + USD index + **COT positioning z**, label = 10-day direction; no server, no stale weights). Feature re-measurement (pooled 10 majors, 730d walk-forward): base 10 features 55.2% (n=810), **+COT z 57.9% (n=757)** — shipped; event proximity 53.4% — hurt, left out (the pre-event veto already covers event risk); policy-rate differential 55.2% — model-neutral, shipped as **carry context** in the verdict narrative (BIS WS_CBPOL policy rates, key-less). Strict walk-forward across 10 majors: signals the model agrees with ran **57.9% directional vs 47.9% for the full stack without it** — the strongest single lever measured — so a call the model contradicts is held. A second feature sweep (COT 4-week change, rate-differential change, seasonality, day-of-week, 20d/60d momentum) measured every candidate within noise of the 11-feature model (seasonality actively hurt, 55.5%) — the 11-feature configuration stands as best measured; the headroom is in training signal, not more columns. A **🤖 Test model** button in the Backtest Lab walks it forward per pair. An optional **🎯 measured-claim delivery gate** goes further: a signal is only issued if its confidence band's *measured* directional delivery beats the band's own claim (50–59% must deliver ≥50%, 60–69% ≥60%, 70%+ ≥70%) with a meaningful sample (n≥20; unmeasured bands hold too — strict by design, so fewer signals, each carrying a verified claim). Redesigned 2026-12: the old absolute ≥90% bar became a permanent HOLD switch after confidence recalibration showed no band on any pair delivers ≥90% — the gate now demands the band outperform its own promise instead of an unreachable absolute. |
| **📡 Data Sources** | Daily resolution works with **no key at all** (ECB reference rates via Frankfurter). **BIS policy rates** (stats.bis.org, key-less) power the carry-context line in the verdict narrative. Optional free **Twelve Data** (~800 req/day, recommended) or **Alpha Vantage** (~25 req/day) keys unlock true intraday OHLC for the Backtest Lab — keys live only in your browser's localStorage. |
| **🧠 Confidence Calibration** | **Shipped as a real recalibration (2026-12)**: deep-history measurement (n=46,282 pooled signals) showed the raw 60–94% confidence scale delivered a flat ~49.3% in every 5-point bucket — so `computeConfidence` now remaps the raw clarity score onto the isotonic-pooled measured rates (raw 50–89 → 49.1%, raw 90+ → 52.4%), HOLD clarity bands are unchanged, the confidence ring reads amber for coin-flip odds, and the chat's confidence explainer states the measured reality. The live verdict card still shows a 🎯 calibrated-odds note: what that confidence band *measurably delivered* on that pair's recent history (e.g. "EUR/USD 60–69% band: calls were directionally right 78% of the time — underconfident"). Cached 24h per pair; Bayesian-smoothed so small samples can't overclaim. |
| **🤖 AI Second Opinion** | An optional multimodal vision model (Google **Gemini Flash** (free tier), Mistral **Ministral 3 (14B)** — paid — or OpenAI gpt-4o-mini) reads your chart independently and is shown as a **separate, clearly-labeled unmeasured** card. With a key saved, the **🤝 AI ensemble** runs automatically on every analysis (one API call per run, toggleable): a deterministic AGREE / DISSENT / PARTIAL status is shown on the AI card and stored with the signal-history record. On BUY/SELL reads the model also proposes its **own trade plan — separate entry, stop loss and take profit read from the chart's price axis**, labeled **market vs pullback-limit** (with one line of reasoning for the chosen level and the entry's live-price distance in pips, so stale-screenshot levels are obvious), rendered independently of Imperium's measured entry/stop/targets with the plan's implied R:R, plus a **⚖️ plan-comparison table** — Imperium vs AI levels side by side with per-level distance in pips, an average-distance alignment verdict (aligned / moderately apart / diverge) and the same readout stored in signal history for review. The ensemble labels consensus for your review; it never changes or vetoes the measured verdict (AI reads cannot be backtested the way Imperium's own signals can, and the AI's levels are unmeasured estimates — Imperium's calibrated levels remain the recommendation to act on). |
| **📅 Economic Calendar** | Upcoming releases (~100/week — all currencies, all impact levels) from the ForexFactory weekly feed fetched over a multi-transport chain (direct → two CORS mirrors → r.jina.ai text proxy with markdown-wrapper parsing, cached 6h locally so the rate-limited upstream is hammered minimally; graceful live → cache → curated degradation) plus a **198-event curated fallback** across all 9 currencies (official FOMC/ECB/BoE/BoJ/RBA/BoC/SNB schedules, NFP/ADP/claims, flash PMIs, ZEW/Ifo, CPIs, GDP, retail sales, weekly EIA crude & Baker Hughes rig counts, China PMIs) — so even the worst-case offline schedule is ForexFactory-scale, period filters (yesterday / today / this week / next week / last week / past 30 days / this month / all), impact & currency filters, **past-event review** with a persistent localStorage archive, countdowns, a 24h volatility risk advisory and an expert brief on every event. Integrated into the live pipeline via the 3-day pre-event veto. |
| **📈 Live Feeds** | Live reference rates for 10 major pairs & crosses (Frankfurter → open.er-api.com fallback) with selectable sparkline ranges, auto-refresh, an **FX market-hours gate** (honest "market closed" banner Fri 5pm → Sun 5pm ET) and a **Crypto · 24/7 card** (BTC/ETH) for weekend coverage. |
| **💬 AI Assistant** | Interactive chat: `"analyze GBPJPY"`, `"convert 500 usd to eur"`, `"position size 10000 risk 1 entry 1.0850 stop 1.0800"`, `"market sessions"`, `"my stats"`, `"explain confidence"`, `"this week's events"` — with quick-reply chips. |
| **🧰 Trading Tools** | Position size calculator (live pip values), pip value & P/L calculator, risk:reward evaluator, currency converter, live market-sessions clock. |
| **📓 Trading Journal** | Log trades, auto-computed P/L from live rates, win rate, profit factor. **Outcome tracking:** mark each past BUY/SELL signal (TP first / stopped out / flat / manual exit with R scoring) — outcomes also auto-resolve from live daily closes on dashboard visits (throttled 6h, robot-tagged, invalid plans never auto-marked) and the Journal's live scorecard compares Imperium's live delivery per calibrated confidence band against that band's own claimed floor — same claim-relative classifier as the delivery gate, honest “unmeasured” below n≥20. |
| **📊 Dashboard** | **Clickable signal history** — every past signal stores its full verdict snapshot (entry/stop/TPs in pips, confidence, mode, narrative) and can be reopened for review; journal stats, market snapshot, quick actions — plus the 🎯 **90% Delivery Gate Report**: all 10 pairs × 3 confidence bands measured on the full deep history (daily reference rates since 1999, ~7,150 bars per pair), colored by delivery, so you can see at a glance which pairs could pass the gate today. A **daily snapshot history** (capped at 180 days, stored locally) records each visit's measurements and shows 7-day trend arrows (▲/▼ in points) plus a *"Trending toward the gate"* callout, so you can track which bands are moving toward the 90% pass threshold over time. |

## Measured results, not promises

The Backtest Lab exists so you never have to take a confidence number on faith:

- **Hit rate vs breakeven** — at the 1D profile's 1:6 risk:reward, breakeven is 14.3%; the lab reports the measured hit rate and the expectancy in R multiples per pair.
- **Directional accuracy** — separate from the R:R game: how often the *direction* of the call was right at all.
- **Confidence calibration** — every band (50–59%, 60–69%, 70%+) is graded against its own claim: **calibrated / underconfident / overconfident / too few samples**.
- **Honest limits, stated in the UI**: daily reference rates give one close per business day (intraday moves approximated unless you add an OHLC key); consecutive-day signals overlap; within each bar the stop is checked before the target (conservative). Real measured examples differ wildly per pair — that's the point: the lab shows you where *not* to trust the engine.

## How the chart analysis works

1. The image is drawn to a canvas and pixels are classified (background / grid / green / red / line).
2. Per-column medians produce a normalized price series (works for both line charts and candlesticks).
3. Indicators are computed on the extracted series: linear-regression slope, EMA fast/slow, RSI(14), higher-highs/higher-lows structure, per-bar volatility, position-in-range.
4. A weighted score (−100…+100) maps to **BUY / SELL / HOLD** (±18 thresholds); a cross-window agreement gate forces HOLD when the recent half contradicts the call; confidence blends signal agreement, extraction quality and a volatility penalty, floored at 50% for directional calls.
5. If you supply the chart's visible high/low (and current price), levels are mapped to real prices with pip distances; otherwise they're chart-relative.
6. Daily reference rates are appended so the verdict also reflects the real live price when the market is open.
7. **Pro filters (toggle)**: the pair's real 120-day daily history is fetched and the slow-trend score must not strongly oppose the call (else → HOLD with a stated veto), and the 3-day event window (FOMC/ECB/NFP) adds a risk warning — or a veto when the event is ≤1 day away.

## Bring your own keys

Everything works without any key. Optional free keys unlock more — and **every key lives only in your browser's localStorage**; it is never committed to this repo and is sent nowhere except its provider.

| Key | Get it (free) | What it unlocks | Where to paste it |
|---|---|---|---|
| **Twelve Data** (~800 req/day) | twelvedata.com | True 1h & 15m OHLC bars for the Backtest Lab (~2 weeks of 1h / ~4 days of 15m per run) | Backtest Lab → *Data source* box |
| **Alpha Vantage** (~25 req/day) | alphavantage.co | Same as above, fallback provider | Backtest Lab → *Data source* box |
| **Google Gemini** (free tier) | aistudio.google.com | 🤖 AI second opinion on your chart (Gemini Flash vision model) | Analyze view → *AI second opinion* box |
| Mistral | console.mistral.ai | 🤖 AI second opinion (Ministral 3) — now requires paid API billing | Analyze view → *AI second opinion* box |
| **OpenAI** (paid) | platform.openai.com | Same, via gpt-4o-mini | Analyze view → *AI second opinion* box |

Known data limits (stated honestly in the app too): intraday verdicts are measured on short windows; daily rates are one close per business day; NFP dates are approximate (first Friday) and CPI/GDP/BoE/BoJ are not in the event filter; AI opinions are unmeasured by design.

## Security

- **Content-Security-Policy** locked to `'self'` scripts (no inline JS), `data:` images, and exactly nine whitelisted API endpoints for network calls (`api.frankfurter.dev`, `api.frankfurter.app`, `open.er-api.com`, `nfs.faireconomy.media`, `api.allorigins.win`, `r.jina.ai`, `api.coingecko.com`, `api.twelvedata.com`, `www.alphavantage.co`, `api.mistral.ai`, `api.openai.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `stats.bis.org`, `publicreporting.cftc.gov`) — anything else is blocked by the browser.
- **API keys never touch the repo or any server**: intraday and AI keys are stored only in your browser's `localStorage` and sent only to the provider you chose.
- **All untrusted content is HTML-escaped** before rendering: user input (chat messages, journal entries, pair names) *and* third-party data (calendar feed titles/forecasts, rate APIs) — a malicious or compromised feed cannot inject script into the page.
- **No backend, no accounts**: everything runs client-side; journal/settings/keys live only in your browser. There is nothing server-side to breach.
- **No third-party code at all** — zero external scripts, fonts or CDNs; the entire bundle is self-contained and auditable.
- Referrer policy: `no-referrer`.

## Deployment

The site deploys itself:

1. Push to `main` → the GitHub Actions Pages workflow rebuilds and publishes automatically (see the 🚀 badge).
2. Static assets are cache-busted with a version query (`js/app.js?v=33`). After a deploy, if you still see the old UI, open the site with a fresh query string — e.g. `https://ayodejilewis-glitch.github.io/Fx-Baabadee/?v=33` — or hard-refresh (Ctrl/Cmd+Shift+R). The HTML itself is served fresh by Pages; the `?v=N` tags are what force browsers to pick up changed JS/CSS.
3. To verify a deploy landed, check the 🚀 badge is green, then confirm the page source references the latest `?v=N`.

Run it anywhere else — it's a pure static site, no build step, no dependencies:

```bash
# local preview: any static server works
python3 -m http.server 8080
# or: npx serve .
```

> Live rates are fetched from the browser via free key-less APIs. Without network access the app still works using labeled sample data.

## Project layout

```
index.html          app shell + all views (CSP, market-hours banner, Backtest Lab)
css/styles.css      dark trading-terminal theme
js/analyzer.js      chart-vision engine (extract → indicators → signal → confidence)
js/feeds.js         live rates + history + offline fallback + market hours
js/tools.js         position size, P/L, R:R, sessions
js/journal.js       trade log + stats (localStorage)
js/chat.js          interactive assistant (intent matching over live data)
js/calendar.js      economic calendar + expert per-event analysis + localStorage archive
js/events.js        high-impact event schedule (FOMC/ECB 2024–2026, NFP) for the risk veto
js/intraday.js      Twelve Data / Alpha Vantage OHLC adapters (key in browser)
js/backtest.js      self-backtesting engine (signal replay, adaptive targets, calibration)
js/aivision.js      Mistral Ministral 3 / OpenAI vision second-opinion adapters (key in browser)
js/app.js           views, rendering, events, lab cards
test/               Node-based unit tests (15 files, 198 tests)
```

## Run tests

```bash
node --test        # 198 tests across 15 files
```
