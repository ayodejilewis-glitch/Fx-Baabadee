/* Imperium-FX — on-device symbol detection from uploaded chart images.
   Locates the symbol text (top-left corner) and matches it against the 10 known majors. */
(function (root) {
  "use strict";

  const CANDIDATES = ["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "NZDUSD", "USDCAD", "EURGBP", "EURJPY", "GBPJPY"];

  function toGray(data, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
    return g;
  }

  function otsu(g) {
    const hist = new Array(256).fill(0);
    for (let i = 0; i < g.length; i++) hist[Math.min(255, Math.max(0, Math.round(g[i] * 255)))]++;
    const total = g.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, thr = 127;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; thr = t; }
    }
    return thr / 255;
  }

  function binarize(g, w, h) {
    const thr = otsu(g);
    let bright = 0;
    for (let i = 0; i < g.length; i++) if (g[i] > thr) bright++;
    const inkIsBright = bright < g.length / 2;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) bin[i] = (inkIsBright ? g[i] > thr : g[i] < thr) ? 1 : 0;
    return bin;
  }

  const FILE_PAIRS = CANDIDATES;
  function pairFromName(name) {
    if (!name) return null;
    const clean = String(name).toUpperCase().replace(/[^A-Z]/g, " ");
    for (const p of FILE_PAIRS) if (clean.indexOf(p) >= 0) return p;
    return null;
  }

  function findWordBands(bin, w, h) {
    const rw = Math.floor(w * 0.7), rh = Math.floor(h * 0.3);
    const rows = new Array(rh).fill(0);
    for (let y = 0; y < rh; y++) {
      let c = 0;
      for (let x = 0; x < rw; x++) if (bin[y * w + x]) c++;
      rows[y] = c;
    }
    const maxR = Math.max.apply(null, rows) || 1;
    const bands = [];
    let by0 = -1, by1 = -1;
    for (let y = 0; y <= rh; y++) {
      const dense = y < rh && rows[y] > maxR * 0.2;
      if (dense) { if (by0 < 0) by0 = y; by1 = y; }
      else if (by0 >= 0) { if (by1 - by0 + 1 >= 3) bands.push([by0, by1]); by0 = -1; by1 = -1; }
    }
    const words = [];
    for (const b of bands) {
      const yA = b[0], yB = b[1];
      const cols = new Array(rw).fill(0);
      for (let x = 0; x < rw; x++) {
        let c = 0;
        for (let y = yA; y <= yB; y++) if (bin[y * w + x]) c++;
        cols[x] = c;
      }
      const minH = Math.max(1, Math.round((yB - yA + 1) * 0.2));
      let x0 = -1, x1 = -1;
      for (let x = 0; x <= rw; x++) {
        const ink = x < rw && cols[x] >= minH;
        if (ink) { if (x0 < 0) x0 = x; x1 = x; }
        else if (x0 >= 0) { if (x1 - x0 + 1 >= 8) words.push({ x0, x1, y0: yA, y1: yB }); x0 = -1; x1 = -1; }
      }
    }
    return words;
  }

  function findSymbolBand(bin, w, h) {
    const rw = Math.floor(w * 0.6), rh = Math.floor(h * 0.25);
    const rows = new Array(rh).fill(0);
    for (let y = 0; y < rh; y++) {
      let c = 0;
      for (let x = 0; x < rw; x++) if (bin[y * w + x]) c++;
      rows[y] = c;
    }
    const maxR = Math.max.apply(null, rows) || 1;
    let y0 = -1, y1 = -1;
    for (let y = 0; y < rh; y++) {
      if (rows[y] > maxR * 0.25) { if (y0 < 0) y0 = y; y1 = y; }
      else if (y0 >= 0) { if (y1 - y0 + 1 >= 4) break; y0 = -1; y1 = -1; }
    }
    if (y0 < 0 || y1 - y0 + 1 < 4) return null;
    const cols = new Array(rw).fill(0);
    for (let x = 0; x < rw; x++) {
      let c = 0;
      for (let y = y0; y <= y1; y++) if (bin[y * w + x]) c++;
      cols[x] = c;
    }
    const minH = Math.max(1, Math.round((y1 - y0 + 1) * 0.2));
    let x0 = -1, x1 = -1;
    for (let x = 0; x < rw; x++) {
      if (cols[x] >= minH) { if (x0 < 0) x0 = x; x1 = x; }
      else if (x0 >= 0) { if (x1 - x0 + 1 >= Math.max(12, rw * 0.08)) break; x0 = -1; x1 = -1; }
    }
    if (x0 < 0 || x1 - x0 + 1 < 12) return null;
    const aspect = (x1 - x0 + 1) / (y1 - y0 + 1);
    if (aspect < 2.2 || aspect > 10) return null;
    return { x0, x1, y0, y1 };
  }

  function cropNorm(bin, w, box, N, M) {
    N = N || 128; M = M || 32;
    const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
    const out = new Float32Array(N * M);
    for (let y = 0; y < M; y++) {
      const sy = box.y0 + Math.floor(y * bh / M);
      for (let x = 0; x < N; x++) {
        const sx = box.x0 + Math.floor(x * bw / N);
        out[y * N + x] = bin[sy * w + sx] || 0;
      }
    }
    return out;
  }

  function correlation(a, b) {
    const n = a.length;
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) {
      const xa = a[i] - ma, xb = b[i] - mb;
      num += xa * xb; da += xa * xa; db += xb * xb;
    }
    return (da > 0 && db > 0) ? num / Math.sqrt(da * db) : 0;
  }

  function renderTemplate(text, fontPx) {
    const cv = document.createElement("canvas");
    cv.width = Math.ceil(fontPx * text.length * 0.72) + 8;
    cv.height = fontPx + 8;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "#000";
    ctx.font = "bold " + fontPx + "px Arial, Helvetica, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 4, cv.height / 2);
    const g = toGray(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height);
    const bin = binarize(g, cv.width, cv.height);
    let x0 = cv.width, x1 = -1, y0 = cv.height, y1 = -1;
    for (let y = 0; y < cv.height; y++) {
      for (let x = 0; x < cv.width; x++) {
        if (bin[y * cv.width + x]) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    return cropNorm(bin, cv.width, { x0, x1, y0, y1 });
  }

  let templateCache = null;
  function templates(fontPx) {
    if (!templateCache) templateCache = {};
    if (!templateCache[fontPx]) {
      templateCache[fontPx] = {};
      for (const cand of CANDIDATES) templateCache[fontPx][cand] = renderTemplate(cand, fontPx);
    }
    return templateCache[fontPx];
  }

  function detectPair(img) {
    try {
      if (!img || !img.width) return null;
      const scale = Math.min(1, 1600 / img.width);
      const w = Math.max(200, Math.round(img.width * scale)), h = Math.max(100, Math.round(img.height * scale));
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      const g = toGray(ctx.getImageData(0, 0, w, h).data, w, h);
      const bin = binarize(g, w, h);
      const words = findWordBands(bin, w, h);
      if (!words.length) return null;
      const tpl = templates(40);
      const scores = {};
      for (const box of words) {
        const bw = box.x1 - box.x0 + 1;
        const variants = [box];
        if (bw > 30) {
          variants.push({ x0: box.x0, x1: box.x0 + Math.round(bw * 0.68), y0: box.y0, y1: box.y1 });
          variants.push({ x0: box.x0, x1: box.x0 + Math.round(bw * 0.82), y0: box.y0, y1: box.y1 });
        }
        for (const vb of variants) {
          const band = cropNorm(bin, w, vb);
          for (const cand of CANDIDATES) {
            const t = tpl[cand];
            if (!t) continue;
            const score = correlation(band, t);
            if (!(cand in scores) || score > scores[cand]) scores[cand] = score;
          }
        }
      }
      const ranked = CANDIDATES.map(c => ({ pair: c, score: scores[c] || 0 })).sort((a, b) => b.score - a.score);
      if (ranked[0].score >= 0.5 && ranked[0].score - ranked[1].score > 0.02) return ranked[0];
      return null;
    } catch (e) { return null; }
  }

  const api = { detectPair, pairFromName, CANDIDATES, toGray, binarize, findSymbolBand, findWordBands, cropNorm, correlation };
  root.FXLensVision = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
