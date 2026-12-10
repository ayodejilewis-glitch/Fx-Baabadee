/* Imperium-FX \u2014 AI vision second opinion (Tier 2b)
 * Sends the uploaded chart image to a multimodal model (Mistral Ministral 3 or
 * OpenAI) for an independent read: candle patterns, trendlines, anything the
 * pixel analyzer misses. The API key lives ONLY in this browser's localStorage.
 *
 * Honesty design: this opinion is NOT blended into the measured engine's
 * verdict. It is displayed as a separate, clearly-labeled card \u2014 an unmeasured
 * second opinion \u2014 because AI reads cannot be backtested the way Imperium's
 * own signals can. It runs only when the user explicitly clicks the button
 * (each call costs money).
 */
(function (root) {
  "use strict";

  const STORE = "fxlens_aivision_v1";

  const PROVIDERS = {
    mistral: {
      url: "https://api.mistral.ai/v1/chat/completions",
      /* Pixtral 12B (pixtral-12b-2409) was RETIRED from Mistral's API on
       * 2025-12-31 \u2014 every call returned HTTP 400 invalid_model. The documented
       * replacement is Ministral 3 (14B), vision-capable. The -latest alias is
       * used for durability across future Mistral model version bumps.
       * Ids verified against docs.mistral.ai/models (v25.12):
       *   ministral-3-14b-25-12 / ministral-14b-2512 / ministral-14b-latest */
      defaultModel: "ministral-14b-latest",
      image: url => ({ type: "image_url", image_url: url })
    },
    openai: {
      url: "https://api.openai.com/v1/chat/completions",
      defaultModel: "gpt-4o-mini",
      image: url => ({ type: "image_url", image_url: { url } })
    },
    /* Google AI Studio — the free-tier path as of 2026-12: Mistral removed free
     * API access (its Free plan covers only Vibe/Studio; API calls return HTTP
     * 402 billing_no_api_budget_configured), while Google still ships a no-card
     * free tier. Gemini's OpenAI-compatible endpoint accepts the same request
     * shape (image_url content parts incl. data: URLs) we already send. */
    gemini: {
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      /* gemini-2.5-flash was shut down for new projects on 2026-12-01 (new keys
       * get HTTP 404). gemini-3.8-flash works but its thinking + free-tier
       * queues made real chart reads time out at 180s in the field, so the
       * default is the FAST lite model (~500 free requests/day vs ~20 on
       * 3.8-flash). Verified against aistudio.google.com/docs. */
      defaultModel: "gemini-3.5-flash-lite",
      fastModel: "gemini-3.5-flash-lite",
      /* Gemini 3 Flash defaults to HIGH thinking on the API, which is slow
       * enough to blow request timeouts. Google's OpenAI-compat layer accepts
       * reasoning_effort; "low" keeps latency sane (reasoning cannot be fully
       * disabled on Gemini 3/4 models). */
      extra: { reasoning_effort: "low" },
      maxTokens: 4000,   // thinking tokens count toward max_tokens; 700 can be exhausted by reasoning alone
      image: url => ({ type: "image_url", image_url: { url } })
    }
  };

  function settings() {
    try { return JSON.parse(root.localStorage.getItem(STORE) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function save(s) {
    try { root.localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) { /* storage blocked */ }
  }

  function getKey() { return (settings().key || "").trim(); }
  function setKey(k) { const s = settings(); s.key = (k || "").trim(); save(s); }
  function getProvider() { return settings().provider || "mistral"; }
  function setProvider(p) { const s = settings(); if (PROVIDERS[p]) s.provider = p; save(s); }
  function getModel() { return (settings().model || "").trim() || PROVIDERS[getProvider()].defaultModel; }
  function setModel(m) { const s = settings(); s.model = (m || "").trim(); save(s); }
  function hasKey() { return !!getKey(); }

  /* Provider-retired model ids \u2192 replacement. Users who explicitly typed a
   * retired id into the Model field (or have it saved) are transparently
   * migrated instead of receiving a guaranteed HTTP 400. */
  const RETIRED = {
    "pixtral-12b-2409": "ministral-14b-latest",
    "gemini-2.5-flash": "gemini-3.8-flash"   // shut down for new projects 2026-12-01
  };
  function resolveModel() {
    const m = getModel();
    return RETIRED[m] || m;
  }

  /* Ensemble toggle: when on (default) AND a key is set, every analysis gets
   * one automatic vision read whose agreement/dissent is shown and stored.
   * Still unmeasured by design — it labels consensus, never vetoes. */
  function getEnsemble() { return settings().ensemble !== false; }
  function setEnsemble(on) { const s = settings(); s.ensemble = !!on; save(s); }

  /* Deterministic ensemble status between the measured engine's verdict and
   * the AI vision read. "partial" = one side says HOLD. */
  function ensembleStatus(engineAction, ai) {
    if (!ai || !ai.action) return { status: "none", label: "no AI read" };
    if (ai.action === engineAction) return { status: "agree", label: "AGREE" };
    if (ai.action === "HOLD" || engineAction === "HOLD") return { status: "partial", label: "PARTIAL DISAGREE" };
    return { status: "dissent", label: "DISSENT" };
  }

  const PROMPT = [
    "You are a senior FX chart technician giving an INDEPENDENT second opinion on this chart screenshot.",
    "Read the candles, trend structure, support/resistance and momentum directly from the image.",
    "Reply with STRICT JSON only, no markdown, in exactly this shape:",
    '{"action":"BUY|SELL|HOLD","confidence":<0-100 integer>,"patterns":["<named pattern>", "..."],',
    '"summary":"<2-3 sentences: what the chart shows and why this action>",',
    '"entry":<number or null>,"entryType":"market|pullback-limit","entryReason":"<one short sentence why this entry level>","stopLoss":<number or null>,"takeProfit":<number or null>,',
    '"support":<number or null>,"resistance":<number or null>,"risks":["<short risk>", "..."]}',
    "Rules: HOLD is a valid answer for unclear charts. Confidence reflects chart clarity, not certainty.",
    "If price-axis labels are readable, use them for support/resistance; otherwise use null.",
    "If the action is BUY or SELL and the price axis is readable, ALSO propose YOUR OWN approximate trade plan, independent of any other system: entry near the current price (or a better level the structure offers), stop loss just beyond the level that invalidates the idea, and one take profit at the nearest opposing structure. Read all three from the chart's price axis; use null where unreadable.",
    "entryType: 'market' when the entry sits at or very near the chart's last price (act now), or 'pullback-limit' when it is a pending level price must travel to (e.g. selling a retest of resistance) — a better price that may never fill.",
    "entryReason: ONE short sentence explaining why that specific entry level (e.g. 'sell the retest of broken support from below').",
    "If the action is HOLD, set entry, entryType, entryReason, stopLoss and takeProfit to null."
  ].join(" ");

  async function fetchJSON(url, opts, timeoutMs) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 45000) : null;
    try {
      const res = await fetch(url, Object.assign({ cache: "no-store", signal: ctrl ? ctrl.signal : undefined }, opts));
      if (!res.ok) {
        let detail = "";
        try { const j = await res.json(); detail = (j && (j.message || j.error && j.error.message)) || ""; } catch (e) { /* ignore */ }
        throw new Error("HTTP " + res.status + (detail ? " \u2014 " + detail : ""));
      }
      return await res.json();
    } finally { if (timer) clearTimeout(timer); }
  }

  /* Large screenshots mean a multi-MB base64 payload -> slow uploads and slow
   * vision processing on free tiers. Downscale to maxDim on the longest edge
   * (JPEG q0.85) once the payload is big; charts stay perfectly readable. */
  function maybeDownscale(dataUrl, maxDim) {
    return new Promise(resolve => {
      try {
        if (!dataUrl || dataUrl.length < 400000) { resolve(dataUrl); return; }
        if (typeof document === "undefined" || !document.createElement) { resolve(dataUrl); return; }
        const img = new Image();
        img.onload = () => {
          try {
            const scale = Math.min(1, (maxDim || 1400) / Math.max(img.width || 1, img.height || 1));
            if (scale >= 1) { resolve(dataUrl); return; }
            const cv = document.createElement("canvas");
            cv.width = Math.max(1, Math.round(img.width * scale));
            cv.height = Math.max(1, Math.round(img.height * scale));
            cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
            resolve(cv.toDataURL("image/jpeg", 0.85));
          } catch (e) { resolve(dataUrl); }
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
      } catch (e) { resolve(dataUrl); }
    });
  }

  function parseVerdict(text) {
    if (!text) throw new Error("Empty response from model");
    const start = text.indexOf("{"), end = text.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("Model did not return JSON \u2014 try again");
    const v = JSON.parse(text.slice(start, end + 1));
    const action = String(v.action || "").toUpperCase();
    if (!["BUY", "SELL", "HOLD"].includes(action)) throw new Error("Model returned an unknown action: " + action);
    let conf = Number(v.confidence);
    if (!isFinite(conf)) conf = 50;
    conf = Math.max(0, Math.min(100, Math.round(conf)));
    const num = x => x == null || !isFinite(Number(x)) ? null : Number(x);
    return {
      action, confidence: conf,
      // The model's own approximate trade plan, read from the chart's price axis
      // (independent of Imperium's measured entry/stop/targets).
      entry: num(v.entry),
      entryType: (() => { const t = String(v.entryType || "").toLowerCase().replace(/\s+/g, "-"); return t === "market" || t === "pullback-limit" ? t : t === "limit" || t === "pending" ? "pullback-limit" : null; })(),
      entryReason: String(v.entryReason || "").slice(0, 240),
      stopLoss: num(v.stopLoss),
      takeProfit: num(v.takeProfit),
      patterns: Array.isArray(v.patterns) ? v.patterns.map(String).slice(0, 6) : [],
      summary: String(v.summary || "").slice(0, 900),
      support: v.support == null || !isFinite(Number(v.support)) ? null : Number(v.support),
      resistance: v.resistance == null || !isFinite(Number(v.resistance)) ? null : Number(v.resistance),
      risks: Array.isArray(v.risks) ? v.risks.map(String).slice(0, 6) : [],
      raw: text
    };
  }

  /* Tiny text-only probe used by the "Test connection" button. Classifies the
   * failure LAYER: network/CSP/extension block vs auth vs billing vs success. */
  async function testConnection() {
    const apiKey = getKey();
    if (!apiKey) return { ok: false, layer: "key", detail: "No key saved in this browser yet." };
    const prov = PROVIDERS[getProvider()];
    try {
      const j = await fetchJSON(prov.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
        body: JSON.stringify(Object.assign({ model: resolveModel(), messages: [{ role: "user", content: "Reply with the single word OK." }], max_tokens: 5 }, prov.extra || {}))
      }, 60000);
      const ok = !!(j && j.choices && j.choices[0]);
      return { ok, layer: ok ? "success" : "parse", detail: ok ? "Provider reachable and key accepted (" + prov.url.replace(/^https:\/\/([^/]+).*/, "$1") + ", model " + resolveModel() + ")." : "Reachable but unexpected response shape." };
    } catch (err) {
      const msg = String(err && err.message || "");
      if (/failed to fetch|networkerror|load failed/i.test(msg)) return { ok: false, layer: "network", detail: msg };
      if (/abort/i.test(msg) || (err && err.name === "AbortError")) return { ok: false, layer: "timeout", detail: msg + " (60s reached \u2014 thinking models and free-tier queues can be slow; try again, or set Model to a faster id like gemini-3.5-flash-lite)" };
      if (/HTTP 401/.test(msg)) return { ok: false, layer: "key", detail: msg };
      if (/HTTP 402/.test(msg)) return { ok: false, layer: "billing", detail: msg };
      if (/HTTP 404/.test(msg)) return { ok: false, layer: "model", detail: msg };
      return { ok: false, layer: "http", detail: msg };
    }
  }

  /* Map provider/HTTP failures to actionable, layer-specific guidance. */
  function mapProvErr(err, prov) {
    const msg = String(err && err.message || "");
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
      return new Error("Could not reach " + prov.url.replace(/^https:\/\/([^/]+).*/, "$1") + " from the browser. This is a page/network/extension issue, not a key problem: 1) hard-refresh the app (Ctrl+Shift+R) so the page's security policy is current, 2) disable ad/privacy extensions for this site, 3) check the network isn't blocking the provider, 4) use the Test connection button to re-check.");
    }
    if (/HTTP 400/.test(msg) && /invalid model|invalid_model/i.test(msg)) {
      return new Error(msg + " \u2014 this model was retired by the provider. Clear the Model field to use the current default (" + prov.defaultModel + "), or paste a current model id from the provider's docs.");
    }
    if (/HTTP 404/.test(msg)) {
      return new Error(msg + " \u2014 this model id was not found (providers retire old ids). Clear the Model field to use the current default (" + prov.defaultModel + "), or pick a current id from the provider's model list.");
    }
    if (/HTTP 402/.test(msg)) {
      return new Error(msg + " \u2014 this provider's plan no longer includes API access (Mistral removed its free API tier in 2026). Either enable pay-as-you-go billing in console.mistral.ai, or switch Provider to Google Gemini and use a free key from aistudio.google.com.");
    }
    return err;
  }

  async function analyzeImage(dataUrl, meta) {
    const apiKey = getKey();
    if (!apiKey) throw new Error("No AI key set \u2014 add one in the AI second-opinion box (free Gemini key at aistudio.google.com; Mistral now requires paid billing for API access), or skip this step.");
    if (!dataUrl || !/^data:image\//.test(dataUrl)) throw new Error("No chart image available \u2014 upload a chart first.");
    dataUrl = await maybeDownscale(dataUrl, 1400);
    const prov = PROVIDERS[getProvider()];
    const metaTxt = meta && (meta.pair || meta.assumedPairKey || meta.timeframe)
      ? " Chart context: " + [meta.pair || meta.assumedPairKey || "", meta.timeframe || "", meta.currentPrice != null ? "current price " + meta.currentPrice : ""].filter(Boolean).join(", ") + "."
      : "";
    const body = {
      model: resolveModel(),
      temperature: 0.2,
      max_tokens: prov.maxTokens || 700,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: PROMPT + metaTxt },
          prov.image(dataUrl)
        ]
      }]
    };
    if (prov.extra) Object.assign(body, prov.extra);
    const isTimeout = e => /abort/i.test(String(e && e.message || "")) || (e && e.name === "AbortError");
    // Fallback chain: if the primary (thinking) model times out, retry once
    // with the provider's fast model instead of surfacing an error.
    let models = [resolveModel()];
    if (getProvider() === "gemini" && resolveModel() !== prov.fastModel) models.push(prov.fastModel);
    let j = null, usedModel = null, lastErr = null, fellBack = false;
    for (let m = 0; m < models.length; m++) {
      body.model = models[m];
      try {
        j = await fetchJSON(prov.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
          body: JSON.stringify(body)
        }, 180000);
        usedModel = models[m];
        fellBack = m > 0;
        break;
      } catch (err) {
        lastErr = err;
        if (!isTimeout(err)) throw mapProvErr(err, prov);
      }
    }
    if (!j) {
      throw new Error("The vision model didn\u2019t respond within 180s even after an automatic retry with the faster " + prov.fastModel + " (thinking models and free-tier queues can be slow) \u2014 try again in a minute, or switch Provider.");
    }
    const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    const verdict = parseVerdict(text);
    verdict.model = usedModel || resolveModel();
    verdict.provider = getProvider();
    if (fellBack) verdict.fallback = true;
    return verdict;
  }

  /* Entry-type consistency override: a "market" label is only truthful when the
   * entry sits at/near the live price. If the AI says market but its entry is
   * far away (stale chart price or a bad level), the displayed type is
   * downgraded to pullback-limit so the user is never told to "act now" at a
   * price that isn't there. Mismatch stays reportable for transparency. */
  const MARKET_TOL_PIPS = 10;
  function entryTypeMismatch(entryType, distPips) {
    return entryType === "market" && distPips != null && distPips > MARKET_TOL_PIPS;
  }
  function effectiveEntryType(entryType, distPips) {
    const t = entryType || (distPips != null ? (distPips <= MARKET_TOL_PIPS ? "market" : "pullback-limit") : null);
    if (entryTypeMismatch(t, distPips)) return "pullback-limit";
    return t;
  }

  const api = { PROVIDERS, RETIRED, resolveModel, getKey, setKey, getProvider, setProvider, getModel, setModel, hasKey, getEnsemble, setEnsemble, ensembleStatus, analyzeImage, testConnection, maybeDownscale, parseVerdict, PROMPT, entryTypeMismatch, effectiveEntryType, MARKET_TOL_PIPS };
  root.FXLensAIVision = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
