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

  /* ---- outcome tracking: mark what actually happened to each BUY/SELL call so the
   * live record can be scored against the backtest promise (same claim-relative rule
   * as the delivery gate). TP first = +1R by the plan's own definition; stop = -1R;
   * flat = 0R; manual exits are scored from entry/stop/exit prices when available. ---- */
  const OUTCOMES = { tp: "TP first", sl: "Stopped out", flat: "Closed flat", manual: "Manual exit" };
  function num(v) { const n = parseFloat(v); return isFinite(n) ? n : null; }
  function bandOf(conf) { const c = Number(conf); return c >= 70 ? "70%+" : c >= 60 ? "60\u201369%" : "50\u201359%"; }
  function rMultipleFor(rec, outcome, exitPrice) {
    if (!rec || rec.action === "HOLD") return null;
    if (outcome === "tp") return 1;
    if (outcome === "sl") return -1;
    if (outcome === "flat") return 0;
    if (outcome === "manual") {
      const entry = num(rec.entry), stop = num(rec.stop), exit = num(exitPrice);
      if (entry == null || stop == null || exit == null) return null;
      const risk = Math.abs(entry - stop);
      if (risk <= 0) return null;
      const dir = rec.action === "BUY" ? 1 : -1;
      return Math.round((exit - entry) * dir / risk * 100) / 100;
    }
    return null;
  }
  function resolveOutcome(ts, outcome, exitPrice, opts) {
    const log = loadSigLog();
    const rec = log.find(r => r.ts === Number(ts));
    if (!rec) return null;
    rec.outcome = outcome;
    rec.outcomeTs = Date.now();
    rec.rMultiple = rMultipleFor(rec, outcome, exitPrice);
    const xp = num(exitPrice);
    if (xp != null) rec.exitPrice = xp;
    if (opts && opts.auto) { rec.auto = true; rec.autoNote = String(opts.note || "auto-resolved from daily closes"); }
    saveSigLog(log);
    return rec;
  }
  function clearOutcome(ts) {
    const log = loadSigLog();
    const rec = log.find(r => r.ts === Number(ts));
    if (rec) { delete rec.outcome; delete rec.outcomeTs; delete rec.rMultiple; delete rec.exitPrice; saveSigLog(log); }
    return rec;
  }
  /* Auto-resolution scanner: walk daily closes chronologically and report the
   * first plan level a close crossed. Uses close-only data (Frankfurter), so a
   * close beyond a level means the level was crossed that day. Returns null
   * when the plan is invalid (inverted/zero risk or reward — never auto-mark
   * those), when there is no data, or when no level is ever hit. */
  function scanOutcomeBars(dates, closes, plan) {
    if (!Array.isArray(closes) || !closes.length) return null;
    const entry = num(plan && plan.entry), stop = num(plan && plan.stop), tp = num(plan && (plan.tp1 != null ? plan.tp1 : plan.tp));
    if (entry == null || stop == null || tp == null) return null;
    const long = !(plan.long === false || plan.long === "SELL");
    const risk = long ? entry - stop : stop - entry;
    const reward = long ? tp - entry : entry - tp;
    if (risk <= 0 || reward <= 0) return null;
    for (let i = 0; i < closes.length; i++) {
      const c = num(closes[i]);
      if (c == null) continue;
      const stopped = long ? c <= stop : c >= stop;
      const target = long ? c >= tp : c <= tp;
      if (stopped) return { kind: "sl", exitPrice: c, date: dates && dates[i] ? dates[i] : null };
      if (target) return { kind: "tp", exitPrice: c, date: dates && dates[i] ? dates[i] : null };
    }
    return null;
  }

  const BANDS = ["70%+", "60\u201369%", "50\u201359%"];
  function outcomeStats(log) {
    const src = log || loadSigLog();
    const rows = src.filter(r => r && r.action !== "HOLD" && r.outcome);
    const rated = rows.filter(r => typeof r.rMultiple === "number");
    const wins = rated.filter(r => r.rMultiple > 0).length;
    const losses = rated.filter(r => r.rMultiple < 0).length;
    const rSum = rated.reduce((a, r) => a + r.rMultiple, 0);
    const bands = BANDS.map(name => {
      const br = rated.filter(r => bandOf(r.conf) === name);
      const bw = br.filter(r => r.rMultiple > 0).length;
      return { band: name, claimLo: name === "70%+" ? 70 : name === "60\u201369%" ? 60 : 50, n: br.length, delivered: bw, rate: br.length ? bw / br.length : null };
    });
    return {
      resolved: rows.length,
      rated: rated.length,
      unrated: rows.length - rated.length,
      wins, losses, flats: rated.length - wins - losses,
      winRate: rated.length ? wins / rated.length : null,
      avgR: rated.length ? Math.round(rSum / rated.length * 100) / 100 : null,
      rSum: Math.round(rSum * 100) / 100,
      open: src.filter(r => r && r.action !== "HOLD" && !r.outcome).length,
      bands
    };
  }

  const api = { load, save, addTrade, removeTrade, clear, stats, signalUsage, consumeSignal, addSignalRecord, signalLog, updateSignal, removeSignal, clearSignals, OUTCOMES, bandOf, rMultipleFor, resolveOutcome, clearOutcome, outcomeStats, scanOutcomeBars };
  root.FXLensJournal = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
