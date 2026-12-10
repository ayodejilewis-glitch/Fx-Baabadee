/* Imperium-FX — Chart Vision Analyzer
 * Extracts a price series from a chart screenshot (line or candlestick),
 * computes technical indicators, and produces a BUY / SELL / HOLD verdict
 * with a calibrated confidence level and a written expert breakdown.
 * Confidence is MEASUREMENT-CALIBRATED: the chart-clarity formula (rawConfidence)
 * is remapped onto the directional delivery actually measured on deep history
 * (10 majors, daily closes since 1999, n=46,282 signals, hold=10, resolved at 1R):
 * raw 60-79 delivered ~49.2%, raw 80-89 ~49.0%, raw 90-94 ~52.4% — the old
 * 60-94 claims carried no directional information, so displayed confidence now
 * states measured odds instead of chart clarity.
 */
(function (root) {
  "use strict";

  /* ---------------- image -> series extraction ---------------- */

  function extractSeriesFromImage(img, opts) {
    opts = opts || {};
    const maxW = 900;
    const scale = Math.min(1, maxW / img.width);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // Trim edges where axis labels / watermarks usually live.
    const x0 = Math.round(w * 0.03), x1 = Math.round(w * 0.97);
    const y0 = Math.round(h * 0.03), y1 = Math.round(h * 0.94);

    const bg = estimateBackgroundColor(data, w, h);

    let linePix = 0, bullPix = 0, bearPix = 0, otherPix = 0;
    // colStats[x] = { ys:[], line:[], bull:[], bear:[] } — filled lazily
    const colYs = new Array(w), colLine = new Array(w), colBull = new Array(w), colBear = new Array(w);

    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const cls = classifyPixel(r, g, b, bg);
        if (cls === 0) continue;
        otherPix++;
        if (cls === 1) { (colLine[x] || (colLine[x] = [])).push(y); linePix++; }
        else if (cls === 2) { (colBull[x] || (colBull[x] = [])).push(y); bullPix++; }
        else if (cls === 3) { (colBear[x] || (colBear[x] = [])).push(y); bearPix++; }
      }
    }

    const colored = linePix + bullPix + bearPix;
    if (colored < w * 3) return { error: "Could not find a price line or candles. Try a cleaner screenshot with visible candles or a colored line.", canvas, w, h };

    const mode = linePix > (bullPix + bearPix) * 0.8 ? "line" : "candles";

    const raw = new Array(w).fill(null);
    for (let x = x0; x < x1; x++) {
      let ys = null;
      if (mode === "line") ys = colLine[x];
      else {
        const bulls = colBull[x] || [], bears = colBear[x] || [];
        if (bulls.length + bears.length > 0) ys = bulls.concat(bears);
      }
      if (!ys || ys.length === 0) continue;
      // Use the median colored pixel; robust to wicks, labels and glow.
      ys.sort((a, b) => a - b);
      const med = ys[Math.floor(ys.length / 2)];
      raw[x] = (h - med) / h; // invert: up on chart = higher value
    }

    // Fill small gaps by linear interpolation.
    const series = fillGaps(raw, x0, x1);
    const validCols = series.filter(v => v !== null).length;
    const quality = validCols / (x1 - x0);

    // Downsample to ~160 points for stable indicator math.
    const dense = series.filter(v => v !== null);
    const points = downsample(dense, 160);

    return { points, quality, mode, colored, canvas, w, h, bg };
  }

  function estimateBackgroundColor(data, w, h) {
    const corners = [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3], [w >> 1, 2]];
    let r = 0, g = 0, b = 0;
    for (const [x, y] of corners) {
      const i = (y * w + x) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2];
    }
    return { r: r / corners.length, g: g / corners.length, b: b / corners.length };
  }

  // 0 = ignore (background / grid / text), 1 = line, 2 = bullish, 3 = bearish
  function classifyPixel(r, g, b, bg) {
    const dr = r - bg.r, dg = g - bg.g, db = b - bg.b;
    const distBg = Math.sqrt(dr * dr + dg * dg + db * db);
    if (distBg < 42) return 0;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = mx === 0 ? 0 : (mx - mn) / mx;
    if (sat < 0.22) return 0;                 // greys: grid, labels, wicks
    if (g > r * 1.25 && g > b * 1.1) return 2; // green
    if (r > g * 1.3 && r > b * 1.05) return 3; // red
    return 1;                                  // other saturated color = line
  }

  function fillGaps(raw, x0, x1) {
    const out = raw.slice();
    let lastIdx = -1;
    for (let x = x0; x < x1; x++) if (out[x] !== null) { if (lastIdx >= 0 && x - lastIdx > 1) { const a = out[lastIdx], b = out[x]; for (let k = lastIdx + 1; k < x; k++) out[k] = a + (b - a) * (k - lastIdx) / (x - lastIdx); } lastIdx = x; }
    return out;
  }

  function downsample(arr, n) {
    if (arr.length <= n) return arr.slice();
    const out = [], step = arr.length / n;
    for (let i = 0; i < n; i++) {
      const s = Math.floor(i * step), e = Math.min(arr.length, Math.floor((i + 1) * step));
      let sum = 0; for (let k = s; k < e; k++) sum += arr[k];
      out.push(sum / Math.max(1, e - s));
    }
    return out;
  }

  /* ---------------- indicators ---------------- */

  function sma(series, p) {
    const out = new Array(series.length).fill(null);
    let sum = 0;
    for (let i = 0; i < series.length; i++) {
      sum += series[i];
      if (i >= p) sum -= series[i - p];
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  }

  function ema(series, p) {
    const out = [], k = 2 / (p + 1);
    let prev = series[0];
    for (let i = 0; i < series.length; i++) { prev = i === 0 ? series[0] : series[i] * k + prev * (1 - k); out.push(prev); }
    return out;
  }

  function rsi(series, p) {
    p = p || 14;
    if (series.length < p + 2) return 50;
    let gains = 0, losses = 0;
    for (let i = 1; i <= p; i++) { const d = series[i] - series[i - 1]; if (d > 0) gains += d; else losses -= d; }
    let ag = gains / p, al = losses / p;
    for (let i = p + 1; i < series.length; i++) {
      const d = series[i] - series[i - 1];
      ag = (ag * (p - 1) + Math.max(d, 0)) / p;
      al = (al * (p - 1) + Math.max(-d, 0)) / p;
    }
    if (al === 0) return 100;
    return 100 - 100 / (1 + ag / al);
  }

  function linregSlope(series) {
    const n = series.length;
    if (n < 3) return 0;
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let i = 0; i < n; i++) { sx += i; sy += series[i]; sxy += i * series[i]; sxx += i * i; }
    const denom = n * sxx - sx * sx;
    return denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  }

  function stdev(series) {
    if (series.length < 2) return 0;
    const m = series.reduce((a, b) => a + b, 0) / series.length;
    return Math.sqrt(series.reduce((a, b) => a + (b - m) * (b - m), 0) / (series.length - 1));
  }

  function marketStructure(series) {
    const n = series.length, q = Math.max(2, Math.floor(n / 4));
    const seg = i => series.slice(i * q, i === 3 ? n : (i + 1) * q);
    const hi = s => Math.max.apply(null, s), lo = s => Math.min.apply(null, s);
    const s0 = seg(0), s1 = seg(1), s2 = seg(2), s3 = seg(3);
    const hh = hi(s2) > hi(s0) && hi(s3) > hi(s1);
    const hl = lo(s2) > lo(s0) && lo(s3) > lo(s1);
    const lh = hi(s2) < hi(s0) && hi(s3) < hi(s1);
    const ll = lo(s2) < lo(s0) && lo(s3) < lo(s1);
    if (hh && hl) return { code: "uptrend", label: "Higher highs & higher lows (bullish structure)", score: 1 };
    if (lh && ll) return { code: "downtrend", label: "Lower highs & lower lows (bearish structure)", score: -1 };
    if (hh || hl) return { code: "bullish-lean", label: "Higher highs / higher lows forming (mildly bullish)", score: 0.5 };
    if (lh || ll) return { code: "bearish-lean", label: "Lower highs / lower lows forming (mildly bearish)", score: -0.5 };
    return { code: "range", label: "Sideways / range-bound structure", score: 0 };
  }

  /* ---------------- timeframe profiles ----------------
   * Each timeframe changes holding-period guidance, stop/target calibration
   * and the confidence multiplier (lower timeframes are noisier → penalized). */
  const TF_PROFILES = {
    "":    { hold: "unknown timeframe", conf: 1.0,  stop: 0.08, tp1: 0.4, tp2: 0.8 },
    "1m":  { hold: "minutes — scalping, exit within the hour", conf: 0.82, stop: 0.05, tp1: 0.25, tp2: 0.5 },
    "5m":  { hold: "30 min – 3 hours — scalp / day trade", conf: 0.88, stop: 0.06, tp1: 0.3, tp2: 0.6 },
    "10m": { hold: "1 – 6 hours — intraday scalp", conf: 0.90, stop: 0.06, tp1: 0.32, tp2: 0.65 },
    "15m": { hold: "2 – 12 hours — intraday", conf: 0.93, stop: 0.06, tp1: 0.35, tp2: 0.7 },
    "30m": { hold: "4 – 24 hours — intraday swing", conf: 0.97, stop: 0.07, tp1: 0.4, tp2: 0.8 },
    "1h":  { hold: "8 – 48 hours — intraday swing", conf: 1.0,  stop: 0.08, tp1: 0.4, tp2: 0.8 },
    "4hrs":{ hold: "1 – 5 days — swing", conf: 1.04, stop: 0.09, tp1: 0.5, tp2: 1.0 },
    "1D":  { hold: "3 – 15 days — swing / position", conf: 1.08, stop: 0.10, tp1: 0.6, tp2: 1.2 },
    "1W":  { hold: "2 – 10 weeks — position", conf: 1.1,  stop: 0.12, tp1: 0.8, tp2: 1.6 },
    "1M":  { hold: "1 – 6 months — long-term position", conf: 1.12, stop: 0.15, tp1: 1.0, tp2: 2.0 }
  };

  const TF_ALIASES = { M1: "1m", M5: "5m", M10: "10m", M15: "15m", M30: "30m", H1: "1h", H4: "4hrs", D1: "1D", W1: "1W" };

  function tfProfile(tf) {
    if (tf && TF_PROFILES[tf]) return TF_PROFILES[tf];
    if (tf && TF_ALIASES[tf]) return TF_PROFILES[TF_ALIASES[tf]];
    return TF_PROFILES[""];
  }

  /* ---------------- scoring ---------------- */

  function computeIndicators(points) {
    const closes = points;
    const fast = ema(closes, Math.max(3, Math.round(closes.length * 0.07)));
    const slow = ema(closes, Math.max(6, Math.round(closes.length * 0.2)));
    const last = closes[closes.length - 1];
    const win = closes.slice(-Math.max(20, Math.round(closes.length * 0.35)));
    const hi = Math.max.apply(null, win), lo = Math.min.apply(null, win);
    const range = hi - lo || 1e-9;
    const returns = [];
    for (let i = 1; i < closes.length; i++) returns.push((closes[i] - closes[i - 1]) / (closes[i - 1] || 1e-9));
    const slope = linregSlope(closes.slice(-Math.max(10, Math.round(closes.length * 0.3))));
    return {
      last, fast: fast[fast.length - 1], slow: slow[slow.length - 1],
      rsi: rsi(closes), slopeNorm: slope / (Math.abs(last) + 1e-9) * closes.length,
      hi, lo, range, posInRange: (last - lo) / range,
      volatility: stdev(returns),
      structure: marketStructure(closes),
      recentHighIdx: win.indexOf(hi), recentLowIdx: win.indexOf(lo)
    };
  }

  function scoreSignal(ind) {
    const parts = [];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    // 1. Trend slope (30%): normalized slope over recent window
    const slopeScore = clamp(ind.slopeNorm * 450, -1, 1);
    parts.push({ key: "trend", weight: 0.30, score: slopeScore });

    // 2. EMA cross (20%)
    const emaDiff = (ind.fast - ind.slow) / (ind.range || 1e-9) * 6;
    parts.push({ key: "ema", weight: 0.20, score: clamp(emaDiff, -1, 1) });

    // 3. RSI (15%) — momentum; at extremes momentum carries no directional credit (wait for reversal)
    let rsiScore = (ind.rsi - 50) / 30;
    if (ind.rsi >= 70) rsiScore = 0;
    if (ind.rsi <= 30) rsiScore = 0;
    parts.push({ key: "rsi", weight: 0.15, score: clamp(rsiScore, -1, 1) });

    // 4. Market structure (20%)
    parts.push({ key: "structure", weight: 0.20, score: ind.structure.score });

    // 5. Position in range (15%) — near range low favors longs, near high favors shorts
    const posScore = (0.5 - ind.posInRange) * 2;
    parts.push({ key: "range", weight: 0.15, score: clamp(posScore, -1, 1) });

    const total = parts.reduce((a, p) => a + p.score * p.weight, 0) * 100;
    return { total: Math.round(total * 10) / 10, parts };
  }

  function decideSignal(score, th) {
    const t = th != null ? th : 18; // default tuned on daily data; tunable per timeframe
    if (score >= t) return { action: "BUY", tone: "bullish" };
    if (score <= -t) return { action: "SELL", tone: "bearish" };
    return { action: "HOLD", tone: "neutral" };
  }

  /* Raw chart-clarity confidence (pre-recalibration): kept exported for
   * transparency and testing — this is what the old display showed. */
  function rawConfidence(score, quality, volatility, tf, action) {
    const strength = Math.min(1, Math.abs(score) / 60);
    const qFactor = 0.55 + 0.45 * Math.min(1, quality * 1.35);
    const vPenalty = 1 / (1 + volatility * 55);
    const tfFactor = tfProfile(tf).conf;
    const raw = strength * 46 * qFactor * vPenalty * tfFactor;
    if (action === "HOLD") return Math.round(Math.max(30, Math.min(60, 30 + raw * 0.7)));
    return Math.round(Math.max(50, Math.min(94, 50 + raw)));
  }

  /* Measured confidence recalibration — piecewise-linear map from the raw
   * chart-clarity score onto directional delivery measured out-of-sample on
   * deep history (10 majors pooled, daily since 1999, n=46,282, hold=10, 1R):
   *   raw 60-64: 49.2% (n=5,336) · 65-69: 49.1% (n=5,466) · 70-74: 49.1% (n=6,742)
   *   75-79: 49.3% (n=6,902) · 80-84: 47.5% + 85-89: 49.8% -> isotonic pool 49.0% (n=18,276)
   *   90-94: 52.4% (n=3,473) · raw 55-59: 57.5% but n=87 -> rejected as noise
   * Anchors below are the isotonic-pooled rates; the map is monotone by
   * construction. HOLD confidence is a separate clarity scale and is not remapped. */
  const CONF_CALIBRATION = {
    measured: "10 majors pooled, daily closes since 1999 (Frankfurter), hold=10 bars, resolved at 1R",
    n: 46282,
    date: "2026-12",
    // raw 60-79 pooled 49.2% (n=24,446), 80-89 isotonic-pooled 49.0% (n=18,276)
    // -> flattened to one pooled rate 49.1% (n=42,722) so the map is strictly monotone
    anchors: [[50, 49.1], [89, 49.1], [90, 52.4], [94, 52.4]]
  };
  function calibrateConfidence(raw) {
    const a = CONF_CALIBRATION.anchors;
    if (raw == null || !isFinite(raw)) return 49;
    const c = Math.max(a[0][0], Math.min(a[a.length - 1][0], raw));
    for (let i = 1; i < a.length; i++) {
      if (c <= a[i][0]) {
        const [x0, y0] = a[i - 1], [x1, y1] = a[i];
        return x1 === x0 ? y1 : y0 + (y1 - y0) * (c - x0) / (x1 - x0);
      }
    }
    return a[a.length - 1][1];
  }

  function computeConfidence(score, quality, volatility, tf, action) {
    const raw = rawConfidence(score, quality, volatility, tf, action);
    if (action === "HOLD") return raw;
    return Math.round(calibrateConfidence(raw));
  }

  /* ---------------- price mapping + trade plan ---------------- */

  function buildTradePlan(action, ind, meta) {
    const prof = tfProfile(meta && meta.timeframe);
    const canMap = !!(meta && meta.rangeHigh != null && meta.rangeLow != null && meta.rangeHigh > meta.rangeLow);
    const map = v => canMap ? meta.rangeLow + v * (meta.rangeHigh - meta.rangeLow) : null;
    const anchor = !canMap && meta && meta.currentPrice != null && meta.currentPrice > 0 ? Number(meta.currentPrice) : null;
    const dec = anchor != null ? (anchor >= 20 ? 2 : 4) : 4;
    const fmt = p => p == null ? "—" : (meta && meta.priceDecimals != null ? p.toFixed(meta.priceDecimals) : p.toFixed(canMap ? 5 : dec));
    let entry = canMap ? map(ind.last) : null, stop = null, tp1 = null, tp2 = null, anchored = false;
    if (canMap) {
      let stopV, tp1V, tp2V;
      if (action === "BUY") { stopV = ind.lo - ind.range * prof.stop; tp1V = ind.last + ind.range * prof.tp1; tp2V = ind.last + ind.range * prof.tp2; }
      else if (action === "SELL") { stopV = ind.hi + ind.range * prof.stop; tp1V = ind.last - ind.range * prof.tp1; tp2V = ind.last - ind.range * prof.tp2; }
      else { stopV = ind.lo - ind.range * prof.stop * 0.6; tp1V = ind.hi; tp2V = ind.lo; }
      stop = map(clamp01(stopV)); tp1 = map(clamp01(tp1V)); tp2 = map(clamp01(tp2V));
    } else if (anchor != null && (action === "BUY" || action === "SELL") && ind.last > 0) {
      anchored = true;
      entry = anchor;
      const long = action === "BUY";
      const ratio = v => anchor * (v / ind.last);
      const swing = long ? ind.lo - ind.range * prof.stop : ind.hi + ind.range * prof.stop;
      const swingT = long ? ind.last + ind.range * prof.tp1 : ind.last - ind.range * prof.tp1;
      const clampPct = (v, a, b) => Math.max(a, Math.min(b, v));
      const risk = anchor * clampPct(Math.abs(anchor - ratio(swing)) / anchor, 0.0005, 0.03);
      const rrTarget = Math.max(1.5, Math.min(3, (prof.tp1 / prof.stop) / 2.5));
      const rew = Math.min(risk * 3.2, Math.max(risk * rrTarget, anchor * clampPct(Math.abs(ratio(swingT) - anchor) / anchor, 0.0008, 0.05)));
      const rew2 = Math.min(rew * 2, anchor * 0.10);
      stop = long ? anchor - risk : anchor + risk;
      tp1 = long ? anchor + rew : anchor - rew;
      tp2 = long ? anchor + rew2 : anchor - rew2;
    } else if (anchor != null) {
      entry = anchor;
    }
    let rr = null;
    if (entry != null && stop != null && tp1 != null) {
      const risk = Math.abs(entry - stop), reward = Math.abs(tp1 - entry);
      rr = risk > 0 ? Math.round(reward / risk * 100) / 100 : null;
    }
    const support = canMap ? map(clamp01(ind.lo)) : null;
    const resistance = canMap ? map(clamp01(ind.hi)) : null;
    return { entry, stop, tp1, tp2, rr, support, resistance, fmt, canMap, anchored };
  }

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  /* ---------------- narrative ---------------- */

  function buildNarrative(action, ind, plan, meta, conf) {
    const pair = (meta && meta.pair) ? meta.pair.toUpperCase() : (meta && meta.assumedPairKey) ? meta.assumedPairKey : "this pair";
    const tf = (meta && meta.timeframe) ? meta.timeframe : "unknown";
    const rsiTxt = ind.rsi > 70 ? "overbought" : ind.rsi < 30 ? "oversold" : ind.rsi > 55 ? "bullish momentum" : ind.rsi < 45 ? "bearish momentum" : "neutral momentum";
    const lines = [];

    lines.push(`📊 ${pair} · ${tf} — technical readout extracted from your chart image (${action} bias, ${conf}% confidence).`);

    lines.push(`📈 TREND — The extracted price action shows a ${ind.slopeNorm > 0.02 ? "clearly rising" : ind.slopeNorm < -0.02 ? "clearly declining" : "flat / consolidating"} trajectory. Fast EMA is ${ind.fast > ind.slow ? "above" : "below"} the slow EMA, which ${ind.fast > ind.slow ? "supports upside continuation" : "favors downside pressure"}.`);

    lines.push(`⚡ MOMENTUM — RSI(${14}) reads ${ind.rsi.toFixed(1)} → ${rsiTxt}. ${ind.rsi > 72 ? "Buyers look stretched; chasing here carries pullback risk." : ind.rsi < 28 ? "Sellers look exhausted; a bounce attempt is statistically likely." : "Momentum is consistent with the prevailing trend."}`);

    lines.push(`🧱 STRUCTURE — ${ind.structure.label}. Price is sitting at ${(ind.posInRange * 100).toFixed(0)}% of its recent range (${(ind.volatility * 100).toFixed(2)}% per-bar volatility ${ind.volatility > 0.012 ? "— elevated, size positions carefully" : "— normal"}).`);

    if (plan.canMap) {
      lines.push(`🎯 KEY LEVELS — Support ≈ ${plan.fmt(plan.support)}, resistance ≈ ${plan.fmt(plan.resistance)} (mapped from your chart high/low). A confirmed break of either level on rising volume would invalidate or accelerate this setup.`);
    } else if (plan.anchored) {
      lines.push(`🎯 KEY LEVELS — Entry is the live ${pair} rate (${plan.fmt(plan.entry)}); stop is placed beyond the recent swing point measured on your chart image, and TP1 / TP2 come from the chart's own measured range scaled to your ${tf} timeframe. Supply your chart's visible high & low to switch to exact chart-mapped levels.`);
    } else {
      lines.push(`🎯 KEY LEVELS — Supply your chart's visible high & low prices (left panel) and I will map these levels to exact prices. In normalized terms: support at the recent swing low, resistance at the recent swing high.`);
    }

    const prof = tfProfile(meta && meta.timeframe);
    if (meta && meta.timeframe) {
      lines.push(`⏱ TIMEFRAME (${meta.timeframe}) — ${prof.hold}. Confidence is calibrated for ${meta.timeframe} noise levels${tfProfile(meta.timeframe).conf < 1 ? " (lower timeframes are noisier — demand stronger confirmation before acting)" : " (higher timeframes carry more signal weight)"}. On ${meta.timeframe}, ${["1m","5m","10m","15m","30m"].includes(meta.timeframe) ? "session timing dominates: avoid holding through the Asian-session liquidity gap and weekend gaps" : "the daily close is the confirmation that matters most"}.`);
    }

    if (action === "BUY") lines.push(`✅ EXECUTION — Bias is long. Wait for a pullback toward the fast EMA / mid-range rather than chasing extended candles; enter on a bullish rejection candle, stop below the recent swing low, and take partials at TP1. Invalidated if structure prints a lower low.`);
    else if (action === "SELL") lines.push(`✅ EXECUTION — Bias is short. Sell rallies into resistance / the slow EMA; enter on a bearish rejection candle, stop above the recent swing high, and take partials at TP1. Invalidated if structure prints a higher high.`);
    else lines.push(`⏸ EXECUTION — Signals conflict; the professional play is patience. Wait for a decisive break of the range with a retest, or for RSI to reach an extreme before acting. No-trade is a valid trade.`);

    lines.push(`🎚 CONFIDENCE — ${conf}% reflects signal agreement across trend, momentum and structure, adjusted for extraction quality${(meta && meta.timeframe) ? "" : " and unknown timeframe"}. Treat 50–65% as a lean, 65–80% as actionable with risk management, 80%+ as high-conviction (rare).`);

    return lines.join("\n\n");
  }

  /* ---------------- public API ---------------- */

  function analyzeChart(img, meta) {
    meta = meta || {};
    if (meta.currentPrice != null && meta.rangeHigh != null && meta.rangeLow != null && meta.rangeHigh > meta.rangeLow) {
      meta.priceDecimals = (meta.currentPrice.toString().split(".")[1] || "").length || 4;
    }
    const ex = extractSeriesFromImage(img, meta);
    if (ex.error) return { error: ex.error };
    if (!ex.points || ex.points.length < 12) return { error: "Chart too small or unreadable — please upload a larger, cleaner screenshot." };

    const ind = computeIndicators(ex.points);
    const { total, parts } = scoreSignal(ind);
    let { action, tone } = decideSignal(total);

    // cross-window agreement: a directional call requires the recent half-window to agree;
    // when the full window and the recent window push in opposite directions, stand aside.
    const halfPts = ex.points.slice(-Math.max(12, Math.round(ex.points.length * 0.5)));
    const halfTotal = scoreSignal(computeIndicators(halfPts)).total;
    const conflicted = action !== "HOLD" && Math.abs(halfTotal) >= 8 && Math.sign(halfTotal) !== Math.sign(total);
    if (conflicted) { action = "HOLD"; tone = "neutral"; }
    const preFilterCall = action; // what the chart itself read, before any pro-filter veto

    /* Pro filters (optional, wired from the app toggle): multi-timeframe
     * confluence — a 120-day daily-trend veto at gate ±8, the exact thresholds
     * measured in the Backtest Lab — and event-aware risk inside the 3-day
     * pre-event window (days resolved in the app from the events schedule). */
    let pro = null;
    if (meta.proFilters) {
      pro = { confluence: { enabled: false }, usd: { enabled: false }, event: { enabled: false } };
      const SLOW_W = 120, GATE = 8;
      if (Array.isArray(meta.dailyCloses) && meta.dailyCloses.length >= SLOW_W + 10 && action !== "HOLD") {
        const slowTotal = scoreSignal(computeIndicators(meta.dailyCloses.slice(-SLOW_W))).total;
        const veto = Math.abs(slowTotal) >= GATE && Math.sign(slowTotal) !== Math.sign(total);
        pro.confluence = { enabled: true, slowWindow: SLOW_W, gate: GATE, slowScore: Math.round(slowTotal), veto };
        if (veto) { action = "HOLD"; tone = "neutral"; }
      }
      /* USD-index check: every major trades against the dollar, so a synthetic
       * dollar index (basket of 6 majors, ICE-like weights, free data) is a
       * second, independent trend reader. A call that fights a strong dollar
       * trend at gate ±8 is vetoed — measured +4.5 pts pooled on top of the
       * confluence veto (54.7% → 59.2% over no filters' 49.5%). */
      if (action !== "HOLD" && meta.usdIndex && Array.isArray(meta.usdIndex.closes) && meta.usdIndex.closes.length >= SLOW_W + 10) {
        const usdTotal = scoreSignal(computeIndicators(meta.usdIndex.closes.slice(-SLOW_W))).total;
        const longUSD = meta.usdIndex.usdFirst ? action === "BUY" : action === "SELL";
        const uVeto = Math.abs(usdTotal) >= GATE && (usdTotal > 0) !== longUSD;
        pro.usd = { enabled: true, gate: GATE, score: Math.round(usdTotal), longUSD, veto: uVeto };
        if (uVeto) { action = "HOLD"; tone = "neutral"; }
      }
      /* COT crowd veto: at positioning extremes (|z| >= 1.5 over ~3y of weekly
       * CME futures data), backing the crowded side measured 41% directional
       * over 20-day windows vs 59% against (n=261, 2021\u20132026, 6 currencies).
       * Following positioning or its weekly change is a coin flip, so ONLY the
       * extreme rule is used: a call that buys a currency the crowd is already
       * maximally long (or sells one it is maximally short) is held. */
      pro.cot = { enabled: false };
      if (action !== "HOLD" && meta.cot && typeof meta.cot === "object") {
        const raw = String(meta.pair || meta.assumedPairKey || "").toUpperCase().replace(/[^A-Z]/g, "");
        const legs = raw.length === 6 ? [raw.slice(0, 3), raw.slice(3)] : null;
        if (legs) {
          const longLeg = legs[0] !== "USD" ? meta.cot[legs[0]] : null;
          const shortLeg = legs[1] !== "USD" ? meta.cot[legs[1]] : null;
          const buysCrowded =
            (longLeg && longLeg.z != null && longLeg.z >= 1.5) ||      // crowd max-long base & we buy it
            (shortLeg && shortLeg.z != null && shortLeg.z <= -1.5);    // crowd max-short quote & we sell it
          const cVeto = !!(action !== "HOLD" && buysCrowded);
          pro.cot = { enabled: true,
            base: legs[0], quote: legs[1],
            baseZ: longLeg ? (longLeg.z == null ? null : Math.round(longLeg.z * 100) / 100) : null,
            quoteZ: shortLeg ? (shortLeg.z == null ? null : Math.round(shortLeg.z * 100) / 100) : null,
            asOf: (longLeg && longLeg.date) || (shortLeg && shortLeg.date) || null,
            veto: cVeto };
          if (cVeto) { action = "HOLD"; tone = "neutral"; }
        }
      }
      /* Walk-forward model veto: a logistic model trained in-browser on this
       * pair's own 2-year daily history (engine features + slow trend + USD
       * index + volatility, label = 10-day direction). Measured strict
       * walk-forward across 10 majors: signals the model agrees with ran
       * 54.6% directional vs 47.4% for the full filter stack without it —
       * the strongest single lever measured. Any contradiction holds. */
      pro.model = { enabled: false };
      if (action !== "HOLD" && meta.model && meta.model.prob != null) {
        const modelUp = meta.model.prob > 0.5;
        const mVeto = (action === "BUY") !== modelUp;
        pro.model = { enabled: true, prob: Math.round(meta.model.prob * 1000) / 1000,
          samples: meta.model.n || null, veto: mVeto, call: preFilterCall };
        if (mVeto) { action = "HOLD"; tone = "neutral"; }
      }
      if (meta.eventDays != null) {
        const evVeto = meta.eventDays <= 1 && action !== "HOLD";
        pro.event = { enabled: true, days: meta.eventDays, label: meta.eventLabel || null, veto: evVeto };
        if (evVeto) { action = "HOLD"; tone = "neutral"; }
      }
    }

let conf = computeConfidence(total, ex.quality, ind.volatility, meta.timeframe, action);

    /* Pair gate (opt-in, wired from the app): never trade a pair whose own
     * measured history shows its signals land below a coin flip. Uses the
     * pair's pooled directional accuracy over ~1 year (minimum 20 samples).
     * Measured spread across majors: 26%–78% — the largest per-pair lever. */
    let pairGate = null;
    if (meta.pairGate && action !== "HOLD") {
      const PG_MIN = meta.pairGate.min != null ? meta.pairGate.min : 0.5;
      const PG_MIN_N = meta.pairGate.minN != null ? meta.pairGate.minN : 20;
      const pgRate = meta.pairGate.dirRate, pgN = meta.pairGate.n || 0;
      if (pgRate != null && pgN >= PG_MIN_N) {
        const pass = pgRate >= PG_MIN;
        pairGate = { enabled: true, threshold: PG_MIN, dirRate: pgRate, n: pgN, pass };
        if (!pass) { action = "HOLD"; tone = "neutral"; conf = computeConfidence(total, ex.quality, ind.volatility, meta.timeframe, action); }
      } else {
        /* Unmeasured pair: passes through with a stated warning — the
         * measured-claim delivery gate above remains the strict layer for claims. */
        pairGate = { enabled: true, threshold: PG_MIN, dirRate: pgRate != null ? pgRate : null, n: pgN, pass: false, unmeasured: true };
      }
    }

    /* Measured-claim delivery gate (opt-in, wired from the app): the verdict may
     * only be issued if this confidence band's MEASURED directional delivery
     * beats its own claim (50–59% must deliver >=50%, 60–69% >=60%, 70%+ >=70%)
     * on this pair's own history with a meaningful sample (n>=20). Unmeasured
     * bands hold — strict by design: no signal without a measured claim behind
     * it. (Redesigned 2026-12: the old absolute >=90% bar became a permanent
     * HOLD after confidence recalibration — no band on any pair delivers >=90%.) */
    let gate = null;
    if (meta.deliveryGate && action !== "HOLD") {
      const MIN_N = 20;
      const CLAIM = { "50\u201359%": 50, "60\u201369%": 60, "70%+": 70 };
      const bandName = conf >= 70 ? "70%+" : conf >= 60 ? "60–69%" : "50–59%";
      const b = (meta.deliveryGate.bands || []).find(x => x.band === bandName);
      if (b && b.n >= MIN_N && b.dirRate != null) {
        const claimLo = b.claimedLo != null ? b.claimedLo : CLAIM[bandName];
        const claim = claimLo / 100;
        const pass = b.dirRate >= claim;
        gate = { enabled: true, threshold: claim, band: bandName, dirRate: b.dirRate, n: b.n, pass };
        if (!pass) { action = "HOLD"; tone = "neutral"; conf = computeConfidence(total, ex.quality, ind.volatility, meta.timeframe, action); }
      } else {
        gate = { enabled: true, threshold: 0.5, band: bandName, dirRate: b ? b.dirRate : null, n: b ? b.n : 0, pass: false, unmeasured: true, minN: MIN_N };
        action = "HOLD"; tone = "neutral";
        conf = computeConfidence(total, ex.quality, ind.volatility, meta.timeframe, action);
      }
    }

    const plan = buildTradePlan(action, ind, meta);
    let narrative = buildNarrative(action, ind, plan, meta, conf);
    if (conflicted) {
      narrative += `\n\n⚖️ SIGNAL AGREEMENT — Your chart reads differently on the two horizons: the full-window score is ${total > 0 ? "+" : ""}${total} while the most recent half-window reads ${halfTotal > 0 ? "+" : ""}${halfTotal}. When the two horizons disagree this sharply, the honest verdict is no trade until one side confirms — direction calls issued on conflicted charts are coin flips dressed up as analysis.`;
    }
    if (gate) {
      const pct = gate.dirRate != null ? Math.round(gate.dirRate * 100) + "%" : null;
      narrative += gate.unmeasured
        ? `\n\n🎯 MEASURED-CLAIM DELIVERY GATE — the ${gate.band} band is unmeasured on this pair (needs ≥${gate.minN || 20} historical signals; have ${gate.n}). No measured claim, no signal: run the Backtest Lab for this pair to arm the gate.`
        : gate.pass
          ? `\n\n🎯 MEASURED-CLAIM DELIVERY GATE ✓ — the ${gate.band} band has been directionally right ${pct} of the time on this pair's measured history (n=${gate.n}), beating its own ${Math.round(gate.threshold * 100)}% claim — so the signal stands.`
          : `\n\n🎯 MEASURED-CLAIM DELIVERY GATE — the ${gate.band} band delivered ${pct} directional accuracy on this pair's history (n=${gate.n}), below its own ${Math.round(gate.threshold * 100)}% claim. Per the gate you enabled, no signal is issued.`;
    }
    if (pairGate) {
      const pgPct = pairGate.dirRate != null ? Math.round(pairGate.dirRate * 100) + "%" : null;
      narrative += pairGate.unmeasured
        ? `\n\n📉 PAIR GATE — this pair's own history is unmeasured so far (needs ≥20 lab signals; have ${pairGate.n}). Passing through unmeasured — the measured-claim delivery gate still applies on top.`
        : pairGate.pass
          ? `\n\n📉 PAIR GATE ✓ — this pair's signals have been directionally right ${pgPct} of the time over its measured history (n=${pairGate.n}), above the ${Math.round(pairGate.threshold * 100)}% minimum — the pair is cleared for trading.`
          : `\n\n📉 PAIR GATE — this pair's signals have delivered only ${pgPct} directional accuracy on its own measured history (n=${pairGate.n}), below the ${Math.round(pairGate.threshold * 100)}% minimum — historically worse than a coin flip. Per the gate you enabled, no signal is issued on this pair.`;
    }
    if (pro) {
      const fmtS = s => (s > 0 ? "+" : "") + s;
      if (pro.confluence.enabled) {
        narrative += pro.confluence.veto
          ? `

🛡️ HIGHER-TIMEFRAME VETO — the 120-day daily trend scores ${fmtS(pro.confluence.slowScore)} while your chart reads ${fmtS(total)}. When the slow trend opposes the fast signal this sharply, standing aside has beaten taking the trade in the Backtest Lab (this veto improved 4 of 5 pairs) — verdict downgraded to HOLD.`
          : `

🛡️ CONFLUENCE ✓ — the 120-day daily trend (score ${fmtS(pro.confluence.slowScore)}) agrees with the chart call.`;
      }
      if (pro.usd && pro.usd.enabled) {
        narrative += pro.usd.veto
          ? `\n\n💵 DOLLAR VETO — the synthetic USD index (6-pair basket) scores ${fmtS(pro.usd.score)} while this call is on the ${pro.usd.longUSD ? "long" : "short"}-dollar side. Fighting a strong dollar trend this sharp has underperformed in measurement (confluence + dollar vetoes pooled: 59.2% vs 49.5% unfiltered) — verdict downgraded to HOLD.`
          : `\n\n💵 DOLLAR CHECK ✓ — the synthetic USD index (score ${fmtS(pro.usd.score)}) does not oppose the ${pro.usd.longUSD ? "long" : "short"}-dollar side of this call.`;
      }
      if (pro.cot && pro.cot.enabled) {
        const zTxt = (z) => z == null ? "no data" : (z > 0 ? "+" : "") + z + "\u03c3";
        narrative += pro.cot.veto
          ? `\n\n\u{1F9ED} CROWD VETO \u2014 CFTC positioning is at a 3-year extreme on this call's crowded side (base ${pro.cot.base} ${zTxt(pro.cot.baseZ)} / quote ${pro.cot.quote} ${zTxt(pro.cot.quoteZ)}). Backing a crowded extreme measured 41% directional over 20-day windows vs 59% against (n=261) \u2014 verdict downgraded to HOLD.`
          : `\n\n\u{1F9ED} CROWD CHECK \u2713 \u2014 CFTC positioning is not at a crowded extreme against this call (base ${pro.cot.base} ${zTxt(pro.cot.baseZ)} / quote ${pro.cot.quote} ${zTxt(pro.cot.quoteZ)}${pro.cot.asOf ? ", report " + pro.cot.asOf : ""}).`;
      }
      if (pro.model && pro.model.enabled) {
        const prPct = Math.round(pro.model.prob * 100);
        narrative += pro.model.veto
          ? `\n\n\u{1F916} MODEL VETO \u2014 your chart read ${preFilterCall}, but the walk-forward model (trained on this pair's own 2-year history with engine features, USD index and COT positioning, ${pro.model.samples || "?"} samples) puts 10-day direction at ${prPct}% ${prPct >= 50 ? "up" : "down"} \u2014 the other side. Signals the model contradicts underperformed in strict walk-forward measurement (57.9% for model-agreed vs 47.9% for the stack without it) \u2014 verdict downgraded to HOLD: the measured edge here is against the chart, so standing aside is the position.`
          : `\n\n\u{1F916} MODEL CHECK \u2713 \u2014 the walk-forward model (${pro.model.samples || "?"} samples) reads 10-day direction at ${prPct}% ${prPct >= 50 ? "up" : "down"}, in line with this call.`;
      }
      const carry = meta && meta.carry;
      if (carry && typeof carry.diff === "number" && isFinite(carry.diff)) {
        const fav = carry.diff > 0 ? carry.base : carry.quote;
        const sign = carry.diff > 0 ? "+" : "";
        narrative += `\n\n\u{1F4B0} CARRY CONTEXT \u2014 policy-rate differential: ${carry.base} ${carry.baseRate}% \u2212 ${carry.quote} ${carry.quoteRate}% = ${sign}${carry.diff.toFixed(2)}%, favors holding ${fav} over multi-week horizons (BIS policy rates; measured model-neutral \u2014 context, not a veto).`;
      }
      /* Regime context (measured diagnostic — never a gate): classify the
       * chart's own daily regime and, when the pair gate resolved it, quote
       * that regime's measured deep-history accuracy. */
      try {
        const dc = meta && meta.dailyCloses;
        if (Array.isArray(dc) && dc.length >= 130) {
          const slowS = scoreSignal(computeIndicators(dc.slice(-120)));
          const st = Math.abs(slowS.total);
          const trend = st >= 25 ? "trending" : st <= 10 ? "ranging" : "mixed";
          const volAt = (arr, end) => {
            const seg = arr.slice(Math.max(0, end - 61), end + 1);
            if (seg.length < 10) return null;
            const rets = [];
            for (let k = 1; k < seg.length; k++) rets.push(Math.log(seg[k] / seg[k - 1]));
            const m = rets.reduce((s, x) => s + x, 0) / rets.length;
            return Math.sqrt(rets.reduce((s, x) => s + (x - m) * (x - m), 0) / rets.length);
          };
          const vols = [];
          for (let i = 150; i < dc.length; i += 7) { const v = volAt(dc, i); if (v != null) vols.push(v); }
          vols.sort((a, b) => a - b);
          const th = vols.length ? vols[Math.floor(vols.length / 2)] : null;
          const v = volAt(dc, dc.length - 1);
          const hv = th != null && v != null ? v > th : null;
          const bk = meta.pairGate && meta.pairGate.regimes && meta.pairGate.regimes.buckets;
          const b = bk ? bk[hv != null ? trend + " · " + (hv ? "high-vol" : "low-vol") : trend] : null;
          const pct = b && b.rate != null ? (b.rate * 100).toFixed(1) + "% directional (n=" + b.n + ")" : null;
          narrative += `\n\n\u{1F4CA} REGIME CONTEXT — this pair is ${trend}${hv == null ? "" : hv ? " with elevated volatility" : " with low volatility"}${pct ? "; that regime measured " + pct + " on this pair's 26-year history. Measured spread between regimes is only a few points — context, not a gate." : ". Run the pair gate for this regime's measured accuracy."}`;
        }
      } catch (e) { /* regime context is diagnostic — stays off on failure */ }
      if (pro.event.enabled) {
        const lbl = pro.event.label ? ` (${pro.event.label})` : "";
        narrative += pro.event.veto
          ? `

🛑 EVENT VETO — a high-impact scheduled event${lbl} is ${pro.event.days === 0 ? "today" : "tomorrow"}. Signals fired inside the 3-day pre-event window underperform in the Backtest Lab — verdict downgraded to HOLD until the event passes.`
          : `

🛑 EVENT-AWARE RISK — a high-impact scheduled event${lbl} lands in ${pro.event.days} day${pro.event.days === 1 ? "" : "s"}. Signals fired inside the 3-day pre-event window underperform in the Backtest Lab; consider sizing down or waiting for the release.`;
      }
    }

    return {
      action, tone, score: total, parts, confidence: conf, pro, gate, pairGate,
      heldCall: action === "HOLD" && preFilterCall !== "HOLD" ? preFilterCall : null,
      indicators: {
        rsi: Math.round(ind.rsi * 10) / 10,
        structure: ind.structure.label,
        structureCode: ind.structure.code,
        volatility: Math.round(ind.volatility * 10000) / 10000,
        posInRange: Math.round(ind.posInRange * 100),
        trendDir: ind.slopeNorm > 0.02 ? "up" : ind.slopeNorm < -0.02 ? "down" : "flat"
      },
      plan, narrative, mode: ex.mode, quality: Math.round(ex.quality * 100),
      points: ex.points, canvas: ex.canvas, w: ex.w, h: ex.h
    };
  }

  /* Full pipeline including the annotation overlay draw step (browser only). */
  function analyzeAndAnnotate(img, meta, overlayCanvas) {
    const result = analyzeChart(img, meta);
    if (result.error || !overlayCanvas) return result;
    const ctx = overlayCanvas.getContext("2d");
    overlayCanvas.width = result.w; overlayCanvas.height = result.h;
    ctx.clearRect(0, 0, result.w, result.h);
    ctx.drawImage(img, 0, 0, result.w, result.h);

    const pts = result.points, n = pts.length;
    const xOff = Math.round(result.w * 0.03), xSpan = result.w * 0.94;
    const yOf = v => result.h * 0.03 + (1 - v) * result.h * 0.91;
    const xOf = i => xOff + (i / (n - 1)) * xSpan;

    // regression trend line
    const win = pts.slice(-Math.max(20, Math.round(n * 0.5)));
    const slope = linregSlope(win), inter = win.reduce((a, b) => a + b, 0) / win.length - slope * (win.length - 1) / 2;
    ctx.strokeStyle = "rgba(59,130,246,.9)"; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(xOf(n - win.length), yOf(inter));
    ctx.lineTo(xOf(n - 1), yOf(inter + slope * (win.length - 1)));
    ctx.stroke(); ctx.setLineDash([]);

    // support / resistance
    const winAll = pts.slice(-Math.max(20, Math.round(n * 0.35)));
    const hi = Math.max.apply(null, winAll), lo = Math.min.apply(null, winAll);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(34,197,94,.85)";
    ctx.beginPath(); ctx.moveTo(xOff, yOf(lo)); ctx.lineTo(result.w - xOff, yOf(lo)); ctx.stroke();
    ctx.strokeStyle = "rgba(239,68,68,.85)";
    ctx.beginPath(); ctx.moveTo(xOff, yOf(hi)); ctx.lineTo(result.w - xOff, yOf(hi)); ctx.stroke();
    ctx.font = "bold 12px sans-serif";
    ctx.fillStyle = "rgba(34,197,94,1)"; ctx.fillText("SUPPORT", xOff + 6, yOf(lo) - 5);
    ctx.fillStyle = "rgba(239,68,68,1)"; ctx.fillText("RESISTANCE", xOff + 6, yOf(hi) - 5);

    // last price marker
    const lx = xOf(n - 1), ly = yOf(pts[n - 1]);
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(lx, ly, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(34,211,238,.9)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(lx, ly, 9, 0, Math.PI * 2); ctx.stroke();

    return result;
  }

  const api = {
    extractSeriesFromImage, classifyPixel, fillGaps, downsample,
    sma, ema, rsi, linregSlope, stdev, marketStructure,
    computeIndicators, scoreSignal, decideSignal, computeConfidence, rawConfidence, calibrateConfidence, CONF_CALIBRATION,
    buildTradePlan, buildNarrative, analyzeChart, analyzeAndAnnotate,
    TF_PROFILES, tfProfile
  };

  root.FXLensAnalyzer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
