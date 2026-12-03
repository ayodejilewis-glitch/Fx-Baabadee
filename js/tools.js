/* Imperium-FX — Trading Tools: position sizing, P/L, R:R, converter, sessions */
(function (root) {
  "use strict";

  const FEEDS = root.FXLensFeeds;

  /* ---------- position size ---------- */
  function positionSize(balance, riskPct, entry, stop, pair) {
    if (!(balance > 0) || !(riskPct > 0) || entry == null || stop == null || entry === stop) return { error: "Please fill balance, risk %, and different entry/stop prices." };
    const riskAmount = balance * riskPct / 100;
    const pipDec = FEEDS.pipSize(pair);
    const pip = Math.pow(10, -pipDec);
    const stopPips = Math.abs(entry - stop) / pip;
    if (stopPips < 1) return { error: "Stop loss is less than 1 pip away — check your prices." };
    // pip value per 1 lot in quote currency
    const base = pair.replace("/", "").slice(0, 3);
    const quote = pair.replace("/", "").slice(3, 6);
    let pipValQuote = 100000 * pip; // default
    if (quote === "JPY") pipValQuote = 100000 * 0.01;
    let pipValUsd = pipValQuote;
    const latest = FEEDS.getLatest();
    if (latest && quote !== "USD") {
      const qPerUsd = latest.rates[quote];
      if (qPerUsd) pipValUsd = pipValQuote / qPerUsd;
    }
    let lots = riskAmount / (stopPips * pipValUsd);
    lots = Math.floor(lots * 100) / 100;
    const units = lots * 100000;
    return {
      riskAmount, stopPips: Math.round(stopPips * 10) / 10, pipValUsd, lots,
      units, microLots: Math.round(lots * 100),
      ok: lots >= 0.01, note: lots < 0.01 ? "Risk is too small for this stop — minimum trade size is 0.01 lots. Consider a tighter stop or higher risk %." : null
    };
  }

  /* ---------- profit / loss ---------- */
  function profitLoss(pair, dir, entry, exit, lots) {
    if (entry == null || exit == null || !(lots > 0)) return { error: "Fill entry, exit and lot size." };
    const pipDec = FEEDS.pipSize(pair);
    const pip = Math.pow(10, -pipDec);
    const diff = dir === "BUY" ? exit - entry : entry - exit;
    const pips = diff / pip;
    const quote = pair.replace("/", "").slice(3, 6);
    let pipValQuote = 100000 * (quote === "JPY" ? 0.01 : pip);
    let pipValUsd = pipValQuote;
    const latest = FEEDS.getLatest();
    if (latest && quote !== "USD") { const qPerUsd = latest.rates[quote]; if (qPerUsd) pipValUsd = pipValQuote / qPerUsd; }
    const pnl = pips * pipValUsd * lots;
    return { pips: Math.round(pips * 10) / 10, pnl, win: pnl >= 0 };
  }

  /* ---------- risk / reward ---------- */
  function riskReward(entry, stop, tp) {
    if (entry == null || stop == null || tp == null || entry === stop) return { error: "Fill entry, stop and take-profit (entry ≠ stop)." };
    const risk = Math.abs(entry - stop), reward = Math.abs(tp - entry);
    const rr = risk === 0 ? 0 : reward / risk;
    const dir = tp > entry ? "long" : "short";
    const verdict = rr >= 2 ? { txt: "Excellent R:R — professional setups target ≥ 2.", cls: "good" }
      : rr >= 1.5 ? { txt: "Decent R:R — acceptable with a high win rate.", cls: "ok" }
      : rr >= 1 ? { txt: "Marginal R:R — you need to win >50% of these to profit.", cls: "warn" }
      : { txt: "Poor R:R — losses will outweigh wins. Reconsider this setup.", cls: "bad" };
    return { risk, reward, rr: Math.round(rr * 100) / 100, dir, verdict };
  }

  /* ---------- market sessions ---------- */
  const SESSIONS = [
    { name: "Sydney", open: 22, close: 7, tz: "UTC+10/+11" },
    { name: "Tokyo", open: 0, close: 9, tz: "UTC+9" },
    { name: "London", open: 8, close: 17, tz: "UTC+0/+1" },
    { name: "New York", open: 13, close: 22, tz: "UTC-5/-4" }
  ];

  function sessionStatus() {
    const now = new Date();
    const utcH = now.getUTCHours() + now.getUTCMinutes() / 60;
    const day = now.getUTCDay();
    const weekend = day === 6 || (day === 0 && utcH < 22) || (day === 5 && utcH >= 22);
    return SESSIONS.map(s => {
      const openH = s.open, closeH = s.close;
      let isOpen, progress, localOpen, localClose;
      if (openH < closeH) { isOpen = utcH >= openH && utcH < closeH; progress = (utcH - openH) / (closeH - openH); }
      else { isOpen = utcH >= openH || utcH < closeH; const len = 24 - openH + closeH; const t = utcH >= openH ? utcH - openH : utcH + 24 - openH; progress = t / len; }
      localOpen = String(openH).padStart(2, "0") + ":00";
      localClose = String(closeH).padStart(2, "0") + ":00";
      return { name: s.name, tz: s.tz, localOpen, localClose, isOpen: isOpen && !weekend, progress: Math.max(0, Math.min(1, progress)), weekend };
    });
  }

  const api = { positionSize, profitLoss, riskReward, sessionStatus, SESSIONS };
  root.FXLensTools = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
