/* Imperium-FX — App shell: navigation, views, rendering, events */
(function () {
  "use strict";

  const $ = id => document.getElementById(id);
  const A = window.FXLensAnalyzer, F = window.FXLensFeeds, T = window.FXLensTools, J = window.FXLensJournal, C = window.FXLensChat, V = window.FXLensVision;

  const TITLES = {
    dashboard: ["Dashboard", "Your trading command center"],
    analyze: ["AI Chart Analysis", "Upload a chart → get an expert BUY / SELL / HOLD verdict with confidence"],
    feeds: ["Live Feeds", "Real-time reference rates for the majors and crosses"],
    chat: ["AI Assistant", "Chat with Imperium AI — analysis, conversions, calculations"],
    tools: ["Trading Tools", "Position sizing, P/L, risk:reward, converter and sessions"],
    calendar: ["Economic Calendar", "Upcoming releases with expert analysis and a 24h risk advisory"],
    backtest: ["Backtest Lab", "How often is Imperium right? Measured on real history, not promised"],
    journal: ["Trading Journal", "Track every trade — your edge is in the data"]
  };

  /* Escape untrusted text (user input, third-party feeds) before it touches innerHTML. */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function toast(msg, ms) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms || 3200);
  }

  /* ---------------- navigation ---------------- */
  let currentView = "dashboard";
  function goto(view) {
    if (!TITLES[view]) return;
    currentView = view;
    document.querySelectorAll(".view").forEach(v => v.classList.add("hidden"));
    $("view-" + view).classList.remove("hidden");
    document.querySelectorAll(".nav-link").forEach(l => l.classList.toggle("active", l.dataset.view === view));
    $("viewTitle").textContent = TITLES[view][0];
    $("viewSubtitle").textContent = TITLES[view][1];
    $("sidebar").classList.remove("open");
    if (view === "dashboard") renderDashboard();
    if (view === "feeds") renderFeeds();
    if (view === "journal") renderJournal();
    if (view === "tools") renderSessions();
    if (view === "calendar") renderCalendar();
  }
  document.querySelectorAll(".nav-link").forEach(l => l.addEventListener("click", () => goto(l.dataset.view)));
  document.addEventListener("click", e => { const b = e.target.closest("[data-goto]"); if (b) goto(b.dataset.goto); });
  $("burger").addEventListener("click", () => $("sidebar").classList.toggle("open"));

  $("recentSignals").addEventListener("click", e => {
    const res = e.target.closest("[data-resolve]");
    if (res) {
      const kind = res.dataset.resolve;
      let exitPrice = null;
      if (kind === "manual") {
        exitPrice = prompt("Exit price (leave blank to cancel):");
        if (exitPrice == null || String(exitPrice).trim() === "") return;
      }
      const rec = J.resolveOutcome(res.dataset.ts, kind, exitPrice);
      if (rec) { renderDashboard(); toast("Outcome recorded \u2713 \u2014 the Journal scorecard updates as outcomes accumulate"); }
      return;
    }
    const del = e.target.closest("[data-del-signal]");
    if (del) { J.removeSignal(del.dataset.delSignal); renderDashboard(); toast("Signal removed from history"); return; }
    if (e.target.closest("#btnAllSignals")) { sigShowAll = !sigShowAll; renderDashboard(); return; }
    const rev = e.target.closest("tr[data-review]");
    if (rev) {
      const det = e.currentTarget.querySelector('tr[data-detail="' + rev.dataset.review + '"]');
      if (det) det.classList.toggle("hidden");
      return;
    }
    if (e.target.closest("#btnClearSignals")) {
      if (confirm("Remove ALL signals from the history? This cannot be undone.")) { J.clearSignals(); renderDashboard(); toast("Signal history cleared"); }
    }
  });

  /* ---------------- global search ---------------- */
  const SEARCH_ITEMS = [
    { k: "pair", label: "EUR/USD", go: "feeds" }, { k: "pair", label: "GBP/USD", go: "feeds" },
    { k: "pair", label: "USD/JPY", go: "feeds" }, { k: "pair", label: "USD/CHF", go: "feeds" },
    { k: "pair", label: "AUD/USD", go: "feeds" }, { k: "pair", label: "NZD/USD", go: "feeds" },
    { k: "pair", label: "USD/CAD", go: "feeds" }, { k: "pair", label: "EUR/GBP", go: "feeds" },
    { k: "pair", label: "EUR/JPY", go: "feeds" }, { k: "pair", label: "GBP/JPY", go: "feeds" },
    { k: "view", label: "AI Chart Analysis", go: "analyze" }, { k: "view", label: "Live Feeds", go: "feeds" },
    { k: "view", label: "AI Assistant (chat)", go: "chat" }, { k: "view", label: "Trading Tools", go: "tools" },
    { k: "view", label: "Backtest Lab", go: "backtest" },
    { k: "view", label: "Trading Journal", go: "journal" },
    { k: "tool", label: "Position Size Calculator", go: "tools" }, { k: "tool", label: "Pip Value & P/L", go: "tools" },
    { k: "tool", label: "Risk : Reward", go: "tools" }, { k: "tool", label: "Currency Converter", go: "tools" },
    { k: "tool", label: "Market Sessions", go: "tools" },
    { k: "view", label: "Economic Calendar", go: "calendar" }
  ];
  $("globalSearch").addEventListener("input", e => {
    const q = e.target.value.trim().toLowerCase();
    const box = $("searchResults");
    if (!q) { box.style.display = "none"; return; }
    const hits = SEARCH_ITEMS.filter(i => i.label.toLowerCase().includes(q.replace(/[^a-z]/g, "")) || i.k.startsWith(q)).slice(0, 8);
    box.innerHTML = hits.length ? hits.map(h => `<div class="sr" data-go="${h.go}" data-label="${h.label}">${h.label}<span class="k">${h.k}</span></div>`).join("") : `<div class="sr">No match — try “analyze” or a pair like EURUSD<span class="k">hint</span></div>`;
    box.style.display = "block";
    box.querySelectorAll(".sr[data-go]").forEach(el => el.addEventListener("mousedown", ev => {
      ev.preventDefault();
      goto(el.dataset.go);
      const q2 = el.dataset.label.toLowerCase();
      if (currentView === "chat" && q2.includes("/")) { $("chatInput").value = "analyze " + el.dataset.label.replace("/", ""); sendChat(); }
      $("globalSearch").value = ""; box.style.display = "none";
    }));
  });
  document.addEventListener("click", e => { if (!e.target.closest(".search-wrap")) $("searchResults").style.display = "none"; });

  /* ---------------- dashboard ---------------- */
  function fmtMoney(v) { return (v < 0 ? "-$" : "$") + Math.abs(v).toFixed(2); }

  const TF_HINTS = {
    "": "No timeframe selected — analysis uses a neutral intraday-swing profile.",
    "1m": "1m · Scalping — exits within the hour. Noisiest data: confidence is penalized; demand strong confirmation.",
    "5m": "5m · Scalp/day trade — holds 30 min–3 h. Tight stops, quick partials.",
    "10m": "10m · Intraday scalp — holds 1–6 h. Filters 1m/5m noise while staying nimble.",
    "15m": "15m · Intraday — holds 2–12 h. Balanced noise; watch session opens.",
    "30m": "30m · Intraday swing — holds 4–24 h. Session timing still matters.",
    "1h": "1h · Intraday swing — holds 8–48 h. The workhorse timeframe for swing entries.",
    "4hrs": "4hrs · Swing — holds 1–5 days. Cleaner structure, wider stops.",
    "1D": "1D · Swing/position — holds 3–15 days. Daily closes confirm; most reliable signals.",
    "1W": "1W · Position — holds 2–10 weeks. Highest signal-to-noise; widest stops and targets.",
    "1M": "1M · Long-term position — holds 1–6 months. Macro-level structure; ignore intraday noise entirely."
  };

  let sigShowAll = false;

  /* Live price for AI-plan distance checks: the live rate when available,
   * falling back to the analysis-time price read from the chart (offline). */
  function aiLivePriceOf(meta) {
    try {
      const key = String((meta && (meta.pair || meta.assumedPairKey)) || "").toUpperCase().replace("/", "");
      const m = F.MAJORS && F.MAJORS.find(x => x.pair === key || x.pair.replace("/", "") === key);
      const q = m && F.getPair(m);
      if (q && q.rate) return Number(q.rate);
    } catch (e) { /* fall through to analysis-time price */ }
    return meta && meta.currentPrice != null ? Number(meta.currentPrice) : null;
  }
  /* The ai-patch stored with a signal record, with the entry type made
   * consistent: a "market" label whose entry sits far from live is stored as
   * pullback-limit (a market order can never fill 180 pips away). */
  function aiSignalPatch(v, meta) {
    const AV = window.FXLensAIVision;
    const pk = (meta && (meta.pair || meta.assumedPairKey)) || "";
    const live = aiLivePriceOf(meta);
    const dist = live != null && v.entry != null ? planDistPips(live, v.entry, pk) : null;
    const et = AV && AV.effectiveEntryType ? AV.effectiveEntryType(v.entryType, dist) : v.entryType;
    return { action: v.action, confidence: v.confidence, status: v.status && v.status.status, entry: v.entry, entryType: et, entryReason: v.entryReason, stopLoss: v.stopLoss, takeProfit: v.takeProfit };
  }

  function sigDetailHTML(r) {
    const actCls = r.action === "BUY" ? "chg-pos" : r.action === "SELL" ? "chg-neg" : "";
    const hasPlan = r.action !== "HOLD" && (r.entry != null && r.entry !== "—");
    const lv = (k, v) => `<div class="sig-lv"><span>${k}</span><b>${v}</b></div>`;
    const levels = hasPlan
      ? lv("Entry price", esc(r.entry) + (r.anchored ? " <i class=\"muted\">live-anchored</i>" : r.canMap ? " <i class=\"muted\">chart high/low</i>" : "")) +
        lv("Stop loss", esc(r.stop) || "—") + lv("Take profit 1", esc(r.tp1) || "—") + lv("Additional TP", esc(r.tp2) || "—")
      : r.action === "HOLD"
        ? lv("Entry reference", esc(r.entry) || "—") + lv("Stop / Targets", "set once a BUY/SELL confirms")
        : "";
    const metaBits = [
      esc(r.action) + " · " + esc(r.conf) + "% confidence",
      r.rr ? "R:R 1:" + esc(r.rr) : "",
      r.quality != null ? esc(r.quality) + "% data quality" : "",
      r.mode === "line" ? "line chart" : r.mode === "candle" ? "candlestick chart" : "",
      r.timeframe ? esc(r.timeframe) : "",
      esc(r.pair) || ""
    ].filter(Boolean).join(" · ");
    const aiBit = r.ai && r.ai.action
      ? `<div class="sig-lv"><span>🤝 AI ensemble (vision)</span><b>${esc(r.ai.action)} ${r.ai.confidence != null ? "· " + esc(r.ai.confidence) + "%" : ""} · ${r.ai.status === "agree" ? "🤝 agreed" : r.ai.status === "dissent" ? "⚔️ dissented" : r.ai.status === "partial" ? "➖ partial" : esc(String(r.ai.status || ""))} <i class="muted">unmeasured opinion</i></b></div>` +
      (r.ai.entry != null || r.ai.stopLoss != null || r.ai.takeProfit != null
        ? `<div class="muted small">📌 AI plan${r.ai.entryType === "pullback-limit" ? " (pullback limit)" : r.ai.entryType === "market" ? " (market)" : ""} (approx, from chart): entry ${esc(String(r.ai.entry ?? "—"))} · stop ${esc(String(r.ai.stopLoss ?? "—"))} · target ${esc(String(r.ai.takeProfit ?? "—"))}</div>`
          + (() => {
            if (r.action === "HOLD") return "";
            const ds = [["entry", planDistPips(r.entry, r.ai.entry, r.pair)], ["stop", planDistPips(r.stop, r.ai.stopLoss, r.pair)], ["target", planDistPips(r.tp1, r.ai.takeProfit, r.pair)]].filter(x => x[1] != null);
            if (!ds.length) return "";
            const avg = ds.reduce((s, x) => s + x[1], 0) / ds.length;
            return `<div class="muted small">⚖️ Plan distance (Imperium vs AI): ${ds.map(x => `${x[0]} ${x[1].toFixed(1)} pips`).join(" · ")} · avg <b>${avg.toFixed(1)} pips</b></div>`;
          })()
        : "")
      : "";
    /* outcome tracking: mark what happened so the live scorecard can measure the promise */
    const OUT_LBL = { tp: "\ud83c\udfaf TP first", sl: "\ud83d\uded1 Stopped out", flat: "\u2796 Closed flat", manual: "\u270d\ufe0f Manual exit" };
    const outcomeBit = r.action !== "HOLD"
      ? (r.outcome
          ? `<div class="sig-levels"><div class="sig-lv"><span>Outcome</span><b>${r.auto ? "🤖 " : ""}${esc(OUT_LBL[r.outcome] || esc(String(r.outcome)))}${typeof r.rMultiple === "number" ? ` \u00b7 ${r.rMultiple > 0 ? "+" : ""}${r.rMultiple}R` : ""}</b></div></div>`
            : "") +
        `<div class="sig-outcome muted small">Track the outcome \u2014 this builds Imperium's live measured record: ` +
        ["tp", "sl", "flat", "manual"].map(o => `<button class="btn btn-sm sig-resolve" data-resolve="${o}" data-ts="${r.ts}" title="Mark what actually happened">${OUT_LBL[o]}</button>`).join(" ") +
        `</div>`
      : "";
    return `<div class="sig-detail-head"><span class="${actCls}"><b>${esc(r.action)}</b></span><span class="muted">${metaBits}</span></div>` +
      (levels ? `<div class="sig-levels">${levels}</div>` : "") +
      outcomeBit +
      (r.structure ? `<div class="sig-lv sig-struct"><span>Market structure</span><b>${esc(String(r.structure).replace("-", " ").toUpperCase())}</b></div>` : "") +
      aiBit +
      (r.narrative ? `<div class="sig-narrative">${esc(r.narrative)}</div>` : `<div class="muted small">Full analysis text was not stored for this older record — re-analyze to snapshot it.</div>`);
  }

  /* ---- 🎯 gate report: every pair x confidence band, colored by whether the band beats its own measured claim ---- */
  const GATE_CLAIM = { "50–59%": 50, "60–69%": 60, "70%+": 70 };
  let gateReportSeq = 0;

  function renderGateReport() {
    const el = $("gateReport");
    if (!el || !BT || !F || !F.MAJORS) return;
    const seq = ++gateReportSeq;
    const pairs = F.MAJORS;
    el.innerHTML = `<div class="muted small">🎯 Measuring the full deep history (since 1999, ~7,150 daily bars per pair) for ${pairs.length} pairs — same engine as the Backtest Lab (cached 24h)…</div>`;
    const jobs = pairs.map(m => pairCalibration(m.pair).then(cal => ({ pair: m.pair, cal })).catch(() => ({ pair: m.pair, cal: null })));
    Promise.all(jobs).then(rows => {
      if (seq !== gateReportSeq) return; // a newer render superseded this one
      // ---- daily snapshot: persist today's measured delivery so trends accrue across visits ----
      const today = new Date().toISOString().slice(0, 10);
      let hist = [];
      try { hist = JSON.parse(localStorage.getItem("fxlens_gate_history_v1") || "[]"); } catch (e) { hist = []; }
      const snapCells = {};
      rows.forEach(r => {
        const c = {};
        ["50–59%", "60–69%", "70%+"].forEach(band => {
          const b = r.cal && r.cal.bands ? r.cal.bands.find(x => x.band === band) : null;
          c[band] = [b && b.dirRate != null ? Math.round(b.dirRate * 1000) / 1000 : null, b ? b.n : 0];
        });
        snapCells[r.pair] = c;
      });
      if (BT.upsertDailySnapshot) hist = BT.upsertDailySnapshot(hist, today, snapCells);
      try { localStorage.setItem("fxlens_gate_history_v1", JSON.stringify(hist)); } catch (e) { /* storage full — trend tracking degrades silently */ }

      const LOOKBACK = 7;
      let passCount = 0;
      const trendUps = [];
      const body = rows.map(r => {
        const cells = ["50–59%", "60–69%", "70%+"].map(band => {
          const b = r.cal && r.cal.bands ? r.cal.bands.find(x => x.band === band) : null;
          const v = BT.deliveryVerdict(b ? b.dirRate : null, b ? b.n : 0, b && b.claimedLo != null ? b.claimedLo : GATE_CLAIM[band]);
          if (v === "pass") passCount++;
          const pct = b && b.dirRate != null ? Math.round(b.dirRate * 100) + "%" : "—";
          let deltaHTML = "";
          if (b && b.dirRate != null && BT.gateDelta) {
            const d = BT.gateDelta(hist, today, r.pair, band, LOOKBACK);
            if (d && typeof d.delta === "number") {
              const pts = Math.round(d.delta * 1000) / 10;
              if (pts >= 3) {
                deltaHTML = `<span class="gate-delta up">▲+${pts.toFixed(1)}</span>`;
                if (v !== "pass") trendUps.push({ pair: r.pair, band, pts });
              } else if (pts <= -3) {
                deltaHTML = `<span class="gate-delta down">▼${pts.toFixed(1)}</span>`;
              } else if (Math.abs(pts) >= 0.5) {
                deltaHTML = `<span class="gate-delta">·${pts > 0 ? "+" : ""}${pts.toFixed(1)}</span>`;
              }
            }
          }
          return `<td class="gate-cell gate-${v}">${pct}<span class="gate-n">n=${b ? b.n : 0}${deltaHTML ? " " : ""}${deltaHTML}</span></td>`;
        }).join("");
        return `<tr><td><b>${esc(r.pair)}</b></td>${cells}</tr>`;
      }).join("");
      // pass-count trend: how many band-pairs passed the gate ~7d ago vs now
      let pastPass = null;
      const pastSnap = hist.filter(h => h && h.date && h.date < today && h.date <= BT.shiftDate(today, LOOKBACK)).pop();
      if (pastSnap && pastSnap.cells) {
        pastPass = 0;
        Object.keys(pastSnap.cells).forEach(pk => {
          Object.keys(pastSnap.cells[pk] || {}).forEach(band => {
            const cell = pastSnap.cells[pk][band];
            if (BT.deliveryVerdict(cell && cell[0], cell && cell[1] ? cell[1] : 0, GATE_CLAIM[band]) === "pass") pastPass++;
          });
        });
      }
      const passTrendTxt = pastPass != null ? ` · bands passing ${LOOKBACK}d ago: <b>${pastPass}</b> → now: <b>${passCount}</b>` : "";
      /* pair-gate summary: which pairs clear the 50% coin-flip minimum overall */
      let pairPass = 0, weakest = null;
      rows.forEach(r => {
        const v = BT.pairGateVerdict ? BT.pairGateVerdict(r.cal ? r.cal.overall : null, r.cal ? r.cal.total : 0) : "unmeasured";
        if (v === "pass") pairPass++;
        if (v === "low" && r.cal && r.cal.overall != null && (!weakest || r.cal.overall < weakest.rate)) weakest = { pair: r.pair, rate: r.cal.overall };
      });
      const pairTxt = ` · <b>Pair gate:</b> <b>${pairPass}</b> of ${rows.length} pairs clear the 50% coin-flip minimum${weakest ? ` · weakest: ${esc(weakest.pair)} at <b>${Math.round(weakest.rate * 100)}%</b> (held by the pair gate)` : ""}`;
      trendUps.sort((a, b) => b.pts - a.pts);
      const trendTxt = trendUps.length ? `<div class="risk-note" style="margin-top:6px">📈 <b>Trending toward the gate (${LOOKBACK}d):</b> ${trendUps.slice(0, 4).map(t => `${esc(t.pair)} ${esc(t.band)} ▲+${t.pts.toFixed(1)} pts`).join(" · ")}${trendUps.length > 4 ? ` · +${trendUps.length - 4} more` : ""}</div>` : "";
      el.innerHTML = `<div class="table-wrap"><table class="table gate-table"><thead><tr><th>Pair</th><th>50–59%</th><th>60–69%</th><th>70%+</th></tr></thead><tbody>${body}</tbody></table></div>` +
        `<div class="muted small" style="margin-top:6px">Each cell: measured directional accuracy (price on the signaled side 10 days later) over that pair's full deep history — daily reference rates since 1999 (~7,150 bars). <b class="gate-pass-txt">Green</b> = the band beats its own claim (50–59% → ≥50%, 60–69% → ≥60%, 70%+ → ≥70%) with n≥20 · amber = within 5 points of its claim · red = below · grey = unmeasured (n&lt;20). <b>${passCount} of ${rows.length * 3}</b> band-pairs pass right now${passCount ? "" : " — with the gate on, signals resume automatically when a band's delivery rises above its claim"}.${pairTxt}</div>` +
        `<div class="muted small" style="margin-top:4px">📚 Daily snapshots: <b>${hist.length}</b> day${hist.length === 1 ? "" : "s"} recorded (capped at ${BT.GATE_HISTORY_CAP})${passTrendTxt}. Trend arrows appear after a few days of dashboard visits.</div>` + trendTxt;
    });
  }

  /* ---- outcome auto-resolution: walk live daily closes for every open plan
   * and mark TP-first / stopped-out automatically (user overrides still win).
   * Throttled to one pass per 6h; close-only data means a close beyond a level
   * is treated as that level having been crossed that day. ---- */
  const AUTO_KEY = "fxlens_autoresolve_v1";
  let autoResolveRunning = false;
  function autoResolveOutcomes() {
    if (autoResolveRunning || !BT || !BT.fetchSeries) return;
    const open = J.signalLog().filter(r => r && r.action !== "HOLD" && !r.outcome && r.entry != null && r.stop != null && r.pair);
    if (!open.length) return;
    let last = 0;
    try { last = Number(localStorage.getItem(AUTO_KEY) || 0); } catch (e) {}
    if (Date.now() - last < 6 * 3600e3) return;
    autoResolveRunning = true;
    const byPair = {};
    open.forEach(r => {
      const pk = String(r.pair).toUpperCase().replace("/", "");
      if (pk) (byPair[pk] = byPair[pk] || []).push(r);
    });
    let marked = 0;
    const jobs = Object.keys(byPair).map(pk => (async () => {
      const recs = byPair[pk];
      const oldest = Math.min.apply(null, recs.map(r => Number(r.ts) || Date.now()));
      const days = Math.min(3700, Math.max(40, Math.ceil((Date.now() - oldest) / 864e5) + 5));
      const s = await BT.fetchSeries(pk, days);
      if (!s || !Array.isArray(s.closes)) return;
      recs.forEach(r => {
        const entry = parseFloat(r.entry), stop = parseFloat(r.stop), tp = parseFloat(r.tp1);
        if (!isFinite(entry) || !isFinite(stop) || !isFinite(tp)) return;
        const sigDay = new Date(Number(r.ts)).toISOString().slice(0, 10);
        let start = s.dates.findIndex(d => d > sigDay);
        if (start < 0) return;
        const hit = J.scanOutcomeBars(s.dates.slice(start), s.closes.slice(start), { entry, stop, tp, long: r.action === "BUY" });
        if (!hit) return;
        const rec = J.resolveOutcome(r.ts, hit.kind, hit.exitPrice, { auto: true, note: "🤖 auto: daily close crossed the " + (hit.kind === "tp" ? "target" : "stop") + (hit.date ? " on " + hit.date : "") });
        if (rec) marked++;
      });
    })());
    Promise.allSettled(jobs).then(() => {
      try { localStorage.setItem(AUTO_KEY, String(Date.now())); } catch (e) {}
      autoResolveRunning = false;
      if (marked) { renderDashboard(); toast("🤖 Auto-resolved " + marked + " signal outcome" + (marked === 1 ? "" : "s") + " from live daily closes"); }
    });
  }

  function renderDashboard() {
    const s = J.stats();
    $("statSignals").textContent = J.signalLog().length;
    $("statWinRate").textContent = s.winRate != null ? s.winRate + "%" : "—";
    $("statWinSub").textContent = s.closed ? `${s.wins}W / ${s.losses}L across ${s.closed} closed trades` : "no decided trades yet";
    const plEl = $("statPL");
    plEl.textContent = fmtMoney(s.pl);
    plEl.parentElement.classList.toggle("pl-pos", s.pl > 0);
    plEl.parentElement.classList.toggle("pl-neg", s.pl < 0);
    $("statActive").textContent = s.open;

    const usage = J.signalUsage();
    $("planUsage").textContent = `Signals reviewed: ${usage.count} · ∞ unlimited`;
    $("planBar").style.width = "100%";

    const allLog = J.signalLog();
    const total = allLog.length;
    const log = sigShowAll ? allLog : allLog.slice(0, 6);
    const rs = $("recentSignals");
    if (log.length) {
      rs.className = "";
      rs.innerHTML = `<div class="sig-tools"><span class="muted small">${total} signal${total === 1 ? "" : "s"} recorded · ${sigShowAll ? "showing all" : "latest " + log.length + " shown"}</span><span class="sig-tools-btns"><button class="btn btn-sm sig-clear" id="btnAllSignals">${sigShowAll ? "📄 Show latest" : "📜 Show all"}</button><button class="btn btn-sm sig-clear" id="btnClearSignals">🗑 Clear all</button></span></div>` +
        `<div class="table-wrap"><table class="table"><thead><tr><th>When</th><th>Pair</th><th>Signal</th><th>Confidence</th><th>Score</th><th></th></tr></thead><tbody>` +
        log.map(r => `<tr class="sig-row" data-review="${r.ts}" title="Click to review the full past recommendation"><td class="muted">${new Date(r.ts).toLocaleString()}</td><td><b>${esc(r.pair) || "—"}</b></td><td class="${r.action === "BUY" ? "chg-pos" : r.action === "SELL" ? "chg-neg" : ""}">${esc(r.action)}</td><td>${esc(r.conf)}%</td><td>${r.score > 0 ? "+" : ""}${esc(r.score)}</td><td><button class="del-sig" data-del-signal="${r.ts}" title="Remove this signal">✕</button></td></tr>` +
          `<tr class="sig-detail hidden" data-detail="${r.ts}"><td colspan="6">${sigDetailHTML(r)}</td></tr>`).join("") +
        `</tbody></table></div>`;
    } else {
      rs.className = "empty-note";
      rs.innerHTML = `No signals yet — upload a chart in <b>AI Chart Analysis</b> to get your first BUY/SELL call with confidence.`;
    }
    renderSnapshot();
    renderGateReport();
    autoResolveOutcomes();
  }

  function sparkSVG(values, up) {
    if (!values || values.length < 2) return "";
    const w = 120, h = 26, mn = Math.min.apply(null, values), mx = Math.max.apply(null, values), rng = (mx - mn) || 1e-9;
    const pts = values.map((v, i) => `${(i / (values.length - 1) * w).toFixed(1)},${(h - (v - mn) / rng * (h - 4) - 2).toFixed(1)}`);
    const color = up ? "#22c55e" : "#ef4444";
    return `<svg class="pair-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline fill="none" stroke="${color}" stroke-width="1.8" points="${pts.join(" ")}"/></svg>`;
  }

  function renderSnapshot() {
    $("trendHeader").textContent = F.getRange() + "d trend";
    const rows = F.MAJORS.slice(0, 5).map(m => {
      const p = F.getPair(m);
      if (!p || p.rate == null) return "";
      return `<tr><td><b>${m.pair}</b></td><td>${p.rate.toFixed(p.pip || 4)}</td><td>${sparkSVG(p.spark, (p.chg || 0) >= 0)}</td></tr>`;
    }).join("");
    $("snapshotTable").querySelector("tbody").innerHTML = rows || `<tr><td colspan="3" class="muted">Loading live rates…</td></tr>`;
    const l = F.getLatest();
    if (l) $("snapUpdated").textContent = (l.live ? "🟢 live · " : "🟠 offline sample · ") + new Date(l.ts).toLocaleTimeString() + (F.fxMarketOpen() ? "" : " · 🔒 FX closed");
  }

  /* ---------------- feeds ---------------- */
  function renderFeeds() {
    const open = F.fxMarketOpen();
    const banner = $("fxStatusBanner");
    if (banner) {
      if (!open) {
        banner.className = "fx-banner closed";
        banner.innerHTML = `🔒 <b>FX market closed</b> — weekend. The pairs board is frozen at the last reference rates; nothing is ticking in the real market. FX trading resumes ${F.fxReopenLabel()}. Crypto below trades 24/7.`;
      } else { banner.className = "fx-banner hidden"; banner.innerHTML = ""; }
    }
    const simOn = F.simActive() && open;
    const grid = $("pairGrid");
    grid.innerHTML = F.MAJORS.map(m => {
      const p = F.getPair(m);
      if (!p || p.rate == null) return "";
      const up = (p.chg || 0) >= 0;
      const dir = simOn ? F.tickDirection(m.pair) : 0;
      const tickCls = dir > 0 ? "tick-up" : dir < 0 ? "tick-down" : "";
      const srcLabel = p.live ? (simOn ? "🟢 live · intraday ticks" : open ? "🟢 live" : "🔒 market closed · last reference") : "🟠 offline sample";
      return `<div class="pair-card">
        <div class="pair-top"><span class="pair-name">${m.pair}</span><span class="pair-chg ${up ? "pair-up" : "pair-down"}">${p.chg == null ? "" : (up ? "▲ +" : "▼ ") + p.chg.toFixed(2) + "%"}</span></div>
        <div class="pair-rate ${tickCls}">${p.rate.toFixed(m.pip)}</div>
        ${sparkSVG(p.spark, up)}
        <div class="small muted">${srcLabel} · <a href="#" class="chatlink" data-pair="${m.pair}">ask AI</a></div>
      </div>`;
    }).join("");
    grid.querySelectorAll(".chatlink").forEach(a => a.addEventListener("click", e => {
      e.preventDefault();
      goto("chat");
      $("chatInput").value = "analyze " + a.dataset.pair.replace("/", "");
      sendChat();
    }));

    const rd = F.getRange();
    $("chgHeader").textContent = rd + "d change";
    $("sparkHeader").textContent = rd + "d chart";

    const body = $("rateBoard").querySelector("tbody");
    body.innerHTML = F.MAJORS.map(m => {
      const p = F.getPair(m);
      if (!p || p.rate == null) return "";
      const up = (p.chg || 0) >= 0;
      return `<tr><td><b>${m.pair}</b></td><td>${p.rate.toFixed(m.pip)}</td><td class="${up ? "chg-pos" : "chg-neg"}">${p.chg == null ? "—" : (up ? "+" : "") + p.chg.toFixed(2) + "%"}</td><td>${sparkSVG(p.spark, up)}</td></tr>`;
    }).join("");

    const l = F.getLatest();
    if (l) $("feedUpdated").textContent = !open ? "🔒 FX market closed · weekend" : (l.live ? "🟢 live anchor · " : "🟠 offline sample · ") + "ticks every 3s";
    const st = $("feedStatus");
    st.classList.toggle("off", !(l && l.live) || !open);
    st.innerHTML = `<span class="dot"></span> ${!(l && l.live) ? "Offline" : open ? "Live" : "FX Closed"}`;
  }

  function renderCrypto() {
    const c = F.getCrypto();
    const grid = $("cryptoGrid");
    if (!grid) return;
    if (!c || !c.list || !c.list.length) { grid.innerHTML = `<div class="empty-note muted">Crypto rates unavailable right now — will retry automatically.</div>`; return; }
    const up2 = $("cryptoUpdated");
    if (up2) up2.textContent = (c.live ? "🟢 live 24/7 · " : "🟠 last known · ") + "updated " + new Date(c.ts).toLocaleTimeString();
    grid.innerHTML = c.list.map(x => {
      const up = (x.chg24 || 0) >= 0;
      return `<div class="pair-card">
        <div class="pair-top"><span class="pair-name">${x.sym}</span><span class="pair-chg ${up ? "pair-up" : "pair-down"}">${x.chg24 == null ? "" : (up ? "▲ +" : "▼ ") + x.chg24.toFixed(2) + "%"}</span></div>
        <div class="pair-rate">$${x.rate.toLocaleString(undefined, { maximumFractionDigits: x.dec })}</div>
        <div class="small muted">🟢 live · trades weekends</div>
      </div>`;
    }).join("");
  }

  $("btnRefreshFeed").addEventListener("click", async () => {
    toast("Refreshing live rates…");
    await F.refresh(true);
    renderFeeds();
  });

  $("feedRange").addEventListener("change", async e => {
    toast(`Loading ${e.target.value}-day history…`);
    await F.setRange(Number(e.target.value));
    renderFeeds();
  });

  /* ---------------- analyze ---------------- */
  let uploadedImg = null;
  let lastResult = null, lastMeta = null;

  const dz = $("dropzone"), fileInput = $("chartFile");
  dz.addEventListener("click", () => fileInput.click());
  ["dragover", "dragenter"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add("drag"); }));
  ["dragleave", "drop"].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove("drag"); }));
  dz.addEventListener("drop", e => { const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
  fileInput.addEventListener("change", () => { if (fileInput.files[0]) loadFile(fileInput.files[0]); });

  let uploadedFileName = "";

  function loadFile(f) {
    if (!f.type.startsWith("image/")) { toast("Please drop an image (PNG/JPG)."); return; }
    uploadedFileName = f.name || "";
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        uploadedImg = img;
        const wrap = $("imgPreviewWrap");
        const cv = $("overlayCanvas");
        cv.width = Math.min(900, img.width); cv.height = Math.round(cv.width * img.height / img.width);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        wrap.style.display = "block";
        toast("Chart loaded ✓ — scanning automatically…", 2600);
        setTimeout(() => { runAnalysis(); try { $("analysisResult").scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {} }, 400);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  }

  function updateTfHint() {
    const tf = $("inTimeframe").value;
    $("tfHint").textContent = TF_HINTS[tf] || TF_HINTS[""];
  }
  $("inTimeframe").addEventListener("change", updateTfHint);

  $("btnAnalyze").addEventListener("click", () => runAnalysis());

  async function runAnalysis() {
    if (!uploadedImg) { toast("Upload a chart image first 📤"); return; }
    const meta = {
      pair: $("inPair").value.trim(),
      timeframe: $("inTimeframe").value,
      currentPrice: parseFloat($("inPrice").value) || null,
      rangeHigh: parseFloat($("inHigh").value) || null,
      rangeLow: parseFloat($("inLow").value) || null
    };
    let proPair = null;
    if (meta.currentPrice == null) {
      const supported = key => (F.MAJORS || []).some(m => m.pair === key || m.pair.replace("/", "") === key);
      let pairKey = meta.pair ? meta.pair.toUpperCase().replace("/", "") : null;
      proPair = pairKey;
      let assumed = false;
      if (pairKey && supported(pairKey)) {
        try { localStorage.setItem("fxlens_last_pair", pairKey); } catch (e) {}
      } else if (!pairKey) {
        const namePair = V ? V.pairFromName(uploadedFileName) : null;
        const det = (!namePair && V && uploadedImg) ? V.detectPair(uploadedImg) : null;
        if (namePair) {
          pairKey = namePair;
          meta.detectedPair = true;
          toast("Detected " + namePair + " from the chart file name ✓", 4200);
        } else if (det && det.pair) {
          pairKey = det.pair;
          meta.detectedPair = true;
          toast("Detected " + det.pair + " from the chart image ✓ (" + Math.round(det.score * 100) + "% match)", 4200);
        } else {
          try { pairKey = localStorage.getItem("fxlens_last_pair") || "EURUSD"; } catch (e) { pairKey = "EURUSD"; }
          assumed = true;
        }
      } else {
        pairKey = null;
      }
      if (pairKey) {
        const major = (F.MAJORS || []).find(m => m.pair === pairKey || m.pair.replace("/", "") === pairKey);
        const q = major ? F.getPair(major) : null;
        if (q && q.rate) {
          meta.currentPrice = q.rate;
          meta.priceDecimals = F.pipSize(pairKey);
          meta.liveAnchored = true;
          if (assumed) {
            meta.assumedPairKey = pairKey;
            toast("No pair typed — using " + pairKey + " (last used). Type your pair for exact prices.", 6000);
          } else if (meta.detectedPair) {
            meta.assumedPairKey = pairKey;
            try { localStorage.setItem("fxlens_last_pair", pairKey); } catch (e) {}
          }
        }
      }
    }

    const btn = $("btnAnalyze");
    btn.disabled = true;
    /* Pro filters: higher-timeframe confluence + event-aware risk (toggle-gated). */
    if (!proPair && meta.assumedPairKey) proPair = meta.assumedPairKey;
    const proOn = !$("inProFilters") || $("inProFilters").checked;
    const proMajor = proPair ? (F.MAJORS || []).find(m => m.pair === proPair || m.pair.replace("/", "") === proPair) : null;
    if (proOn && proMajor) {
      meta.proFilters = true;
      try {
        btn.textContent = "🛡️ Checking daily trend\u2026";
        await prepareProFilters(meta, proMajor);
      } catch (e) { /* pro filters are optional — never block the analysis */ }
    }
    /* 90% delivery gate: only issue signals whose confidence band has measured
     * >= 90% directional delivery on this pair (strict — unmeasured bands hold). */
    const gateOn = $("inDeliveryGate") && $("inDeliveryGate").checked;
    if (gateOn && proMajor) {
      try {
        btn.textContent = "🎯 Measuring delivery\u2026";
        meta.deliveryGate = await resolveDeliveryGateData(proMajor.pair);
      } catch (e) { meta.deliveryGate = { bands: [], total: 0 }; }
    }
    /* Pair gate: hold verdicts on pairs whose own measured history shows their
     * signals land below a coin flip (pooled directional accuracy, ≥20 samples). */
    const pairGateOn = $("inPairGate") && $("inPairGate").checked;
    if (pairGateOn && proMajor) {
      try {
        btn.textContent = "📉 Measuring pair accuracy\u2026";
        meta.pairGate = await resolvePairGateData(proMajor.pair);
      } catch (e) { meta.pairGate = { dirRate: null, n: 0, min: 0.5, minN: 20 }; }
    }
    btn.textContent = "🧠 Reading candles…";
    setTimeout(() => {
      try {
        const r = A.analyzeAndAnnotate(uploadedImg, meta, $("overlayCanvas"));
        if (r.error) { toast(r.error, 5000); return; }
        J.consumeSignal();
        const pl = r.plan || {};
        J.addSignalRecord({
          ts: Date.now(), pair: meta.pair || meta.assumedPairKey || "chart", timeframe: meta.timeframe,
          action: r.action, conf: r.confidence, score: r.score,
          quality: r.quality, mode: r.mode, rr: pl.rr || null,
          structure: r.indicators ? r.indicators.structureCode : null,
          entry: pl.fmt ? pl.fmt(pl.entry) : null, stop: pl.fmt ? pl.fmt(pl.stop) : null,
          tp1: pl.fmt ? pl.fmt(pl.tp1) : null, tp2: pl.fmt ? pl.fmt(pl.tp2) : null,
          anchored: !!pl.anchored, canMap: !!pl.canMap,
          narrative: r.narrative || ""
        });
        lastResult = r; lastMeta = meta;
        showVerdict(r, meta);
        renderDashboard();
        maybeRunEnsemble(r, meta);
      } catch (err) {
        toast("Analysis failed: " + err.message, 5000);
      } finally {
        btn.disabled = false; btn.textContent = "🔍 Re-analyze chart";
      }
    }, 350);
  }

  function pipNote(from, to, meta) {
    if (!meta || from == null || to == null) return "";
    const pk = meta.pair || meta.assumedPairKey;
    if (!pk) return "";
    const dec = F.pipSize(pk.toUpperCase().replace("/", ""));
    const pips = Math.round(Math.abs(from - to) / Math.pow(10, -dec));
    return pips + " pips";
  }

  /* Distance between two price levels in the app's pip unit (same convention
   * as pipNote), or null when either level or the pair is unreadable. */
  function planDistPips(a, b, pk) {
    const na = parseFloat(a), nb = parseFloat(b);
    if (!isFinite(na) || !isFinite(nb) || !pk) return null;
    const dec = F.pipSize ? F.pipSize(String(pk).toUpperCase().replace("/", "")) : 4;
    const pips = Math.abs(na - nb) / Math.pow(10, -dec);
    return isFinite(pips) ? pips : null;
  }

  /* Tier 2b ensemble — when an AI key exists and auto-ensemble is on, every
   * analysis gets one automatic vision read. Its AGREE/DISSENT status is shown
   * in the AI card and stored with the signal record. Unmeasured by design:
   * it labels consensus, it never vetoes the measured stack. */
  let aiEnsembleRunning = false;
  function maybeRunEnsemble(r, meta) {
    const AV = window.FXLensAIVision;
    if (!AV || !AV.getEnsemble || !AV.getEnsemble() || !uploadedImg || aiEnsembleRunning) return;
    const out = $("aiOpinion");
    if (!out) return;
    if (!AV.hasKey || !AV.hasKey()) {
      // Ensemble is armed but keyless — surface the activation step instead of staying silent.
      const cfg = $("aiConfigBox");
      out.classList.remove("hidden");
      out.innerHTML = `<div class="risk-note">🤝 <b>AI ensemble is ON but not activated.</b> Paste a free key from <b>aistudio.google.com</b> (Google Gemini — recommended; Mistral removed its free API tier) ${cfg ? 'in the <b>AI second opinion</b> box below' : "in the AI settings"} and hit <b>Save AI key</b> — every analysis will then get an automatic AGREE/DISSENT vision read. The key is stored only in this browser.</div>`;
      return;
    }
    if (!out) return;
    aiEnsembleRunning = true;
    out.classList.remove("hidden");
    out.innerHTML = `<div class="muted small">🤝 AI ensemble: the vision model is reading this chart (one API call — thinking models can take up to ~2 minutes on the free tier)…</div>`;
    AV.analyzeImage(uploadedImg.src, meta).then(v => {
      v.status = AV.ensembleStatus(r.action, v);
      renderAIOpinion(v, r);
      try { J.updateSignal(Date.now(), { ai: aiSignalPatch(v, meta) }); } catch (e) {}
      try { out.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) {}
    }).catch(e => {
      out.innerHTML = `<div class="risk-note">⚠️ AI ensemble read failed: ${esc(e.message)} — the measured verdict stands unchanged.</div>`;
    }).finally(() => { aiEnsembleRunning = false; });
  }

  /* Tier 2b — AI vision second opinion (key lives in localStorage only). */
  function initAIVision() {
    const AV = window.FXLensAIVision;
    if (!AV || !$("btnAiOpinion")) return;
    const prov = $("aiProvider"), modelIn = $("aiModel"), keyIn = $("aiKey"), st = $("aiStatus");
    prov.value = AV.getProvider();
    modelIn.placeholder = "default: " + AV.PROVIDERS[AV.getProvider()].defaultModel;
    const refresh = () => {
      st.innerHTML = AV.hasKey()
        ? `✅ AI key saved (provider: <b>${esc(AV.getProvider())}</b>, model: <b>${esc(AV.getModel())}</b>) — stored only in this browser.`
        : "No AI key set — the second-opinion button will prompt you. Everything else works without it.";
    };
    prov.addEventListener("change", () => { AV.setProvider(prov.value); modelIn.placeholder = "default: " + AV.PROVIDERS[prov.value].defaultModel; });
    $("btnAiSave").addEventListener("click", () => {
      AV.setProvider(prov.value);
      AV.setModel(modelIn.value);
      AV.setKey(keyIn.value);
      keyIn.value = "";
      refresh();
      toast(AV.hasKey() ? "AI key saved to this browser" : "AI key was empty — nothing saved", 5000);
      // Key just saved while a chart is already analyzed — fire the ensemble now
      // so the user sees AGREE/DISSENT without re-uploading or re-analyzing.
      if (AV.hasKey() && lastResult && uploadedImg && AV.getEnsemble()) maybeRunEnsemble(lastResult, lastMeta);
    });
    $("btnAiClear").addEventListener("click", () => { AV.setKey(""); refresh(); toast("AI key cleared from this browser", 4000); });
    // Layer-classified connectivity probe: distinguishes page/extension/network
    // blocks from key and billing problems instead of a bare "Failed to fetch".
    const ts = $("aiTestStatus");
    $("btnAiTest").addEventListener("click", async () => {
      if (!ts) return;
      $("btnAiTest").disabled = true;
      ts.textContent = "⏳ testing…";
      try {
        const res = await AV.testConnection();
        if (res.ok) {
          ts.innerHTML = `✅ ${esc(res.detail)}`;
          toast("AI connection OK — the ensemble is ready", 4000);
        } else if (res.layer === "network") {
          ts.innerHTML = `⚠️ <b>Blocked before reaching the provider.</b> Hard-refresh this page (Ctrl+Shift+R), disable ad/privacy extensions for this site, then test again. Detail: ${esc(res.detail)}`;
        } else if (res.layer === "timeout") {
          ts.innerHTML = `⏳ <b>Provider too slow, not blocked.</b> The request reached the provider but didn\u2019t answer in time (thinking models + free-tier queues). Just try again — or set the Model field to a faster id like <b>gemini-3.5-flash-lite</b>. Detail: ${esc(res.detail)}`;
        } else if (res.layer === "model") {
          ts.innerHTML = `⚠️ Model id not found: ${esc(res.detail)} — clear the Model field to use the current default.`;
        } else if (res.layer === "key") {
          ts.innerHTML = `⚠️ Key rejected: ${esc(res.detail)} — re-paste the correct key for the selected provider.`;
        } else if (res.layer === "billing") {
          ts.innerHTML = `⚠️ Plan has no API access: ${esc(res.detail)}`;
        } else {
          ts.innerHTML = `⚠️ ${esc(res.detail)}`;
        }
      } catch (e) {
        ts.textContent = "⚠️ test failed: " + e.message;
      } finally {
        $("btnAiTest").disabled = false;
      }
    });
    $("btnAiOpinion").addEventListener("click", async () => {
      const out = $("aiOpinion");
      if (!uploadedImg || !lastResult) { toast("Analyze a chart first, then ask for a second opinion.", 5000); return; }
      if (!AV.hasKey()) {
        const cfg = $("aiConfigBox"); if (cfg) cfg.open = true;
        out.classList.remove("hidden");
        out.innerHTML = `<div class="risk-note">🤖 To use the AI second opinion, paste a free key (aistudio.google.com — Google Gemini) in the box above and hit <b>Save AI key</b>. It never leaves your browser except to the provider.</div>`;
        return;
      }
      $("btnAiOpinion").disabled = true;
      out.classList.remove("hidden");
      out.innerHTML = `<div class="muted small">⏳ Vision model is reading your chart…</div>`;
      try {
        const v = await AV.analyzeImage(uploadedImg.src, lastMeta);
        v.status = AV.ensembleStatus(lastResult.action, v);
        renderAIOpinion(v, lastResult);
        try { J.updateSignal(Date.now(), { ai: aiSignalPatch(v, lastMeta) }); } catch (e2) {}
        try { out.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (_) {}
      } catch (e) {
        out.innerHTML = `<div class="risk-note">⚠️ AI second opinion failed: ${esc(e.message)}</div>`;
      } finally {
        $("btnAiOpinion").disabled = false;
      }
    });
    const ens = $("aiEnsemble");
    if (ens) {
      ens.checked = AV.getEnsemble();
      ens.addEventListener("change", () => { AV.setEnsemble(ens.checked); toast(ens.checked ? "AI ensemble on — one vision call per analysis" : "AI ensemble off — manual button only", 4000); });
    }
    refresh();
  }

  function renderAIOpinion(v, r) {
    const st = v.status || (window.FXLensAIVision ? window.FXLensAIVision.ensembleStatus(r.action, v) : null);
    const agree = st ? st.status === "agree" : v.action === r.action;
    const agreeTxt = st && st.status !== "none"
      ? `${st.status === "agree" ? "🤝 ENSEMBLE AGREE" : st.status === "dissent" ? "⚔️ ENSEMBLE DISSENT" : "➖ ENSEMBLE PARTIAL"} — the AI read ${st.status === "agree" ? "confirms" : st.status === "dissent" ? "opposes" : "neither confirms nor opposes"} Imperium's verdict (unmeasured opinion — the measured verdict stands)`
      : (agree ? "✅ AGREES with Imperium's verdict" : (r.action === "HOLD" || v.action === "HOLD" ? "⚠️ PARTIAL DISAGREEMENT with Imperium's verdict" : "❌ DISAGREES with Imperium's verdict"));
    const agreeCls = st ? (st.status === "agree" ? "res-win" : st.status === "partial" ? "" : "res-loss") : (agree ? "res-win" : "res-loss");
    const lv = x => x == null ? "—" : esc(String(x));
    // The AI's own approximate trade plan (read from the chart's price axis) —
    // rendered separately from Imperium's measured entry/stop/targets.
    const hasAiPlan = v.entry != null || v.stopLoss != null || v.takeProfit != null;
    let aiRR = null;
    if (v.entry != null && v.stopLoss != null && v.takeProfit != null) {
      const risk = v.action === "SELL" ? v.stopLoss - v.entry : v.entry - v.stopLoss;
      const reward = v.action === "SELL" ? v.entry - v.takeProfit : v.takeProfit - v.entry;
      if (risk > 0 && reward > 0) aiRR = (reward / risk).toFixed(2);
    }
    /* Entry-type labeling + live-price distance: the AI's plan is anchored to
     * the screenshot, so its entry can be a pending level away from the live
     * rate — label market vs pullback-limit and show how far it sits. */
    const aiPk = (lastMeta && (lastMeta.pair || lastMeta.assumedPairKey)) || "";
    const aiDec = aiPk && F.pipSize ? F.pipSize(String(aiPk).toUpperCase().replace("/", "")) : 4;
    const aiLive = aiLivePriceOf(lastMeta);
    const aiDist = aiLive != null && v.entry != null ? planDistPips(aiLive, v.entry, aiPk) : null;
    /* Consistency override: the AI's "market" label is only trusted when its
     * entry actually sits at/near the live price — otherwise the level is a
     * pending pullback order no matter what the label claimed. */
    const AV = window.FXLensAIVision;
    const aiMismatch = AV && AV.entryTypeMismatch ? AV.entryTypeMismatch(v.entryType, aiDist) : false;
    const aiType = AV && AV.effectiveEntryType ? AV.effectiveEntryType(v.entryType, aiDist)
      : (v.entryType || (v.entry != null && aiDist != null ? (aiDist <= 10 ? "market" : "pullback-limit") : null));
    const aiTypeTxt = aiMismatch
      ? `Pullback limit — the AI labeled this "market", but its entry sits ${aiDist != null ? aiDist.toFixed(1) : "?"} pips from the live price; treat it as a pending level, not an act-now price`
      : aiType === "pullback-limit"
        ? "Pullback limit — a pending level price must travel to (better price, but it may never fill)"
        : aiType === "market"
          ? "Market — act at the current price"
          : null;
    const aiDistBit = aiDist != null
      ? `<div class="muted small">Live price ${esc(aiLive.toFixed(aiDec))} — the AI entry sits <b>${aiDist.toFixed(1)} pips ${v.entry > aiLive ? "above" : v.entry < aiLive ? "below" : "at"}</b> it${aiType === "pullback-limit" ? " (order only fills if price pulls back that far)" : ""}.</div>`
      : "";
    const planBit = hasAiPlan && v.action !== "HOLD" ? `
      <div class="box-label" style="margin-top:10px">📋 AI's own trade plan — approximate levels read from the chart's price axis (independent of Imperium's entry/stop/targets)</div>
      <div class="sig-levels" style="margin:6px 0">
        <div class="sig-lv"><span>AI entry${aiTypeTxt ? " · " + (aiType === "pullback-limit" ? "pullback limit" : "market") : ""}</span><b>${lv(v.entry)}</b></div>
        <div class="sig-lv"><span>AI stop loss</span><b>${lv(v.stopLoss)}</b></div>
        <div class="sig-lv"><span>AI take profit</span><b>${lv(v.takeProfit)}</b></div>
      </div>
      ${aiTypeTxt ? `<div class="muted small"><b>Entry type:</b> ${esc(aiTypeTxt)}</div>` : ""}
      ${v.entryReason ? `<div class="muted small"><b>Why this level:</b> ${esc(v.entryReason)}</div>` : ""}
      ${aiDistBit}
      ${aiRR ? `<div class="muted small">Implied R:R of the AI plan ≈ 1:${esc(aiRR)}</div>` : ""}
      <div class="muted small">These are the vision model's unmeasured estimates from the picture — not calibrated levels. Imperium's measured entry/stop/targets remain the recommendation to act on.</div>` : "";
    /* Side-by-side plan comparison: Imperium (measured) vs AI (unmeasured),
     * with per-level distance in pips and an overall alignment readout. */
    const cmpBit = (() => {
      const p = r && r.plan;
      if (!p || !r.action || r.action === "HOLD" || v.action === "HOLD") return "";
      const num = x => { const n = parseFloat(x); return isFinite(n) ? n : null; };
      const pk = (lastMeta && (lastMeta.pair || lastMeta.assumedPairKey)) || "";
      const dec = pk && F.pipSize ? F.pipSize(String(pk).toUpperCase().replace("/", "")) : 4;
      const unit = Math.pow(10, -dec);
      const rows = []; let sum = 0, cnt = 0;
      [["Entry", p.entry, v.entry], ["Stop loss", p.stop, v.stopLoss], ["Take profit", p.tp1, v.takeProfit]].forEach(([k, a, b]) => {
        const na = num(a), nb = num(b);
        if (na == null || nb == null) return;
        const d = Math.abs(na - nb) / unit;
        const cls = d <= 10 ? "chg-pos" : d >= 40 ? "chg-neg" : "";
        rows.push(`<tr><td>${esc(k)}</td><td>${na.toFixed(dec)}</td><td>${nb.toFixed(dec)}</td><td class="${cls}">${d.toFixed(1)} pips</td></tr>`);
        sum += d; cnt++;
      });
      if (!rows.length) return "";
      const avg = sum / cnt;
      const verdict = avg <= 10 ? "🤝 plans broadly aligned" : avg <= 40 ? "➖ plans moderately apart" : "⚔️ plans diverge — let the Backtest Lab's measured history adjudicate";
      const dirNote = v.action !== r.action ? " · directions differ, so distances are informational only" : "";
      return `
      <div class="box-label" style="margin-top:10px">⚖️ Plan comparison — Imperium (measured) vs AI (unmeasured)</div>
      <div class="table-wrap"><table class="table" style="margin:6px 0"><thead><tr><th>Level</th><th>Imperium</th><th>AI</th><th>Distance</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>
      <div class="muted small">Average distance: <b>${avg.toFixed(1)} pips</b> — ${verdict}${dirNote}</div>`;
    })();
    $("aiOpinion").innerHTML = `
      <div class="box-label">🤖 AI second opinion — independent read by ${esc(v.model)} (${esc(v.provider)})</div>
      <div class="sig-levels" style="margin:8px 0">
        <div class="sig-lv"><span>AI action</span><b>${esc(v.action)}</b></div>
        <div class="sig-lv"><span>AI confidence</span><b>${v.confidence}%</b></div>
        <div class="sig-lv"><span>Agreement</span><b class="${agreeCls}">${agreeTxt}</b></div>
      </div>
      ${v.patterns.length ? `<div class="muted small">🗮 Patterns the model sees: ${v.patterns.map(p => esc(p)).join(" · ")}</div>` : ""}
      ${v.fallback ? `<div class="muted small" style="margin-top:6px">⏱️ The primary vision model timed out — this read was completed automatically with the faster ${esc(v.model)}.</div>` : ""}
      ${v.summary ? `<div style="margin-top:8px" class="small">${esc(v.summary)}</div>` : ""}
      ${planBit}
      ${cmpBit}
      ${(v.support != null || v.resistance != null) ? `<div class="muted small" style="margin-top:6px">Model's levels — support: ${lv(v.support)} · resistance: ${lv(v.resistance)}</div>` : ""}
      ${v.risks.length ? `<div class="muted small" style="margin-top:6px">⚠️ Model-flagged risks: ${v.risks.map(x => esc(x)).join(" · ")}</div>` : ""}
      <div class="muted small" style="margin-top:8px">⚖️ Honest label: this is an <b>unmeasured</b> second opinion — AI reads cannot be backtested the way Imperium's own signals can. Use it to challenge the measured verdict, not to replace it. When the two disagree, the tiebreaker is the Backtest Lab's measured history for that pair.</div>`;
  }

  /* Confidence calibration — live: measured directional odds per confidence
   * band from the pair's daily history, cached for a day in localStorage. */
  const CALIB_KEY = "fxlens_calib_v1";
  const CALIB_TTL = 24 * 3600e3;
  function calibCache() {
    try { return JSON.parse(localStorage.getItem(CALIB_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function pairCalibration(pairKey) {
    if (!pairKey || !BT || !BT.fetchSeries) return Promise.resolve(null);
    const key = pairKey.toUpperCase().replace("/", "");
    const cache = calibCache();
    const c = cache[key];
    if (c && c.data && Date.now() - c.t < CALIB_TTL) return Promise.resolve(c.data);
    const DEEP = BT.DEEP_DAYS || 9900;
    const measure = days => BT.fetchSeries(key, days).then(s => {
      if (!s.closes || s.closes.length < 400) throw new Error("shallow series");
      const sigs = BT.collectSignals(s.closes, { tf: "1D" });
      const trades = BT.resolveAt(sigs, s.closes, BT.rrOf("1D"));
      const cal = BT.calibrationFromTrades(trades);
      try { if (BT.regimeStats) cal.regimes = BT.regimeStats(trades, s.closes); } catch (e) { /* regime split is diagnostic only */ }
      return cal;
    });
    // Deep history (since 1999) is the source of truth for the gate; fall back
    // to the 1-year window only when the deep fetch is unreachable/shallow.
    return measure(DEEP)
      .catch(() => measure(365))
      .then(cal => {
        cache[key] = { t: Date.now(), data: cal };
        try { localStorage.setItem(CALIB_KEY, JSON.stringify(cache)); } catch (e) { /* storage full/blocked */ }
        return cal;
      });
  }
  function renderCalibNote(pairKey, conf) {
    const el = $("calibNote");
    if (!el) return;
    el.classList.add("hidden");
    el.innerHTML = "";
    if (!pairKey || !BT) return;
    pairCalibration(pairKey).then(cal => {
      if (!cal) return;
      if (!cal.total || cal.total < 8) {
        el.innerHTML = "🎯 Calibrated odds: not enough measured history for " + esc(pairKey.toUpperCase()) + " to state real odds yet — the Backtest Lab needs more signals on this pair.";
        el.classList.remove("hidden");
        return;
      }
      const band = conf >= 70 ? "70%+" : conf >= 60 ? "60–69%" : "50–59%";
      const b = cal.bands.find(x => x.band === band);
      const measured = b && b.n > 0;
      const p = measured ? (b.dirHits + 8 * cal.overall) / (b.n + 8) : cal.overall; // smoothed toward the pair's overall rate
      el.innerHTML = measured
        ? "🎯 Calibrated odds — on " + esc(pairKey.toUpperCase()) + " daily history, <b>" + Math.round(p * 100) + "%</b> of signals in the " + esc(band) + " band were directionally right 10 days later (measured on " + b.n + " signals). The confidence ring reflects chart strength; this line is what it delivered."
        : "🎯 Calibrated odds — the " + esc(band) + " band has <b>no measured history</b> on " + esc(pairKey.toUpperCase()) + " yet (0 signals), so the pair-wide rate of <b>" + Math.round(p * 100) + "%</b> is shown instead. Run the Backtest Lab for this pair to build the band's own record.";
      el.classList.remove("hidden");
    }).catch(() => { /* calibration is supplementary — stay silent on failure */ });
  }

  /* ---- Pro filters: data prep + verdict-card rendering + toggle persistence ---- */
  let proSeriesCache = null; // { pair, t, closes } — 30 min TTL per pair
  let modelSeriesCache = null; // { pair, t, closes } — 730d for the walk-forward model, 6h TTL
  let usdIndexCache = null;  // { t, closes } — 6h TTL (6-pair synthetic USD index)

  async function prepareProFilters(meta, major) {
    meta.eventDays = null; meta.eventLabel = null; meta.dailyCloses = null; meta.usdIndex = null; meta.cot = null; meta.model = null; meta.carry = null;
    try {
      const EV = window.FXLensEvents;
      if (EV && EV.daysUntilNextEvent) {
        const today = new Date().toISOString().slice(0, 10);
        const cands = [["FOMC rate decision", EV.FOMC], ["ECB rate decision", EV.ECB], ["US non-farm payrolls", EV.NFP]];
        let best = null;
        cands.forEach(c => {
          const d = EV.daysUntilNextEvent(today, 3, c[1]);
          if (d != null && (best === null || d < best.d)) best = { d, label: c[0] };
        });
        if (best) { meta.eventDays = best.d; meta.eventLabel = best.label; }
      }
    } catch (e) {}
    try {
      const now = Date.now();
      if (proSeriesCache && proSeriesCache.pair === major.pair && now - proSeriesCache.t < 30 * 60 * 1000) {
        meta.dailyCloses = proSeriesCache.closes;
      } else {
        const s = await BT.fetchSeries(major.pair, 365);
        if (s && Array.isArray(s.closes) && s.closes.length >= 130) {
          proSeriesCache = { pair: major.pair, t: now, closes: s.closes };
          meta.dailyCloses = s.closes;
        }
      }
    } catch (e) { /* no history — confluence stays off for this run */ }
    /* Synthetic USD index: a second, independent trend reader for the dollar
     * side every major trades against. Basket of 6 majors, ICE-like weights. */
    try {
      const now = Date.now();
      const usdFirst = major.pair.indexOf("USD/") === 0;
      if (usdIndexCache && now - usdIndexCache.t < 6 * 60 * 60 * 1000) {
        meta.usdIndex = { closes: usdIndexCache.closes, usdFirst };
      } else if (BT.buildUSDIndex && BT.USD_BASKET) {
        const map = {};
        await Promise.all(BT.USD_BASKET.map(async b => {
          try { map[b.pair] = await BT.fetchSeries(b.pair, 730); } catch (e2) { /* basket member missing — weight dropped */ }
        }));
        const idx = BT.buildUSDIndex(map);
        if (idx && idx.length >= 130) {
          usdIndexCache = { t: now, closes: idx };
          meta.usdIndex = { closes: idx, usdFirst };
        }
      }
    } catch (e) { /* USD index is supplementary — stays off on failure */ }
    /* CFTC positioning: crowded-side extremes feed the crowd veto. Free weekly
     * government data, cached 24h in localStorage; supplementary on failure. */
    try {
      const COT = window.FXLensCOT;
      if (COT && COT.fetchAll) {
        const data = await COT.fetchAll(false);
        if (data && Object.keys(data).some(k => data[k])) meta.cot = data;
      }
    } catch (e) { /* COT is supplementary — stays off on failure */ }
    /* BIS policy rates: carry context for the verdict narrative (measured
     * model-neutral, so context only — never a veto). */
    try {
      const RT = window.FXLensRates;
      if (RT && RT.fetchPolicyRates && RT.differential) {
        const data = await RT.fetchPolicyRates(false);
        const d = RT.differential(major.pair, data);
        if (d) meta.carry = d;
      }
    } catch (e) { /* carry is context only — stays off on failure */ }
    /* Walk-forward model: logistic regression trained on this pair's own
     * 2-year daily history (engine features + slow trend + USD index + COT
     * positioning z — the COT feature measured +2.7pt pooled). */
    try {
      const M = window.FXLensModel;
      if (M && M.trainPairModel) {
        const now = Date.now();
        let mCloses = null, mDates = null;
        if (modelSeriesCache && modelSeriesCache.pair === major.pair && now - modelSeriesCache.t < 6 * 60 * 60 * 1000) {
          mCloses = modelSeriesCache.closes;
          mDates = modelSeriesCache.dates;
        } else {
          const s2 = await BT.fetchSeries(major.pair, 730);
          if (s2 && Array.isArray(s2.closes) && s2.closes.length >= 380) {
            modelSeriesCache = { pair: major.pair, t: now, closes: s2.closes, dates: s2.dates };
            mCloses = s2.closes;
            mDates = s2.dates;
          }
        }
        if (mCloses) {
          const usdC = usdIndexCache ? usdIndexCache.closes : null;
          let cotZ = null;
          try {
            const COT2 = window.FXLensCOT;
            if (COT2 && COT2.fetchSeriesCcy && COT2.zFeature && mDates) {
              const rawP = String(major.pair || "").toUpperCase().replace(/[^A-Z]/g, "");
              const legs = rawP.length === 6 ? [rawP.slice(0, 3), rawP.slice(3)] : null;
              if (legs) {
                const lb = COT2.MARKETS[legs[0]] ? await COT2.fetchSeriesCcy(legs[0]) : null;
                const lq = COT2.MARKETS[legs[1]] ? await COT2.fetchSeriesCcy(legs[1]) : null;
                if (lb || lq) cotZ = COT2.zFeature(mDates, lb, lq);
              }
            }
          } catch (e2) { cotZ = null; }
          const model = M.trainPairModel(mCloses, usdC, cotZ);
          if (model) {
            const zLast = Array.isArray(cotZ) && cotZ.length ? cotZ[cotZ.length - 1] : 0;
            const prob = M.modelProbability(model, mCloses, usdC, zLast);
            if (prob != null) meta.model = { prob, n: model.n };
          }
        }
      }
    } catch (e) { /* model is supplementary — stays off on failure */ }
  }

  function renderProNote(r) {
    const el = $("proNote");
    if (!el) return;
    const pro = r && r.pro;
    const gate = r && r.gate;
    const pairGate = r && r.pairGate;
    if ((!pro || (!pro.confluence.enabled && !pro.event.enabled && !(pro.usd && pro.usd.enabled) && !(pro.cot && pro.cot.enabled) && !(pro.model && pro.model.enabled))) && !(gate && gate.enabled) && !(pairGate && pairGate.enabled)) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    el.classList.remove("hidden");
    let html = "";
    if (gate && gate.enabled) {
      const pct = gate.dirRate != null ? Math.round(gate.dirRate * 100) + "%" : null;
      html += gate.unmeasured
        ? `<div class="pro-warn">🎯 <b>Measured-claim delivery gate:</b> the ${esc(gate.band)} band is unmeasured on this pair (${gate.n} samples, needs ≥${gate.minN || 20}) — no measured claim, no signal. Run the Backtest Lab for this pair to arm the gate.</div>`
        : gate.pass
          ? `<div class="pro-pass">🎯 <b>Measured-claim delivery gate ✓</b> — the ${esc(gate.band)} band measured <b>${pct}</b> directional accuracy on this pair (n=${gate.n}) — beats its own ${Math.round(gate.threshold * 100)}% claim.</div>`
          : `<div class="pro-veto">🎯 <b>Measured-claim delivery gate:</b> the ${esc(gate.band)} band measured only <b>${pct}</b> directional accuracy on this pair (n=${gate.n}) — below its own ${Math.round(gate.threshold * 100)}% claim, no signal issued.</div>`;
    }
    if (pairGate && pairGate.enabled) {
      const pgPct = pairGate.dirRate != null ? Math.round(pairGate.dirRate * 100) + "%" : null;
      html += pairGate.unmeasured
        ? `<div class="pro-warn">📉 <b>Pair gate:</b> this pair's history is unmeasured so far (${pairGate.n} samples, needs ≥20) — passing through unmeasured; the measured-claim delivery gate still applies.</div>`
        : pairGate.pass
          ? `<div class="pro-pass">📉 <b>Pair gate ✓</b> — this pair measured <b>${pgPct}</b> pooled directional accuracy on its own history (n=${pairGate.n}) — above the 50% minimum, cleared for trading.</div>`
          : `<div class="pro-veto">📉 <b>Pair gate:</b> this pair delivered only <b>${pgPct}</b> pooled directional accuracy on its own history (n=${pairGate.n}) — below the 50% minimum, historically worse than a coin flip. No signal issued on this pair.</div>`;
    }
    if (pro && pro.confluence.enabled) {
      const sc = (pro.confluence.slowScore > 0 ? "+" : "") + pro.confluence.slowScore;
      html += pro.confluence.veto
        ? `<div class="pro-veto">🛡️ <b>Pro filter \u2014 higher-timeframe veto:</b> the 120-day daily trend scores <b>${sc}</b> against this chart call \u2014 verdict downgraded to HOLD. <span class="muted">This veto improved 4 of 5 pairs in the Backtest Lab.</span></div>`
        : `<div class="pro-pass">🛡️ <b>Confluence \u2713</b> \u2014 the 120-day daily trend (score ${sc}) agrees with the chart call.</div>`;
    }
    if (pro && pro.usd && pro.usd.enabled) {
      const us = (pro.usd.score > 0 ? "+" : "") + pro.usd.score;
      html += pro.usd.veto
        ? `<div class="pro-veto">💵 <b>Dollar veto:</b> the synthetic USD index (6-pair basket) scores <b>${esc(us)}</b> against the ${pro.usd.longUSD ? "long" : "short"}-dollar side of this call — verdict downgraded to HOLD. <span class="muted">Confluence + dollar vetoes measured 59.2% pooled vs 49.5% unfiltered.</span></div>`
        : `<div class="pro-pass">💵 <b>Dollar check ✓</b> — the synthetic USD index (score ${esc(us)}) does not oppose the ${pro.usd.longUSD ? "long" : "short"}-dollar side of this call.</div>`;
    }
    if (pro && pro.cot && pro.cot.enabled) {
      const zT = (z) => z == null ? "no data" : (z > 0 ? "+" : "") + z + "\u03c3";
      html += pro.cot.veto
        ? `<div class="pro-veto">\u{1F9ED} <b>Crowd veto:</b> CFTC positioning is at a 3-year extreme on the crowded side of this call (base ${esc(pro.cot.base)} ${esc(zT(pro.cot.baseZ))} / quote ${esc(pro.cot.quote)} ${esc(zT(pro.cot.quoteZ))}) \u2014 verdict downgraded to HOLD. <span class="muted">Backing a crowded extreme measured 41% directional over 20-day windows vs 59% against (n=261).</span></div>`
        : `<div class="pro-pass">\u{1F9ED} <b>Crowd check \u2713</b> \u2014 CFTC positioning is not at a crowded extreme against this call (base ${esc(pro.cot.base)} ${esc(zT(pro.cot.baseZ))} / quote ${esc(pro.cot.quote)} ${esc(zT(pro.cot.quoteZ))}${pro.cot.asOf ? ", report " + esc(pro.cot.asOf) : ""}).</div>`;
    }
    if (pro && pro.model && pro.model.enabled) {
      const prPct = Math.round(pro.model.prob * 100);
      html += pro.model.veto
        ? `<div class="pro-veto">\u{1F916} <b>Model veto:</b> your chart read <b>${esc(pro.model.call || "—")}</b>, but the walk-forward model (trained on this pair's own 2-year history, ${pro.model.samples || "?"} samples) reads 10-day direction <b>${prPct}% ${prPct >= 50 ? "up" : "down"}</b> — the other side — so the verdict is HOLD. <span class="muted">Model-agreed signals measured 54.6% directional vs 47.4% for the stack without it (strict walk-forward, 10 majors). A HOLD is a position: the measured edge here is against the chart.</span></div>`
        : `<div class="pro-pass">\u{1F916} <b>Model check \u2713</b> — the walk-forward model (${pro.model.samples || "?"} samples) reads 10-day direction ${prPct}% ${prPct >= 50 ? "up" : "down"}, in line with this call.</div>`;
    }
    if (pro && pro.event.enabled) {
      const label = pro.event.label ? " \u2014 " + esc(pro.event.label) : "";
      html += pro.event.veto
        ? `<div class="pro-veto">🛑 <b>Event veto:</b> high-impact event${label} ${pro.event.days === 0 ? "is today" : "is tomorrow"} \u2014 verdict downgraded to HOLD until it passes.</div>`
        : `<div class="pro-warn">🛑 <b>Event-aware risk:</b> high-impact event${label} in ${pro.event.days} day${pro.event.days === 1 ? "" : "s"} \u2014 signals fired in the 3 days before such events underperform in backtests; consider sizing down.</div>`;
    }
    el.innerHTML = html;
  }

  async function resolveDeliveryGateData(pairKey) {
    const cal = await pairCalibration(pairKey);
    if (!cal) return { bands: [], total: 0 };
    return { bands: cal.bands || [], total: cal.total || 0, overall: cal.overall == null ? null : cal.overall };
  }

  async function resolvePairGateData(pairKey) {
    const cal = await pairCalibration(pairKey);
    return { dirRate: cal && cal.overall != null ? cal.overall : null, n: cal ? (cal.total || 0) : 0, min: 0.5, minN: 20, regimes: cal && cal.regimes ? cal.regimes : null };
  }

  function initProFilters() {
    const cb = $("inProFilters");
    if (!cb) return;
    try { const v = localStorage.getItem("fxlens_profilters_v1"); if (v != null) cb.checked = v === "1"; } catch (e) {}
    cb.addEventListener("change", () => { try { localStorage.setItem("fxlens_profilters_v1", cb.checked ? "1" : "0"); } catch (e) {} });
  }

  function initDeliveryGate() {
    const cb = $("inDeliveryGate");
    if (!cb) return;
    try { const v = localStorage.getItem("fxlens_deliverygate_v1"); if (v != null) cb.checked = v === "1"; } catch (e) {}
    cb.addEventListener("change", () => { try { localStorage.setItem("fxlens_deliverygate_v1", cb.checked ? "1" : "0"); } catch (e) {} });
  }

  function initPairGate() {
    const cb = $("inPairGate");
    if (!cb) return;
    try { const v = localStorage.getItem("fxlens_pairgate_v1"); if (v != null) cb.checked = v === "1"; } catch (e) {}
    cb.addEventListener("change", () => { try { localStorage.setItem("fxlens_pairgate_v1", cb.checked ? "1" : "0"); } catch (e) {} });
  }

  function showVerdict(r, meta) {
    $("analysisEmpty").classList.add("hidden");
    $("analysisBody").classList.remove("hidden");
    $("analysisMeta").textContent = `${r.mode === "line" ? "line chart" : "candlestick chart"} · ${r.quality}% data quality${(meta.pair || meta.assumedPairKey) ? " · " + (meta.pair || meta.assumedPairKey).toUpperCase() : ""}${meta.timeframe ? " · " + meta.timeframe : ""}`;

    const badge = $("verdictBadge");
    badge.textContent = r.action;
    badge.className = "verdict-badge " + r.action;

    $("confNum").textContent = r.confidence + "%";
    const CIRC = 326.7;
    const arc = $("confArc");
    // Calibrated semantics: directional confidence states MEASURED delivery
    // (~49-52% on deep history), so the ring reads amber for coin-flip odds —
    // the edge lives in the R:R-structured plan, not the directional claim.
    arc.style.stroke = r.confidence >= 52 ? "#22c55e" : r.confidence >= 47 ? "#f59e0b" : "#ef4444";
    arc.style.strokeDashoffset = CIRC - CIRC * r.confidence / 100;

    const qBadge = $("qualityBadge");
    const qTier = r.quality >= 75 ? ["HIGH Quality", "q-high"] : r.quality >= 50 ? ["MEDIUM Quality", "q-mid"] : ["LOW Quality", "q-low"];
    qBadge.textContent = qTier[0];
    qBadge.className = "quality-badge " + qTier[1];

    $("scoreBar").style.left = Math.max(0, Math.min(100, (r.score + 100) / 2)) + "%";

    const pw = $("pairWarning");
    if (pw) {
      if (meta.assumedPairKey && !meta.detectedPair) {
        pw.innerHTML = "⚠️ Anchored to <b>" + esc(meta.assumedPairKey) + "</b> (assumed — not read from the chart). Type the chart's pair above and hit Re-analyze for exact prices.";
        pw.classList.remove("hidden");
      } else {
        pw.classList.add("hidden");
      }
    }

    const p = r.plan;
    const rr1 = p.rr ? Math.round(p.rr * 10) / 10 : null;
    const note = (a, b) => { const n = pipNote(a, b, meta); return n && rr1 ? `${n} (1:${rr1} RRR)` : n; };
    const rel = p.anchored ? " (live-anchored)" : p.canMap ? " (from chart high/low)" : " (chart-relative)";

    if (r.action === "HOLD") {
      $("rrChip").textContent = "R:R —";
      $("levelsGrid").innerHTML = `
        <div class="level level-entry"><span class="level-k">Entry reference</span><b class="level-v">${p.fmt(p.entry)}${rel}</b><i class="level-note">no trade — stand aside until a directional signal fires</i></div>
        <div class="level level-neutral"><span class="level-k">Stop loss</span><b class="level-v">—</b><i class="level-note">set once a BUY / SELL signal confirms</i></div>
        <div class="level level-neutral"><span class="level-k">Take profit 1 (partials)</span><b class="level-v">—</b><i class="level-note">set once a BUY / SELL signal confirms</i></div>
        <div class="level level-neutral"><span class="level-k">Additional take profit — TP2 (runner)</span><b class="level-v">—</b><i class="level-note">set once a BUY / SELL signal confirms</i></div>`;
    } else {
      $("rrChip").textContent = "R:R " + (rr1 ? rr1 + ":1" : "—");
      const real = p.anchored || p.canMap;
      if (real) {
        const stopP = pipNote(p.entry, p.stop, meta);
        const tp1P = pipNote(p.entry, p.tp1, meta);
        const tp2P = pipNote(p.entry, p.tp2, meta);
        const pipBit = (t) => t ? " · " + esc(t) : "";
        const entryK = p.anchored
          ? `Entry price · ${esc((meta.pair || meta.assumedPairKey || "").toUpperCase())}${meta.detectedPair ? " (detected from chart)" : meta.assumedPairKey ? " (assumed)" : ""}`
          : "Entry price";
        const stopNote = `${note(p.entry, p.stop)} · ${p.anchored ? "beyond chart's recent swing " + (r.action === "BUY" ? "low" : "high") : "beyond the chart's visible extreme"}`;
        const tp1Note = `${note(p.entry, p.tp1)} · ${p.anchored ? "from chart's measured range" : "projected from your chart high / low"}`;
        const tp2Note = `${tp2P ? tp2P + " · " : ""}runner target`;
        $("levelsGrid").innerHTML = `
        <div class="level level-entry"><span class="level-k">${entryK}</span><b class="level-v">${p.fmt(p.entry)}${rel}</b></div>
        <div class="level level-stop"><span class="level-k">Stop loss</span><b class="level-v">${p.fmt(p.stop)}${pipBit(stopP)}</b><i class="level-note">${esc(stopNote)}</i></div>
        <div class="level level-tp"><span class="level-k">Take profit 1 (partials)</span><b class="level-v">${p.fmt(p.tp1)}${pipBit(tp1P)}</b><i class="level-note">${esc(tp1Note)}</i></div>
        <div class="level level-tp"><span class="level-k">Additional take profit — TP2 (runner)</span><b class="level-v">${p.fmt(p.tp2)}${pipBit(tp2P)}</b><i class="level-note">${esc(tp2Note)}</i></div>`;
      } else {
        const tip = "type the pair above (e.g. EURUSD) to convert to live prices";
        $("levelsGrid").innerHTML = `
        <div class="level level-entry"><span class="level-k">Entry price</span><b class="level-v">at market</b><i class="level-note">${tip}</i></div>
        <div class="level level-stop"><span class="level-k">Stop loss</span><b class="level-v">beyond recent swing ${r.action === "BUY" ? "low" : "high"}</b><i class="level-note">${tip}</i></div>
        <div class="level level-tp"><span class="level-k">Take profit 1 (partials)</span><b class="level-v">measured move 1</b><i class="level-note">${tip}</i></div>
        <div class="level level-tp"><span class="level-k">Additional take profit — TP2 (runner)</span><b class="level-v">measured move 2</b><i class="level-note">${tip}</i></div>`;
        toast("Tip: type the pair (e.g. EURUSD) to get real entry / stop / target prices", 6000);
      }
    }

    $("structureLabel").textContent = String(r.indicators.structureCode || "range").replace("-", " ").toUpperCase();
    const prof = A.tfProfile(meta.timeframe);
    $("tfHoldLabel").textContent = meta.timeframe ? `${meta.timeframe} — ${prof.hold}` : `Auto — ${prof.hold}`;

    $("analysisText").textContent = r.narrative;
    renderCalibNote(meta.pair || meta.assumedPairKey, r.confidence);
    renderProNote(r);
  }

  /* ---------------- chat ---------------- */
  function pushMsg(text, who) {
    const win = $("chatWindow");
    const div = document.createElement("div");
    div.className = "msg " + who;
    div.innerHTML = esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
    win.appendChild(div);
    win.scrollTop = win.scrollHeight;
    return div;
  }

  function botRespond(q) {
    const win = $("chatWindow");
    const typing = document.createElement("div");
    typing.className = "msg bot";
    typing.innerHTML = `<span class="typing"><span></span><span></span><span></span></span>`;
    win.appendChild(typing);
    win.scrollTop = win.scrollHeight;
    setTimeout(() => {
      typing.remove();
      pushMsg(C.reply(q), "bot");
    }, 550 + Math.random() * 500);
  }

  function sendChat() {
    const inp = $("chatInput");
    const q = inp.value.trim();
    if (!q) return;
    pushMsg(q, "user");
    inp.value = "";
    botRespond(q);
  }

  $("btnSend").addEventListener("click", sendChat);
  $("chatInput").addEventListener("keydown", e => { if (e.key === "Enter") sendChat(); });
  $("btnClearChat").addEventListener("click", () => { $("chatWindow").innerHTML = ""; initChat(); });

  function initChat() {
    pushMsg(`👋 Welcome to **Imperium-FX**! I'm Imperium AI, your forex co-pilot.\n\nI can analyze pairs, convert currencies, size positions, evaluate risk:reward and review your journal. Try a chip below or type anything.`, "bot");
    const chips = $("chatChips");
    chips.innerHTML = "";
    C.SUGGESTIONS.forEach(s => {
      const b = document.createElement("button");
      b.className = "chip"; b.textContent = s;
      b.addEventListener("click", () => { $("chatInput").value = s; sendChat(); });
      chips.appendChild(b);
    });
  }

  /* ---------------- tools ---------------- */
  function fillPairSelects() {
    const opts = F.MAJORS.map(m => `<option>${m.pair}</option>`).join("");
    $("psPair").innerHTML = opts; $("plPair").innerHTML = opts;
    const cOpts = F.CCY.map(c => `<option>${c}</option>`).join("");
    $("cvFrom").innerHTML = cOpts; $("cvTo").innerHTML = cOpts;
    $("cvFrom").value = "USD"; $("cvTo").value = "EUR";
  }

  $("btnPosSize").addEventListener("click", () => {
    const r = T.positionSize(
      parseFloat($("psBalance").value), parseFloat($("psRisk").value),
      parseFloat($("psEntry").value), parseFloat($("psStop").value), $("psPair").value);
    $("psOut").innerHTML = r.error ? `<span class="sl">${r.error}</span>` :
      `Risk amount: <b>$${r.riskAmount.toFixed(2)}</b> · Stop distance: <b>${r.stopPips} pips</b> · Pip value: <b>$${r.pipValUsd.toFixed(2)}/lot</b><br>➡️ Trade <span class="big">${r.lots}</span> lots (${r.units.toLocaleString()} units)${r.note ? `<br><span class="small muted">${r.note}</span>` : ""}`;
  });

  $("btnPL").addEventListener("click", () => {
    const r = T.profitLoss($("plPair").value, $("plDir").value.startsWith("BUY") ? "BUY" : "SELL",
      parseFloat($("plEntry").value), parseFloat($("plExit").value), parseFloat($("plLots").value));
    $("plOut").innerHTML = r.error ? `<span class="sl">${r.error}</span>` :
      `Move: <b>${r.pips} pips</b> ➡️ P/L: <span class="big ${r.win ? "tp" : "sl"}">${r.win ? "+" : ""}$${Math.abs(r.pnl).toFixed(2)}</span> ${r.win ? "✅" : "🔻"}`;
  });

  $("btnRR").addEventListener("click", () => {
    const r = T.riskReward(parseFloat($("rrEntry").value), parseFloat($("rrStop").value), parseFloat($("rrTp").value));
    $("rrOut").innerHTML = r.error ? `<span class="sl">${r.error}</span>` :
      `Risk : Reward = <span class="big">1 : ${r.rr}</span> (${r.dir})<br><span class="small">${r.verdict.txt}</span>`;
  });

  $("btnConvert").addEventListener("click", () => {
    const amt = parseFloat($("cvAmount").value);
    const from = $("cvFrom").value, to = $("cvTo").value;
    const r = F.convert(amt || 0, from, to);
    const unit = F.convert(1, from, to);
    $("cvOut").innerHTML = r == null ? `<span class="sl">Rates not loaded yet.</span>` :
      `<b>${(amt || 0).toLocaleString()} ${from} = <span class="big">${r.toLocaleString(undefined, { maximumFractionDigits: r < 10 ? 4 : 2 })} ${to}</span></b><br><span class="small muted">1 ${from} = ${unit != null ? unit.toFixed(unit < 10 ? 5 : 3) : "?"} ${to} · ${F.isLive() ? "🟢 live ECB reference" : "🟠 offline sample"}</span>`;
  });

  function renderSessions() {
    const now = new Date();
    $("clockNow").textContent = now.toLocaleTimeString() + " (your local time)";
    const ss = T.sessionStatus();
    $("sessionsGrid").innerHTML = ss.map(s => `
      <div class="session">
        <h4>${s.name} ${s.isOpen ? `<span class="badge-open">OPEN</span>` : `<span class="badge-closed">${s.weekend ? "WEEKEND" : "CLOSED"}</span>`}</h4>
        <div class="times">${s.localOpen} – ${s.localClose} ${s.tz}</div>
        <div class="bar"><div class="bar-fill" style="width:${(s.progress * 100).toFixed(0)}%"></div></div>
      </div>`).join("");
  }

  /* ---------------- journal ---------------- */
  $("btnAddTrade").addEventListener("click", () => {
    const pair = $("jPair").value.trim().toUpperCase();
    const entry = parseFloat($("jEntry").value), exit = parseFloat($("jExit").value) || null;
    const lots = parseFloat($("jLots").value) || 0.01;
    let pnl = parseFloat($("jPnl").value);
    if (isNaN(pnl)) {
      if (entry != null && exit != null) {
        const std = pair.replace("/", "");
        const maj = F.MAJORS.find(m => m.pair.replace("/", "") === std) || { pip: 4 };
        const dir = $("jDir").value;
        const pip = Math.pow(10, -maj.pip);
        const quote = std.slice(3);
        let pv = 100000 * (quote === "JPY" ? 0.01 : pip) * lots;
        const l = F.getLatest();
        if (l && quote !== "USD" && l.rates[quote]) pv = pv / l.rates[quote];
        pnl = (dir === "BUY" ? exit - entry : entry - exit) / pip * pv;
      } else pnl = null;
    }
    if (!pair || entry == null) { toast("Pair and entry price are required."); return; }
    J.addTrade({ pair: pair.includes("/") ? pair : pair.slice(0, 3) + "/" + pair.slice(3), dir: $("jDir").value, entry, exit, lots, pnl, notes: $("jNotes").value.trim() });
    ["jPair", "jEntry", "jExit", "jPnl", "jNotes"].forEach(id => $(id).value = "");
    renderJournal(); renderDashboard();
    toast("Trade logged ✓");
  });

  $("btnClearJournal").addEventListener("click", () => {
    if (confirm("Delete all journal entries?")) { J.clear(); renderJournal(); renderDashboard(); }
  });

  function renderScorecard() {
    const el = $("sigScorecard");
    if (!el) return;
    const s = J.outcomeStats();
    if (!s.resolved) {
      el.innerHTML = `<div class="muted small">No outcomes marked yet. Open the Dashboard, click a past BUY/SELL signal, and mark what happened (\ud83c\udfaf TP first / \ud83d\uded1 Stopped out / \u2796 Flat / \u270d\ufe0f Manual exit). Once \u226520 outcomes accumulate, this card compares Imperium's live delivery against its backtest promise \u2014 measured, not promised.</div>`;
      return;
    }
    const bandRows = s.bands.map(b => {
      const v = BT.deliveryVerdict(b.rate, b.n, b.claimLo);
      const pct = b.rate != null ? Math.round(b.rate * 100) + "%" : "\u2014";
      return `<tr><td>${esc(b.band)}</td><td>\u2265${b.claimLo}%</td><td><b>${pct}</b></td><td>n=${b.n}</td><td class="gate-${v}">${v}</td></tr>`;
    }).join("");
    el.innerHTML = `<div class="stats-mini">` +
      `<div class="mini"><div class="k">Resolved</div><div class="v">${s.resolved}</div></div>` +
      `<div class="mini"><div class="k">Plan delivered</div><div class="v">${s.winRate != null ? Math.round(s.winRate * 100) + "%" : "\u2014"}</div></div>` +
      `<div class="mini"><div class="k">Avg R</div><div class="v ${s.avgR > 0 ? "res-win" : s.avgR < 0 ? "res-loss" : ""}">${s.avgR != null ? (s.avgR > 0 ? "+" : "") + s.avgR + "R" : "\u2014"}</div></div>` +
      `<div class="mini"><div class="k">Still open</div><div class="v">${s.open}</div></div></div>` +
      `<div class="table-wrap"><table class="table"><thead><tr><th>Confidence band</th><th>Promise</th><th>Live delivery</th><th>Sample</th><th>Verdict</th></tr></thead><tbody>${bandRows}</tbody></table></div>` +
      `<div class="muted small">${s.rated < 20
        ? `\u23f3 Unmeasured so far: ${s.rated} rated outcome${s.rated === 1 ? "" : "s"} \u2014 a band needs n\u226520 before its verdict means anything.${s.unrated ? ` ${s.unrated} manual exit${s.unrated === 1 ? "" : "s"} missing a price (won't count until one is entered).` : ""}`
        : `\u2705 Measured \u2014 verdicts use the same claim-relative classifier as the delivery gate: pass = the band beat its own claim, close = within 5 points, low = below.`}</div>`;
  }

  function renderJournal() {
    const trades = J.load();
    const s = J.stats(trades);
    $("journalStats").innerHTML = `
      <div class="mini"><div class="k">Win rate</div><div class="v">${s.winRate != null ? s.winRate + "%" : "—"}</div></div>
      <div class="mini"><div class="k">Net P/L</div><div class="v ${s.pl >= 0 ? "res-win" : "res-loss"}">${fmtMoney(s.pl)}</div></div>
      <div class="mini"><div class="k">Profit factor</div><div class="v">${s.profitFactor == null ? "—" : s.profitFactor === Infinity ? "∞" : s.profitFactor}</div></div>
      <div class="mini"><div class="k">Trades (open)</div><div class="v">${s.total} (${s.open})</div></div>`;
    $("journalTable").querySelector("tbody").innerHTML = trades.length ? trades.map(t => {
      const res = t.pnl == null ? `<span class="res-open">OPEN</span>` : t.pnl >= 0 ? `<span class="res-win">WIN</span>` : `<span class="res-loss">LOSS</span>`;
      return `<tr><td class="muted small">${new Date(t.date).toLocaleDateString()}</td><td><b>${esc(t.pair)}</b></td><td>${esc(t.dir)}</td><td>${esc(t.entry)}</td><td>${t.exit != null ? esc(t.exit) : "—"}</td><td>${esc(t.lots)}</td><td class="${t.pnl == null ? "" : t.pnl >= 0 ? "res-win" : "res-loss"}">${t.pnl == null ? "—" : fmtMoney(t.pnl)}</td><td>${res}</td><td><button class="del-btn" data-del="${esc(t.id)}" title="delete">✕</button></td></tr>`;
    }).join("") : `<tr><td colspan="9" class="muted" style="text-align:center;padding:20px">No trades yet — log your first trade above. Journaling is what separates gamblers from traders.</td></tr>`;
    document.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", () => { J.removeTrade(Number(b.dataset.del)); renderJournal(); renderDashboard(); }));
    renderScorecard();
  }

  /* ---------------- economic calendar ---------------- */
  const CAL = window.FXLensCalendar;

  function fmtWhen(d) {
    return d.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) +
      `<span class="countdown"> · ${CAL.fmtCountdown(d)}</span>`;
  }

  function renderCalendar() {
    const impact = $("calImpact").value, ccy = $("calCurrency").value;
    const period = $("calPeriod") ? $("calPeriod").value : "all";
    const mode = CAL.getMode();

    const adv = CAL.dayAdvisory();
    const advEl = $("calAdvisory");
    const nextTxt = adv.next ? ` Next: <b>${esc(adv.next.title)}</b> (${esc(adv.next.currency)}) in <span class="countdown">${CAL.fmtCountdown(adv.next.date)}</span>.` : "";
    advEl.className = "advisory-" + adv.level.replace(/ /g, "");
    advEl.innerHTML = `<span class="advisory-badge">${adv.level}</span><br>${adv.text}${nextTxt}`;

    const nowMs = Date.now();
    const rows = CAL.getEvents({ impact, currency: ccy, period }).slice(0, 200);
    const pastCount = rows.filter(e => e.date < nowMs).length;
const modeTxt = mode === "live" ? "🟢 live · ForexFactory weekly feed"
      : mode === "cache" ? "🟡 cached ForexFactory feed (live fetch rate-limited — data still comprehensive)"
      : "🟠 curated fallback schedule (live feed unreachable)";
    $("calSource").textContent = modeTxt + " · " + rows.length + " event" + (rows.length === 1 ? "" : "s") + " in range" + (pastCount ? " · " + pastCount + " past" : "");
    $("calTable").querySelector("tbody").innerHTML = rows.length ? rows.map((e, i) => {
      const a = CAL.analyzeEvent(e);
      const approx = e.approx ? " ≈" : "";
      const isPast = e.date < nowMs;
      const whenCell = isPast
        ? `<td class="small">${e.date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} · ${e.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}<span class="countdown"> · past</span></td>`
        : `<td class="small">${fmtWhen(e.date)}${approx}</td>`;
      return `<tr${isPast ? ' style="opacity:.82"' : ""}>
        ${whenCell}
        <td><b>${esc(e.currency)}</b></td>
        <td>${esc(e.title)}</td>
        <td class="impact-${esc(e.impact)}">${esc(e.impact)}</td>
        <td>${e.forecast ? esc(e.forecast) : "—"}</td>
        <td>${e.previous ? esc(e.previous) : "—"}</td>
        <td>${e.actual ? `<b>${esc(e.actual)}</b>` : "—"}</td>
        <td><details class="insight"><summary>Expert brief<span class="vol-tag">Vol: ${a.vol}</span></summary>
          <b>Why it moves:</b> ${a.why}<br><br><b>How pros trade it:</b> ${a.trade}<br><br><b>Most affected:</b> ${a.pairs}<br><b>Typical move:</b> ${a.expect}</details></td>
      </tr>`;
    }).join("") : `<tr><td colspan="8" class="muted" style="text-align:center;padding:18px">No events match the filters — try a wider period.</td></tr>`;
  }

  /* ---------------- backtest lab ---------------- */
  const BT = window.FXLensBacktest;

  function trustVerdict(bandSum, breakeven) {
    if (bandSum.decided < 8) return { cls: "muted", txt: `not enough signals yet (${bandSum.decided} decided) — run a longer history` };
    const gap = bandSum.hitRate - breakeven;
    const hr = (bandSum.hitRate * 100).toFixed(1) + "%";
    if (gap >= 0.15) return { cls: "res-win", txt: `STRONG — ${hr} win rate, ${Math.round(gap * 100)} pts above breakeven` };
    if (gap >= 0.02) return { cls: "res-win", txt: `POSITIVE edge — ${hr} win rate vs ${(breakeven * 100).toFixed(1)}% breakeven` };
    if (gap >= -0.05) return { cls: "muted", txt: `MARGINAL — ${hr} win rate, right around breakeven` };
    return { cls: "res-loss", txt: `WEAK — ${hr} win rate is below breakeven; do not trust this band` };
  }

  function renderBacktest(r) {
    const el = $("btResults");
    const o = r.overall;
    if (!o.trades) {
      el.innerHTML = `<div class="empty-note">No directional signals fired on ${esc(r.pair)} in this period — the engine stayed flat. That is an honest result too.</div>`;
      return;
    }
    const hr = o.hitRate == null ? "—" : (o.hitRate * 100).toFixed(1) + "%";
    const exp = BT.expectancy(o, r.rr);
    const expTxt = exp == null ? "—" : (exp >= 0 ? "+" : "") + exp.toFixed(2) + "R";
    const expCls = exp != null && exp >= 0 ? "res-win" : "res-loss";
    let html = `<div class="sig-levels" style="margin:10px 0">
      <div class="sig-lv"><span>Signals fired</span><b>${o.trades}</b></div>
      <div class="sig-lv"><span>Decided (TP1 vs stop)</span><b>${o.decided}</b></div>
      <div class="sig-lv"><span>Hit rate (TP1 first)</span><b class="${o.hitRate != null && o.hitRate >= r.breakeven ? "res-win" : "res-loss"}">${hr}</b></div>
      <div class="sig-lv"><span>Engine's fixed R:R</span><b>1:${r.rr.toFixed(1)}</b></div>
      <div class="sig-lv"><span>Expectancy</span><b class="${expCls}">${expTxt}</b></div>
      <div class="sig-lv"><span>Breakeven hit rate</span><b>${(r.breakeven * 100).toFixed(1)}%</b></div>
      <div class="sig-lv"><span>Direction right after 10 bars</span><b>${r.directional && r.directional.rate != null ? (r.directional.rate * 100).toFixed(1) + "%" : "—"} <span class="muted small">(${r.directional ? r.directional.ok : 0}/${r.directional ? r.directional.total : 0})</span></b></div>
    </div>`;
    html += `<div class="box-label" style="margin:12px 0 6px">By confidence band — where to trust the engine</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Band</th><th>Trades</th><th>Wins</th><th>Losses</th><th>Hit rate</th><th>Expectancy</th><th>Verdict</th></tr></thead><tbody>` +
      r.bands.map(b => {
        const v = trustVerdict(b, r.breakeven);
        return `<tr><td><b>${esc(b.key)}</b></td><td>${b.trades}</td><td class="res-win">${b.wins}</td><td class="res-loss">${b.losses}</td><td>${b.hitRate == null ? "—" : (b.hitRate * 100).toFixed(1) + "%"}</td><td>${BT.expectancy(b, r.rr) == null ? "—" : (BT.expectancy(b, r.rr) >= 0 ? "+" : "") + BT.expectancy(b, r.rr).toFixed(2) + "R"}</td><td class="small ${v.cls}">${v.txt}</td></tr>`;
      }).join("") + `</tbody></table></div>`;
    html += `<div class="box-label" style="margin:12px 0 6px">By direction</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Action</th><th>Trades</th><th>Wins</th><th>Losses</th><th>Hit rate</th></tr></thead><tbody>` +
      r.actions.map(b => `<tr><td><b>${esc(b.key)}</b></td><td>${b.trades}</td><td class="res-win">${b.wins}</td><td class="res-loss">${b.losses}</td><td>${b.hitRate == null ? "—" : (b.hitRate * 100).toFixed(1) + "%"}</td></tr>`).join("") +
      `</tbody></table></div>`;
    if (r.regimes && r.regimes.buckets && Object.keys(r.regimes.buckets).length) {
      const order = ["trending", "mixed", "ranging", "low-vol", "high-vol", "trending · low-vol", "trending · high-vol", "mixed · low-vol", "mixed · high-vol", "ranging · low-vol", "ranging · high-vol"];
      const rows = order.filter(k => r.regimes.buckets[k]).map(k => {
        const b = r.regimes.buckets[k];
        return `<tr><td><b>${esc(k)}</b></td><td>${b.n}</td><td>${b.rate == null ? "—" : (b.rate * 100).toFixed(1) + "%"}</td></tr>`;
      }).join("");
      html += `<div class="box-label" style="margin:12px 0 6px">By regime — measured directional accuracy (diagnostic)</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Regime</th><th>Signals</th><th>Directional</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="muted small" style="margin-top:6px">Measured honestly at 26-year scale (n=46,274 pooled): the spread between regime slices is only ~4.6 points (trend + low-vol 50.7% vs range + low-vol 46.1%) and no regime approaches a 90% claim — regime conditioning is context, not a gate lever.</div>`;
    }
    if (r.adaptive) {
      const ad = r.adaptive;
      html += `<div class="box-label" style="margin:12px 0 6px">🎲 Pair-adaptive target — out-of-sample comparison</div>`;
      if (ad.enabled) {
        const hrA = ad.overall.hitRate == null ? "—" : (ad.overall.hitRate * 100).toFixed(1) + "%";
        const hrF = ad.fixedOverall.hitRate == null ? "—" : (ad.fixedOverall.hitRate * 100).toFixed(1) + "%";
        const expA = ad.expectancy == null ? "—" : (ad.expectancy >= 0 ? "+" : "") + ad.expectancy.toFixed(2) + "R";
        const expF = ad.fixedExpectancy == null ? "—" : (ad.fixedExpectancy >= 0 ? "+" : "") + ad.fixedExpectancy.toFixed(2) + "R";
        const better = ad.expectancy != null && ad.fixedExpectancy != null && ad.expectancy > ad.fixedExpectancy;
        html += `<div class="table-wrap"><table class="table"><thead><tr><th>Configuration</th><th>R:R</th><th>Decided</th><th>Hit rate</th><th>Expectancy</th></tr></thead><tbody>
          <tr><td><b>Fixed (current plan)</b></td><td>1:${ad.fixedRr.toFixed(1)}</td><td>${ad.fixedOverall.decided}</td><td>${hrF}</td><td class="${ad.fixedExpectancy != null && ad.fixedExpectancy >= 0 ? "res-win" : "res-loss"}">${expF}</td></tr>
          <tr><td><b>Adaptive — 1:${ad.targetR.toFixed(1)}</b></td><td>1:${ad.targetR.toFixed(1)}</td><td>${ad.overall.decided}</td><td>${hrA}</td><td class="${ad.expectancy != null && ad.expectancy >= 0 ? "res-win" : "res-loss"}">${expA}</td></tr>
        </tbody></table></div>
        <div class="muted small" style="margin-top:6px">${ad.note} ${better ? "The adaptive target improves expectancy on this pair." : "The adaptive target does not beat the fixed plan on this pair — keep the fixed plan."}</div>`;
      } else {
        html += `<div class="muted small" style="margin-top:6px">${esc(ad.note)}</div>`;
      }
    }
    if (r.confluence) {
      const cf = r.confluence;
      html += `<div class="box-label" style="margin:12px 0 6px">🕸 Multi-timeframe confluence — slow-trend veto</div>`;
      if (cf.enabled) {
        const fmtDir = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
        const fmtExp = v => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2) + "R";
        const b = cf.baseline, f = cf.filtered;
        const fBetter = f.expectancy != null && b.expectancy != null && f.expectancy > b.expectancy;
        html += `<div class="table-wrap"><table class="table"><thead><tr><th>Configuration</th><th>Signals</th><th>Dir. accuracy</th><th>Decided</th><th>Hit rate (1:6)</th><th>Expectancy</th></tr></thead><tbody>
          <tr><td><b>Baseline (fast window only)</b></td><td>${b.signals}</td><td>${fmtDir(b.dirRate)}</td><td>${b.overall.decided}</td><td>${b.overall.hitRate == null ? "—" : (b.overall.hitRate * 100).toFixed(1) + "%"}</td><td class="${b.expectancy != null && b.expectancy >= 0 ? "res-win" : "res-loss"}">${fmtExp(b.expectancy)}</td></tr>
          <tr><td><b>Confluence (fast + slow agree)</b></td><td>${f.signals}</td><td>${fmtDir(f.dirRate)}</td><td>${f.overall.decided}</td><td>${f.overall.hitRate == null ? "—" : (f.overall.hitRate * 100).toFixed(1) + "%"}</td><td class="${f.expectancy != null && f.expectancy >= 0 ? "res-win" : "res-loss"}">${fmtExp(f.expectancy)}</td></tr>
        </tbody></table></div>
        <div class="muted small" style="margin-top:6px">${esc(cf.note)} ${fBetter ? "The confluence filter improves expectancy — this is the configuration to trade." : "The confluence filter does not improve expectancy on this pair — the baseline stays."}</div>`;
      } else {
        html += `<div class="muted small" style="margin-top:6px">${esc(cf.note)}</div>`;
      }
    }
    if (r.eventRisk) {
      const er = r.eventRisk;
      html += `<div class="box-label" style="margin:12px 0 6px">📅 Event-aware risk — high-impact event veto</div>`;
      if (er.enabled) {
        const fmtDir = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
        const fmtExp = v => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2) + "R";
        const b = er.baseline, f = er.filtered;
        const eBetter = f.expectancy != null && b.expectancy != null && f.expectancy > b.expectancy;
        html += `<div class="table-wrap"><table class="table"><thead><tr><th>Configuration</th><th>Signals</th><th>Dir. accuracy</th><th>Decided</th><th>Hit rate (1:6)</th><th>Expectancy</th></tr></thead><tbody>
          <tr><td><b>Baseline (all signals)</b></td><td>${b.signals}</td><td>${fmtDir(b.dirRate)}</td><td>${b.overall.decided}</td><td>${b.overall.hitRate == null ? "—" : (b.overall.hitRate * 100).toFixed(1) + "%"}</td><td class="${b.expectancy != null && b.expectancy >= 0 ? "res-win" : "res-loss"}">${fmtExp(b.expectancy)}</td></tr>
          <tr><td><b>Event-filtered (veto ${er.preDays}d before events)</b></td><td>${f.signals}</td><td>${fmtDir(f.dirRate)}</td><td>${f.overall.decided}</td><td>${f.overall.hitRate == null ? "—" : (f.overall.hitRate * 100).toFixed(1) + "%"}</td><td class="${f.expectancy != null && f.expectancy >= 0 ? "res-win" : "res-loss"}">${fmtExp(f.expectancy)}</td></tr>
        </tbody></table></div>
        <div class="muted small" style="margin-top:6px">${esc(er.note)} ${eBetter ? "Avoiding the pre-event window improves expectancy on this pair." : "Avoiding the pre-event window does not improve expectancy on this pair — no extra edge measured."}</div>`;
      } else {
        html += `<div class="muted small" style="margin-top:6px">${esc(er.note)}</div>`;
      }
    }
    if (r.calibration) {
      const cal = r.calibration;
      html += `<div class="box-label" style="margin:12px 0 6px">🎚 Confidence calibration — does the displayed % deliver?</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Band</th><th>Claims at least</th><th>Signals</th><th>Direction right (10 bars)</th><th>Measured</th><th>Verdict</th></tr></thead><tbody>` +
        cal.bands.map(b => {
          const vTxt = { "too few": "too few signals — run a longer history", "overconfident": "OVERCONFIDENT — this band delivers far below its claim", "slightly high": "SLIGHTLY HIGH — trim the claim a little", "calibrated": "CALIBRATED — delivers what it claims", "underconfident": "UNDERCONFIDENT — delivers more than claimed" }[b.verdict] || b.verdict;
          const vCls = b.verdict === "calibrated" || b.verdict === "underconfident" ? "res-win" : b.verdict === "too few" ? "muted" : "res-loss";
          return `<tr><td><b>${esc(b.band)}</b></td><td>${b.claimedLo}%</td><td>${b.n}</td><td>${b.dirHits}/${b.n}</td><td>${b.dirRate == null ? "—" : (b.dirRate * 100).toFixed(1) + "%"}</td><td class="small ${vCls}">${vTxt}</td></tr>`;
        }).join("") + `</tbody></table></div>
        <div class="muted small" style="margin-top:6px">Measured against directional accuracy (price on the signaled side after 10 days) — not the 1:6 target rate, which no honest confidence number can promise. Overall directional accuracy: <b>${cal.overall == null ? "—" : (cal.overall * 100).toFixed(1) + "% (" + cal.dirHits + "/" + cal.total + ")"}</b>. The live verdict panel now shows these calibrated odds next to every signal.</div>`;
      const qual = cal.bands.filter(b => b.n >= (BT.GATE_MIN_N || 20) && b.dirRate != null && b.dirRate >= b.claimedLo / 100);
      html += `<div class="muted small" style="margin-top:4px">🎯 <b>Measured-claim delivery gate:</b> ${qual.length ? qual.map(b => esc(b.band) + " → " + (b.dirRate * 100).toFixed(1) + "% vs its " + b.claimedLo + "% claim (n=" + b.n + ")").join(" · ") + " — these band(s) beat their own claims; with the gate on, every other band is held to no-signal." : "no band beats its own claim on this window (n≥20) — with the gate on, this pair issues no signals."}</div>`;
    }
    html += `<div class="muted small" style="margin-top:10px">📉 ${o.timeouts} signal${o.timeouts === 1 ? "" : "s"} neither hit TP1 nor the stop within the 10-day hold — excluded from hit rate. Bars of history replayed: ${r.bars}. Signals on consecutive days overlap, so treat counts as a tendency, not independent samples.</div>`;
    el.innerHTML = html;
  }

  /* Tier 2 — optional intraday OHLC data source (key lives in localStorage only). */
  function initDataSources() {
    const box = $("dataSourceBox");
    if (!box || !window.FXLensIntraday) return;
    const ID = window.FXLensIntraday;
    const prov = $("dsProvider"), keyIn = $("dsKey"), st = $("dsStatus");
    prov.value = ID.getProvider();
    const refresh = () => {
      st.innerHTML = ID.hasKey()
        ? `✅ Key saved (provider: <b>${esc(ID.getProvider())}</b>) — stored only in this browser. Intraday resolutions are now available above.`
        : "No key set — Daily resolution works without one; intraday bars (1h / 15m) need a free key.";
    };
    $("btnDsSave").addEventListener("click", () => {
      ID.setProvider(prov.value);
      ID.setKey(keyIn.value);
      keyIn.value = "";
      refresh();
      toast(ID.hasKey() ? "API key saved to this browser — intraday backtests unlocked" : "Key was empty — nothing saved", 5000);
    });
    $("btnDsClear").addEventListener("click", () => {
      ID.setKey("");
      refresh();
      toast("API key cleared from this browser", 4000);
    });
    refresh();
  }

  async function runIntradayBacktest(pair, interval, strategy) {
    const ID = window.FXLensIntraday;
    const cfg = ID.INTERVALS[interval];
    const strat = strategy === "meanrev" ? "meanrev" : "trend";
    const stratLabel = strat === "meanrev" ? "mean-reversion strategy" : "trend engine";
    $("btStatus").innerHTML = `⏳ Fetching real ${interval} OHLC bars for <b>${esc(pair)}</b> (${esc(ID.getProvider())}) and replaying the ${stratLabel}…`;
    const r = strat === "meanrev" ? await BT.runIntradayMR(pair, interval) : await BT.runIntraday(pair, interval);
    $("btStatus").innerHTML = `✅ Intraday backtest complete for <b>${esc(pair)}</b> · ${stratLabel} · real ${interval} bars via ${esc(r.provider)} · timeframe ${esc(r.tf)}`;
    renderIntraday(r);
  }

  function renderIntraday(r) {
    const el = $("btResults");
    const o = r.overall;
    if (!o.trades) {
      el.innerHTML = `<div class="empty-note">No directional signals fired on ${esc(r.pair)} at the ${esc(r.interval)} resolution — the engine stayed flat. That is an honest result too.</div>`;
      return;
    }
    const hr = o.hitRate == null ? "—" : (o.hitRate * 100).toFixed(1) + "%";
    const exp = BT.expectancy(o, r.rr);
    const expTxt = exp == null ? "—" : (exp >= 0 ? "+" : "") + exp.toFixed(2) + "R";
    const expCls = exp != null && exp >= 0 ? "res-win" : "res-loss";
    const dir = r.directional;
    let html = `<div class="sig-levels" style="margin:10px 0">
      <div class="sig-lv"><span>Real OHLC bars replayed</span><b>${r.bars}</b></div>
      <div class="sig-lv"><span>Signals fired</span><b>${o.trades}</b></div>
      <div class="sig-lv"><span>Decided (stop vs target)</span><b>${o.decided}</b></div>
      <div class="sig-lv"><span>Hit rate (target first)</span><b class="${o.hitRate != null && o.hitRate >= r.breakeven ? "res-win" : "res-loss"}">${hr}</b></div>
      <div class="sig-lv"><span>Direction right (${r.interval} × ${r.trades.length ? Math.max(...r.trades.map(t => t.bars)) : 0} bars max)</span><b>${dir.rate == null ? "—" : (dir.rate * 100).toFixed(1) + "%"} <span class="muted small">(${dir.ok}/${dir.total})</span></b></div>
      <div class="sig-lv"><span>Plan R:R</span><b>1:${r.rr.toFixed(1)}</b></div>
      <div class="sig-lv"><span>Expectancy</span><b class="${expCls}">${expTxt}</b></div>
      <div class="sig-lv"><span>Breakeven hit rate</span><b>${(r.breakeven * 100).toFixed(1)}%</b></div>
    </div>`;
    if (r.bands && r.bands.length) {
      html += `<div class="box-label" style="margin:12px 0 6px">By confidence band — intraday</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Band</th><th>Trades</th><th>Wins</th><th>Losses</th><th>Hit rate</th><th>Verdict</th></tr></thead><tbody>` +
        r.bands.map(b => {
          const v = trustVerdict(b, r.breakeven);
          return `<tr><td><b>${esc(b.key)}</b></td><td>${b.trades}</td><td class="res-win">${b.wins}</td><td class="res-loss">${b.losses}</td><td>${b.hitRate == null ? "—" : (b.hitRate * 100).toFixed(1) + "%"}</td><td class="small ${v.cls}">${v.txt}</td></tr>`;
        }).join("") + `</tbody></table></div>`;
    }
    html += `<div class="muted small" style="margin-top:10px">📉 ${esc(r.note)} Timeouts excluded from hit rate. Intraday signals overlap heavily — treat counts as a tendency, not independent samples.</div>`;
    el.innerHTML = html;
  }

  function initBacktest() {
    const sel = $("btPair");
    if (!sel || !BT) return;
    sel.innerHTML = (F.MAJORS || []).map(m => `<option value="${m.pair}">${m.pair}</option>`).join("");
    initDataSources();
    $("btnBacktest").addEventListener("click", async () => {
      const pair = sel.value, res = ($("btRes") ? $("btRes").value : "daily-90");
      $("btResults").innerHTML = "";
      $("btnBacktest").disabled = true;
      $("btnBacktest").textContent = "⏳ Running…";
      try {
        if (res.startsWith("daily-")) {
          const days = Number(res.split("-")[1]) || 90;
          const deep = days >= 1825;
          $("btStatus").innerHTML = `⏳ Fetching ${deep ? "the full deep history" : days + " days"} of ${esc(pair)} history and replaying the engine…`;
          const r = await BT.run(pair, days);
          $("btStatus").innerHTML = `✅ Backtest complete for <b>${esc(pair)}</b> · daily reference rates since ${esc(r.firstDate)} (${r.bars} bars) · timeframe 1D`;
          renderBacktest(r);
        } else {
          if (!window.FXLensIntraday || !window.FXLensIntraday.hasKey()) {
            const ds = $("dataSourceBox"); if (ds) ds.open = true;
            $("btStatus").innerHTML = `⚠️ Intraday bars need an API key — paste a free one in the <b>Data source</b> box above (stored only in this browser), or switch back to Daily.`;
            return;
          }
          const strat = $("btStrategy") ? $("btStrategy").value : "trend";
          await runIntradayBacktest(pair, res, strat);
        }
      } catch (e) {
        $("btStatus").innerHTML = `⚠️ Backtest failed: ${esc(e.message)}`;
      } finally {
        $("btnBacktest").disabled = false;
        $("btnBacktest").textContent = "🧪 Run backtest";
      }
    });
    /* Walk-forward tuning: grid-search threshold × window × target on real OHLC bars. */
    const tuneBtn = $("btnTune");
    if (tuneBtn) tuneBtn.addEventListener("click", async () => {
      const pair = sel.value, res = ($("btRes") ? $("btRes").value : "daily-90");
      const out = $("btTuneResults");
      if (!res.startsWith("daily-")) {
        if (!window.FXLensIntraday || !window.FXLensIntraday.hasKey()) {
          const ds = $("dataSourceBox"); if (ds) ds.open = true;
          out.innerHTML = `<div class="muted small">⚠️ Tuning intraday settings needs an API key — add one in the Data source box above.</div>`;
          return;
        }
        tuneBtn.disabled = true;
        tuneBtn.textContent = "⏳ Tuning…";
        out.innerHTML = `<div class="muted small">⏳ Fetching bars and walking the grid forward…</div>`;
        try {
          const ID = window.FXLensIntraday;
          const bars = await ID.fetchOHLC(pair, res);
          const t = BT.tuneOHLC(bars, { interval: res });
          renderTune(t, pair, res);
        } catch (e) {
          out.innerHTML = `<div class="muted small">⚠️ Tuning failed: ${esc(e.message)}</div>`;
        } finally {
          tuneBtn.disabled = false;
          tuneBtn.textContent = "🎯 Tune settings";
        }
      } else {
        out.innerHTML = `<div class="muted small">Pick an intraday resolution (1h / 15m) to tune — daily settings are already measured over a full year.</div>`;
      }
    });
    /* Walk-forward model test on daily history: engine signals vs the subset the model agrees with. */
    const modelBtn = $("btnModel");
    if (modelBtn) modelBtn.addEventListener("click", async () => {
      const pair = sel.value;
      const out = $("btModelResults");
      const M = window.FXLensModel;
      if (!M || !M.walkForward) { out.innerHTML = `<div class="muted small">Model module not loaded.</div>`; return; }
      modelBtn.disabled = true;
      modelBtn.textContent = "⏳ Testing…";
      out.innerHTML = `<div class="muted small">⏳ Fetching 2 years of ${esc(pair)} history and walking the model forward (trains ~90 times)…</div>`;
      try {
        const s = await BT.fetchSeries(pair, 730);
        let usdC = null;
        try {
          const map = {};
          await Promise.all(BT.USD_BASKET.map(async b => { try { map[b.pair] = await BT.fetchSeries(b.pair, 730); } catch (e2) {} }));
          const idx = BT.buildUSDIndex(map);
          if (idx && idx.length) usdC = idx;
        } catch (e2) {}
        let cotZ = null;
        try {
          const COT2 = window.FXLensCOT;
          if (COT2 && COT2.fetchSeriesCcy && COT2.zFeature) {
            const rawP = String(pair || "").toUpperCase().replace(/[^A-Z]/g, "");
            const legs = rawP.length === 6 ? [rawP.slice(0, 3), rawP.slice(3)] : null;
            if (legs) {
              const lb = COT2.MARKETS[legs[0]] ? await COT2.fetchSeriesCcy(legs[0]) : null;
              const lq = COT2.MARKETS[legs[1]] ? await COT2.fetchSeriesCcy(legs[1]) : null;
              if (lb || lq) cotZ = COT2.zFeature(s.dates, lb, lq);
            }
          }
        } catch (e2) { cotZ = null; }
        const r = M.walkForward(s.closes, usdC, cotZ ? { cotZ } : undefined);
        renderModelTest(r, pair, out);
      } catch (e) {
        out.innerHTML = `<div class="muted small">⚠️ Model test failed: ${esc(e.message)}</div>`;
      } finally {
        modelBtn.disabled = false;
        modelBtn.textContent = "🤖 Test model";
      }
    });
  }

  function renderModelTest(r, pair, out) {
    if (!r || !r.base.n) { out.innerHTML = `<div class="muted small">Not enough history to walk the model forward on ${esc(pair)}.</div>`; return; }
    const bRate = r.base.n ? (r.base.ok / r.base.n * 100).toFixed(1) : "—";
    const kRate = r.kept.n ? (r.kept.ok / r.kept.n * 100).toFixed(1) : "—";
    const better = r.kept.n >= 30 && r.kept.ok / r.kept.n > r.base.ok / r.base.n;
    const cls = better ? "res-win" : "res-loss";
    out.innerHTML = `<div class="risk-note" style="margin-top:10px">
      <b>🤖 Walk-forward model — ${esc(pair)}</b> <span class="muted small">(2y daily · engine features + slow trend + USD index + COT positioning z · expanding train window · retrain every 5 bars · predictions only after 250 trained bars)</span>
      <div class="sig-levels" style="margin:8px 0">
        <div class="sig-lv"><span>Engine signals (all)</span><b>${bRate}% <span class="muted small">(n=${r.base.n})</span></b></div>
        <div class="sig-lv"><span>Signals the model agrees with</span><b class="${cls}">${kRate}% <span class="muted small">(n=${r.kept.n}, kept ${Math.round(100 * r.kept.n / r.base.n)}%)</span></b></div>
      </div>
      ${better
        ? `<div>✅ On this pair the model's agreement marks the better subset — the live analysis uses it as a veto (contradicting signals are held).</div>`
        : `<div>🛑 On this pair the model's agreement does <b>not</b> mark a better subset (or the sample is too small, n&lt;30). The live veto still applies — treat these results with that caution.</div>`}
    </div>`;
  }

  function renderTune(t, pair, interval) {
    const out = $("btTuneResults");
    if (!out) return;
    if (!t) { out.innerHTML = `<div class="muted small">Not enough bars to tune (need ≥150; got ${t === null ? "too few" : "—"}).</div>`; return; }
    const pct = v => v == null ? "—" : (v * 100).toFixed(1) + "%";
    const r2 = v => v == null ? "—" : (v >= 0 ? "+" : "") + v.toFixed(2) + "R";
    const v = BT.tuneVerdict(t);
    const rows = t.rows.slice().sort((a, b) => ((b.outS.expectancy || -9) - (a.outS.expectancy || -9)));
    let html = `<div class="box-label" style="margin:12px 0 6px">Walk-forward tuning — ${esc(pair)} · ${esc(interval)} · ${t.bars} bars · split ${t.splitIdx}/${t.bars} (train 70% / validate 30%)</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Threshold</th><th>Window</th><th>Target R</th><th>In-sample exp</th><th>OOS trades</th><th>OOS hit</th><th>OOS expectancy</th></tr></thead><tbody>` +
      rows.map(r => {
        const mark = r.isDefault ? " <span class=\"muted small\">(default)</span>" : (t.bestOOS && r === t.bestOOS ? " ⭐" : "");
        const oosCls = r.outS.expectancy != null && r.outS.expectancy >= 0 ? "res-win" : "res-loss";
        return `<tr${r.isDefault ? " style=\"font-weight:700\"" : ""}><td>±${r.th}</td><td>${r.window}</td><td>${r.targetR.toFixed(1)}</td><td>${r2(r.inS.expectancy)}</td><td>${r.outS.n}</td><td>${pct(r.outS.hitRate)}</td><td class="${oosCls}">${r2(r.outS.expectancy)}${mark}</td></tr>`;
      }).join("") + `</tbody></table></div>`;
    const vCls = v.verdict === "tuned" ? "res-win" : v.verdict === "no-edge" ? "res-loss" : "";
    html += `<div class="risk-note" style="margin-top:8px"><b class="${vCls}">${v.verdict === "tuned" ? "✅" : v.verdict === "no-edge" ? "🛑" : "➖"} ${v.verdict.toUpperCase()}:</b> ${esc(v.label)} Out-of-sample (OOS) is the only column that matters — in-sample wins on 400 bars are usually overfit. Configs with &lt;10 OOS trades are excluded from the verdict. ⭐ marks the best OOS config.</div>`;
    out.innerHTML = html;
  }

  function initCalendar() {
    $("calCurrency").innerHTML = `<option>All</option>` + CAL.CCYS.filter(c => c !== "All" && c !== "CNY").map(c => `<option>${c}</option>`).join("");
    $("calImpact").addEventListener("change", renderCalendar);
    $("calCurrency").addEventListener("change", renderCalendar);
    if ($("calPeriod")) $("calPeriod").addEventListener("change", renderCalendar);
    $("btnCalRefresh").addEventListener("click", async () => { toast("Refreshing calendar…"); await CAL.refresh(true); renderCalendar(); });
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    fillPairSelects();
    initChat();
    initCalendar();
    initBacktest();
    initAIVision();
    initProFilters();
    initDeliveryGate();
    initPairGate();
    updateTfHint();
    renderSessions();
    renderDashboard();
    await F.refresh();
    CAL.refresh().then(() => { if (currentView === "calendar") renderCalendar(); });
    F.startTicking(3000);
    F.refreshCrypto().then(renderCrypto);
    setInterval(() => F.refreshCrypto().then(renderCrypto), 60 * 1000);
    F.onChange(() => {
      if (currentView === "feeds") renderFeeds();
      else if (currentView === "dashboard") renderSnapshot();
      else if (currentView === "tools") { /* converter output refreshes on demand */ }
    });
    renderDashboard();
    if (currentView === "feeds") renderFeeds();
    setInterval(() => { F.refresh().then(() => { if (currentView === "feeds") renderFeeds(); else renderSnapshot(); }); }, 60 * 1000);
    setInterval(renderSessions, 30 * 1000);
  }

  boot();
})();
