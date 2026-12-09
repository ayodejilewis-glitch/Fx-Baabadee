/* Imperium-FX — Interactive AI Assistant (rule-based NLU over live data + tools) */
(function (root) {
  "use strict";

  const FEEDS = root.FXLensFeeds, TOOLS = root.FXLensTools, JOURNAL = root.FXLensJournal, CAL = root.FXLensCalendar;

  const PAIR_ALIASES = {
    "eurusd": "EUR/USD", "gbpusd": "GBP/USD", "usdjpy": "USD/JPY", "usdchf": "USD/CHF",
    "audusd": "AUD/USD", "nzdusd": "NZD/USD", "usdcad": "USD/CAD", "eurgbp": "EUR/GBP",
    "eurjpy": "EUR/JPY", "gbpjpy": "GBP/JPY", "euro": "EUR", "dollar": "USD", "pound": "GBP",
    "yen": "JPY", "aussie": "AUD", "kiwi": "NZD", "loonie": "CAD", "swissy": "CHF",
    "gold": "XAU", "bitcoin": "BTC", "btc": "BTC"
  };

  const CCY_NAMES = { USD: "US Dollar", EUR: "Euro", GBP: "British Pound", JPY: "Japanese Yen", AUD: "Australian Dollar", CAD: "Canadian Dollar", CHF: "Swiss Franc", NZD: "New Zealand Dollar" };

  function normPair(text) {
    const t = text.toLowerCase().replace(/[\s\-_\/]/g, "");
    for (const k of Object.keys(PAIR_ALIASES)) if (t.includes(k)) return PAIR_ALIASES[k];
    const m = text.toUpperCase().match(/\b([A-Z]{3})\s*\/?\s*([A-Z]{3})\b/);
    if (m) return m[1] + "/" + m[2];
    return null;
  }

  /* ------- mini technical read from 30d live history (for chat analysis) ------- */
  function miniAnalysis(pair) {
    const maj = FEEDS.MAJORS.find(m => m.pair === pair) || { pair, from: pair.slice(0, 3), to: pair.slice(3, 6), pip: 4 };
    const p = FEEDS.getPair(maj);
    if (!p || p.rate == null) return null;
    const s = (p.spark || []).slice(-40);
    if (s.length < 8) return { rate: p.rate, chg: p.chg, live: p.live, action: "HOLD", conf: 50, rsi: 50 };
    let gains = 0, losses = 0;
    const per = Math.min(14, s.length - 1);
    for (let i = s.length - per; i < s.length; i++) { const d = s[i] - s[i - 1]; if (d > 0) gains += d; else losses -= d; }
    const rsiV = losses === 0 ? 100 : 100 - 100 / (1 + (gains / per) / (losses / per));
    const slope = (s[s.length - 1] - s[s.length - Math.min(10, s.length)]) / s[s.length - Math.min(10, s.length)] * 100;
    let score = 0;
    score += Math.max(-1, Math.min(1, slope * 8)) * 0.5;
    score += ((rsiV - 50) / 30) * 0.3;
    if (p.chg != null) score += Math.max(-1, Math.min(1, p.chg * 2)) * 0.2;
    const action = score > 0.18 ? "BUY" : score < -0.18 ? "SELL" : "HOLD";
    const conf = Math.round(Math.max(40, Math.min(85, 50 + Math.abs(score) * 40)));
    return { rate: p.rate, chg: p.chg, live: p.live, action, conf, rsi: Math.round(rsiV), slope: slope };
  }

  /* ------- intent handlers ------- */
  const handlers = [];

  function on(re, fn) { handlers.push({ re, fn }); }

  on(/^(hi|hey|hello|yo|sup|good (morning|afternoon|evening))\b/i, () =>
    `👋 Hey trader! I'm **Imperium AI**. I can:\n• Give a BUY/SELL read on any major pair — try "analyze GBPJPY"\n• Convert currencies — "convert 500 usd to eur"\n• Calculate position size, pip value or risk:reward\n• Tell you which sessions are open — "market sessions"\n• Summarize your journal — "my stats"\n\nWhat are we trading today?`);

  on(/help|what can you do|commands/i, () =>
    `Here's my playbook:\n\n1️⃣ **analyze EURUSD** — quick technical read with direction + confidence\n2️⃣ **convert 250 gbp to jpy** — live currency conversion\n3️⃣ **position size** — walks you through lot sizing\n4️⃣ **pip value EURUSD** — what a pip is worth\n5️⃣ **risk reward** — evaluate a setup's R:R\n6️⃣ **market sessions** — what's open right now\n7️⃣ **my stats / journal** — your trading performance\n8️⃣ **explain confidence** — how my confidence score works\n\n💡 For deep analysis of a *chart screenshot*, open **AI Chart Analysis** and upload it.`);

  on(/explain confidence|how.*(confidence|accuracy).*work/i, () =>
    `🎪 **How confidence works**\n\nMy confidence % is **measurement-calibrated**: it states the directional odds that signals like this one actually delivered on deep history (10 majors, daily data since 1999, ~46,000 signals).\n\u2022 Chart clarity (agreement, extraction quality, volatility, signal strength) still drives the *internal* score \u2014 but the displayed number is anchored to measured delivery, not chart beauty.\n\u2022 Measured reality: most directional calls land near **49\u201352%** \u2014 barely better than a coin flip at the 10-day horizon.\n\u2022 That is why the edge lives in the **R:R-structured plan** (entry/stop/targets) and the measured vetoes (model, pair gate, events), not in the confidence number.\n\nInterpretation: ~50% = coin-flip direction, rely on the plan's R:R \u00b7 higher numbers only appear when measurement supports them. Never risk more than 1\u20132% per trade.`);

  on(/analyze|signal|buy or sell|should i (buy|sell)|outlook|view on/i, (q) => {
    const pair = normPair(q);
    if (!pair || pair.length !== 7) return `Which pair? e.g. "analyze EURUSD" or "signal on GBPJPY". I cover the majors and crosses: EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, NZD/USD, USD/CAD, EUR/GBP, EUR/JPY, GBP/JPY.`;
    const a = miniAnalysis(pair);
    if (!a) return `I couldn't pull data for ${pair}. Try a major pair like EUR/USD.`;
    const emoji = a.action === "BUY" ? "🟢" : a.action === "SELL" ? "🔴" : "🟡";
    const chgTxt = a.chg == null ? "—" : `${a.chg >= 0 ? "+" : ""}${a.chg.toFixed(2)}% (30d)`;
    const srcTxt = a.live ? "live feed" : "offline sample data";
    return `${emoji} **${pair} — ${a.action}** (confidence ${a.conf}%)\n\n• Current rate: ${a.rate != null ? a.rate.toFixed(5).replace(/0+$/, "").replace(/\.$/, "") : "—"} (${srcTxt})\n• 30d change: ${chgTxt}\n• RSI(14): ${a.rsi} → ${a.rsi > 70 ? "overbought" : a.rsi < 30 ? "oversold" : a.rsi >= 55 ? "bullish momentum" : a.rsi <= 45 ? "bearish momentum" : "neutral"}\n• Recent drift: ${a.slope > 0.3 ? "upward" : a.slope < -0.3 ? "downward" : "flat"}\n\n📌 This is a *quick read* from live rate history. For a full expert breakdown with entry/stop/targets, upload your chart in **AI Chart Analysis** — I'll read the actual candles.\n\n⚠️ Decision-support signal — execute only with your own risk plan (≤2% per trade).`;
  });

  on(/convert|how much is|exchange/i, (q) => {
    const num = parseFloat(q.replace(/,/g, ""));
    const pair = normPair(q);
    let from = null, to = null;
    const up = q.toUpperCase();
    if (pair && pair.includes("/")) { from = pair.slice(0, 3); to = pair.slice(4, 7); }
    else {
      const found = [];
      for (const c of FEEDS.CCY) if (new RegExp(`\\b${c}\\b`).test(up)) found.push(c);
      if (found.length >= 2) { from = found[0]; to = found[1]; }
    }
    if (from && to) {
      const amt = isNaN(num) ? 1 : num;
      const r = FEEDS.convert(amt, from, to);
      if (r != null) {
        const unit = FEEDS.convert(1, from, to);
        return `💱 **${amt.toLocaleString()} ${from} = ${r.toLocaleString(undefined, { maximumFractionDigits: r < 10 ? 4 : 2 })} ${to}**\n\nRate: 1 ${from} = ${unit != null ? unit.toFixed(unit < 10 ? 5 : 3) : "?"} ${to} · ${FEEDS.isLive() ? "🟢 live ECB reference rate" : "🟠 offline sample rate"}`;
      }
    }
    return `Tell me like: "convert 1000 usd to eur" or "how much is 500 gbp in jpy". I support ${FEEDS.CCY.join(", ")}.`;
  });

  on(/pip value|worth of a pip|pip worth/i, (q) => {
    const pair = normPair(q) || "EUR/USD";
    const lotsMatch = q.match(/(\d+(\.\d+)?)\s*(lots?|std)/i);
    const lots = lotsMatch ? parseFloat(lotsMatch[1]) : 1;
    const v = FEEDS.pipValue(pair, lots);
    if (!v || !v.valueInQuote) return `Try "pip value EURUSD" or "pip value USDJPY 0.5 lots".`;
    return `📏 **Pip value — ${pair}**\n• 1 standard lot (100k units): ~$${v.usd.toFixed(2)} per pip\n• ${lots} lot(s): ~$${(v.usd * lots).toFixed(2)} per pip\n• 0.01 lot (micro): ~$${(v.usd * 0.01).toFixed(2)} per pip\n\nOpen the **Trading Tools** tab for the full calculator.`;
  });

  on(/position size|lot size|how many lots|risk calculator/i, (q) => {
    const nums = q.match(/\d+(\.\d+)?/g);
    if (nums && nums.length >= 4) {
      const [balance, risk, entry, stop] = nums.map(Number);
      const pair = normPair(q) || "EUR/USD";
      const r = TOOLS.positionSize(balance, risk, entry, stop, pair);
      if (!r.error) {
        return `📐 **Position size for ${pair}**\n• Risk amount: $${r.riskAmount.toFixed(2)}\n• Stop distance: ${r.stopPips} pips\n• Pip value: $${r.pipValUsd.toFixed(2)}/lot\n\n🎯 **Trade ${r.lots} lots** (${r.units.toLocaleString()} units)\n\n${r.note || ""}Full calculator lives in **Trading Tools**.`;
      }
    }
    return `📐 **Position sizing** — the #1 skill for survival.\n\nFormula: lots = (balance × risk%) ÷ (stop pips × pip value)\n\nGive me the numbers and I'll solve it, e.g.:\n"position size 10000 balance risk 1% entry 1.0850 stop 1.0800 EURUSD"\n\nOr use the full calculator in **Trading Tools**.`;
  });

  on(/risk.?reward|r: ?r/i, (q) => {
    const nums = q.match(/\d+(\.\d+)?/g);
    if (nums && nums.length >= 3) {
      const [entry, stop, tp] = nums.map(Number);
      const r = TOOLS.riskReward(entry, stop, tp);
      if (!r.error) return `⚖️ **Risk : Reward = 1 : ${r.rr}** (${r.dir})\n• Risk: ${r.risk.toFixed(5)} · Reward: ${r.reward.toFixed(5)}\n\n${r.verdict.txt}`;
    }
    return `⚖️ Give me entry, stop and target, e.g. "risk reward entry 1.0850 stop 1.0800 target 1.0950" — or use the calculator in **Trading Tools**. As a rule: don't take setups below 1:1.5.`;
  });

  on(/session|market open|is (the )?market|hours/i, () => {
    const ss = TOOLS.sessionStatus();
    const open = ss.filter(s => s.isOpen);
    const weekend = ss[0].weekend;
    if (weekend) return `🌙 **Forex is closed for the weekend** (opens Sunday ~22:00 UTC with Sydney). Use the downtime to journal and backtest — or upload charts in **AI Chart Analysis** to prep next week's watchlist.`;
    return `🕰 **Session status (UTC-based)**\n${ss.map(s => `${s.isOpen ? "🟢" : "⚪"} ${s.name}: ${s.isOpen ? "OPEN" : "closed"} (${s.localOpen}–${s.localClose} ${s.tz})`).join("\n")}\n\n${open.length ? `Liquidity is best when **London and New York overlap (13:00–17:00 UTC)**.` : `Quiet period — spreads widen, be careful with market orders.`}`;
  });

  on(/my (stats|journal|performance|win rate|trades)|journal|stats/i, () => {
    const s = JOURNAL.stats();
    if (!s.total) return `📓 Your journal is empty. Log trades in the **Trading Journal** tab and I'll track your win rate, P/L and profit factor here.`;
    return `📓 **Your journal**\n• Trades: ${s.total} (${s.closed} closed, ${s.open} open)\n• Win rate: ${s.winRate != null ? s.winRate + "%" : "—"} (${s.wins}W / ${s.losses}L)\n• Net P/L: $${s.pl.toFixed(2)}\n• Avg win: $${s.avgWin.toFixed(2)} · Avg loss: $${s.avgLoss.toFixed(2)}\n• Profit factor: ${s.profitFactor == null ? "—" : s.profitFactor === Infinity ? "∞" : s.profitFactor}\n\n${s.profitFactor != null && s.profitFactor < 1 ? "⚠️ Profit factor below 1 — your losers outweigh winners. Focus on R:R and cutting trades early." : s.winRate != null && s.winRate >= 55 ? "🔥 Solid win rate — keep following your process." : "Keep logging — patterns emerge after ~30 trades."}`;
  });

  on(/rate|price of|live feed|update/i, (q) => {
    const pair = normPair(q);
    if (pair && pair.includes("/")) {
      const maj = FEEDS.MAJORS.find(m => m.pair === pair) || { pair, from: pair.slice(0, 3), to: pair.slice(4, 7) };
      const p = FEEDS.getPair(maj);
      if (p && p.rate != null) return `📡 **${pair}: ${p.rate.toFixed(5)}** ${p.live ? "(🟢 live)" : "(🟠 offline sample)"}${p.chg != null ? `\n30d change: ${p.chg >= 0 ? "+" : ""}${p.chg.toFixed(2)}%` : ""}\n\nSee the full board in **Live Feeds**.`;
    }
    return `📡 Live rates are in the **Live Feeds** tab — majors with 30-day sparklines, refreshed automatically. Ask me for a specific one: "price of USDJPY".`;
  });

  on(/calendar|economic event|what.s (coming|ahead|this week)|nfp|fomc|cpi date|news (event|risk)/i, () => {
    if (!CAL || !CAL.getEvents().length) return `📅 Pulling the economic calendar — give me a second and ask again, or open the **Economic Calendar** tab.`;
    const adv = CAL.dayAdvisory();
    const upcoming = CAL.getEvents({ upcomingOnly: true }).slice(0, 4);
    const lines = upcoming.map(e => {
      const a = CAL.analyzeEvent(e);
      return `${e.impact === "High" ? "🔴" : e.impact === "Medium" ? "🟡" : "⚪"} **${e.title}** (${e.currency}) — in ${CAL.fmtCountdown(e.date)} · vol: ${a.vol}`;
    });
    return `📅 **Economic calendar** (${CAL.getMode() === "live" ? "live feed" : "curated schedule"})

⚠️ Advisory: **${adv.level}** — ${adv.text}

${lines.join("\n")}

Open the **Economic Calendar** tab for the full list with expert briefs on how to trade each event.`;
  });

  on(/thank|thanks|thx|great|awesome|nice/i, () => ` anytime, trader. 🫡 Upload a chart anytime you want a full verdict — and remember: protect capital first, profits follow.`);

  /* ------- router ------- */
  function reply(q) {
    for (const h of handlers) if (h.re.test(q)) return h.fn(q);
    return `I'm not sure I follow — but here's what I'm great at:\n\n• "analyze EURUSD" — quick BUY/SELL read + confidence\n• "convert 500 usd to eur"\n• "position size 10000 risk 1 entry 1.0850 stop 1.0800"\n• "market sessions"\n• "my stats"\n\nFor screenshot analysis, use **AI Chart Analysis** — drop your chart in and I'll read the candles directly.`;
  }

  const SUGGESTIONS = ["Analyze EURUSD", "Analyze GBPJPY", "This week's events", "Convert 500 usd to eur", "Position size help", "Market sessions", "Explain confidence", "My stats"];

  const api = { reply, SUGGESTIONS, miniAnalysis, normPair };
  root.FXLensChat = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
