/* Imperium-FX — Trading Journal (localStorage-backed) + dashboard stats */
(function (root) {
  "use strict";

  const KEY = "fxlens_journal_v1";
  const SIG_KEY = "fxlens_signals_v1";

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; }
  }
  function save(trades) { localStorage.setItem(KEY, JSON.stringify(trades)); }

  function addTrade(t) {
    const trades = load();
    t.id = Date.now();
    t.date = new Date().toISOString();
    trades.unshift(t);
    save(trades);
    return t;
  }

  function removeTrade(id) { save(load().filter(t => t.id !== id)); }
  function clear() { save([]); }

  function stats(trades) {
    trades = trades || load();
    const closed = trades.filter(t => t.pnl != null && !isNaN(t.pnl));
    const wins = closed.filter(t => t.pnl > 0);
    const losses = closed.filter(t => t.pnl <= 0);
    const pl = closed.reduce((a, t) => a + Number(t.pnl), 0);
    const grossWin = wins.reduce((a, t) => a + Number(t.pnl), 0);
    const grossLoss = Math.abs(losses.reduce((a, t) => a + Number(t.pnl), 0));
    return {
      total: trades.length,
      open: trades.filter(t => t.pnl == null || isNaN(t.pnl)).length,
      closed: closed.length,
      wins: wins.length,
      losses: losses.length,
      winRate: closed.length ? Math.round(wins.length / closed.length * 100) : null,
      pl,
      avgWin: wins.length ? grossWin / wins.length : 0,
      avgLoss: losses.length ? grossLoss / losses.length : 0,
      profitFactor: grossLoss > 0 ? Math.round(grossWin / grossLoss * 100) / 100 : (grossWin > 0 ? Infinity : null)
    };
  }

  /* ---- signal usage (unlimited reviews; count kept for stats) ---- */
  function loadSignals() {
    try { return JSON.parse(localStorage.getItem(SIG_KEY)) || { count: 0, day: "" }; } catch (e) { return { count: 0, day: "" }; }
  }
  function signalUsage() {
    const today = new Date().toISOString().slice(0, 10);
    const s = loadSignals();
    return { count: s.day === today ? s.count : 0, unlimited: true };
  }
  function consumeSignal() {
    const today = new Date().toISOString().slice(0, 10);
    const s = loadSignals();
    if (s.day !== today) { s.day = today; s.count = 0; }
    s.count++;
    localStorage.setItem(SIG_KEY, JSON.stringify(s));
    return s;
  }
  const SIGLOG_KEY = "fxlens_signal_log_v1";
  function loadSigLog() {
    try { return JSON.parse(localStorage.getItem(SIGLOG_KEY)) || []; } catch (e) { return []; }
  }
  function saveSigLog(log) { localStorage.setItem(SIGLOG_KEY, JSON.stringify(log.slice(0, 50))); }
  function addSignalRecord(rec) {
    const log = loadSigLog();
    log.unshift(rec);
    saveSigLog(log);
    return log;
  }
  function signalLog() { return loadSigLog(); }
  /* Merge a patch (e.g. the AI-ensemble status) into one stored signal. */
  function updateSignal(ts, patch) {
    const log = loadSigLog();
    const rec = log.find(r => r.ts === Number(ts));
    if (rec) { Object.assign(rec, patch); saveSigLog(log); }
    return log;
  }
  function removeSignal(ts) { saveSigLog(loadSigLog().filter(r => r.ts !== Number(ts))); }
  function clearSignals() { saveSigLog([]); }

  const api = { load, save, addTrade, removeTrade, clear, stats, signalUsage, consumeSignal, addSignalRecord, signalLog, updateSignal, removeSignal, clearSignals };
  root.FXLensJournal = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
