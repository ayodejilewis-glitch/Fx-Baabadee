/* Imperium-FX \u2014 AI vision second opinion (Tier 2b)
 * Sends the uploaded chart image to a multimodal model (Mistral Pixtral or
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
      defaultModel: "pixtral-12b-2409",
      image: url => ({ type: "image_url", image_url: url })
    },
    openai: {
      url: "https://api.openai.com/v1/chat/completions",
      defaultModel: "gpt-4o-mini",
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
    '"support":<number or null>,"resistance":<number or null>,"risks":["<short risk>", "..."]}',
    "Rules: HOLD is a valid answer for unclear charts. Confidence reflects chart clarity, not certainty.",
    "If price-axis labels are readable, use them for support/resistance; otherwise use null."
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
    return {
      action, confidence: conf,
      patterns: Array.isArray(v.patterns) ? v.patterns.map(String).slice(0, 6) : [],
      summary: String(v.summary || "").slice(0, 900),
      support: v.support == null || !isFinite(Number(v.support)) ? null : Number(v.support),
      resistance: v.resistance == null || !isFinite(Number(v.resistance)) ? null : Number(v.resistance),
      risks: Array.isArray(v.risks) ? v.risks.map(String).slice(0, 6) : [],
      raw: text
    };
  }

  async function analyzeImage(dataUrl, meta) {
    const apiKey = getKey();
    if (!apiKey) throw new Error("No AI key set \u2014 add one in the AI second-opinion box (free at console.mistral.ai), or skip this step.");
    if (!dataUrl || !/^data:image\//.test(dataUrl)) throw new Error("No chart image available \u2014 upload a chart first.");
    const prov = PROVIDERS[getProvider()];
    const metaTxt = meta && (meta.pair || meta.assumedPairKey || meta.timeframe)
      ? " Chart context: " + [meta.pair || meta.assumedPairKey || "", meta.timeframe || "", meta.currentPrice != null ? "current price " + meta.currentPrice : ""].filter(Boolean).join(", ") + "."
      : "";
    const body = {
      model: getModel(),
      temperature: 0.2,
      max_tokens: 700,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: PROMPT + metaTxt },
          prov.image(dataUrl)
        ]
      }]
    };
    const j = await fetchJSON(prov.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
      body: JSON.stringify(body)
    });
    const text = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    const verdict = parseVerdict(text);
    verdict.model = getModel();
    verdict.provider = getProvider();
    return verdict;
  }

  const api = { PROVIDERS, getKey, setKey, getProvider, setProvider, getModel, setModel, hasKey, getEnsemble, setEnsemble, ensembleStatus, analyzeImage, parseVerdict, PROMPT };
  root.FXLensAIVision = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
