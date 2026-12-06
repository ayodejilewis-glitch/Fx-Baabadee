/* Imperium-FX \u2014 High-impact event calendar (schedule-based)
 * Provides the known release days of the market-moving scheduled events used by
 * the event-aware risk filter in the Backtest Lab:
 *   - FOMC rate decisions (federalreserve.gov published schedule)
 *   - ECB Governing Council monetary policy decisions (ecb.europa.eu published schedule)
 *   - US non-farm payrolls (first Friday of each month, approximate \u2014 holidays
 *     occasionally push it to the second Friday)
 * CPI, GDP, PCE and BoE/BoJ decisions are NOT covered yet \u2014 the filter is a
 * floor, not a complete event map. Honest limitation, stated in the UI too.
 */
(function (root) {
  "use strict";

  /* FOMC decision days (day 2 of each meeting). */
  const FOMC = [
    "2024-01-31", "2024-03-20", "2024-05-01", "2024-06-12", "2024-07-31", "2024-09-18", "2024-11-07", "2024-12-18",
    "2025-01-29", "2025-03-19", "2025-05-07", "2025-06-18", "2025-07-30", "2025-09-17", "2025-10-29", "2025-12-10",
    "2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17", "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09"
  ];

  /* ECB monetary policy decision days (day 2, always a Thursday). */
  const ECB = [
    "2024-01-25", "2024-03-07", "2024-04-11", "2024-06-06", "2024-07-18", "2024-09-12", "2024-10-17", "2024-12-12",
    "2025-01-30", "2025-03-06", "2025-04-17", "2025-06-05", "2025-07-24", "2025-09-11", "2025-10-30", "2025-12-18",
    "2026-02-05", "2026-03-19", "2026-04-30", "2026-06-11", "2026-07-23", "2026-09-10", "2026-10-29", "2026-12-17"
  ];

  /* US non-farm payrolls: first Friday of each month (approximate). */
  function firstFridays(fromYear, toYear) {
    const out = [];
    for (let y = fromYear; y <= toYear; y++) {
      for (let m = 0; m < 12; m++) {
        const d = new Date(Date.UTC(y, m, 1));
        while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
        out.push(d.toISOString().slice(0, 10));
      }
    }
    return out;
  }

  const NFP = firstFridays(2024, 2027);

  function highImpactDates() {
    return new Set([].concat(FOMC, ECB, NFP));
  }

  /* How many calendar days from a signal date until the next high-impact event
   * (inclusive of the event day itself)? Returns null when none within horizon. */
  function daysUntilNextEvent(dateStr, horizonDays, events) {
    const t = Date.parse(dateStr + "T00:00:00Z");
    if (!isFinite(t)) return null;
    const list = events || highImpactDates();
    let best = null;
    list.forEach(e => {
      const te = Date.parse(e + "T00:00:00Z");
      const diff = Math.round((te - t) / 864e5);
      if (diff >= 0 && diff <= (horizonDays || 0) && (best === null || diff < best)) best = diff;
    });
    return best;
  }

  const api = { FOMC, ECB, NFP, firstFridays, highImpactDates, daysUntilNextEvent };
  root.FXLensEvents = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
