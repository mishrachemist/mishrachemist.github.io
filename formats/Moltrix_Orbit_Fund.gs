/*
 * Moltrix Orbit — daily Fundamentals list (17-Dec-2026)
 * Once a day (09:00 IST) the Fundamentals tab's "🔥 Volume + Turnover" shares (in both Final List Volume and
 * Final List Turnover of the script's own V&T screen) are scored with the dashboard's own code (fundScore_,
 * Screener.in + Yahoo) and saved as JSON in the hidden sheet ORBIT_FUND!A1. The Moltrix Calls script
 * (Moltrix Orbit Telegram bot) reads that cell and posts the list once a day.
 * This file is not in the GitHub updater's manifest, so "Update scripts from GitHub" never touches it.
 * Run ORBIT_FUND_SETUP once (makes the daily trigger and fills the sheet now).
 */
const ORBIT_FUND_SHEET = "ORBIT_FUND";

function ORBIT_FUND_SETUP() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "ORBIT_FUND_DAILY").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("ORBIT_FUND_DAILY").timeBased().everyDays(1).atHour(9).nearMinute(0).inTimezone("Asia/Kolkata").create();
  const r = ORBIT_FUND_DAILY();
  Logger.log("Daily trigger made (09:00 IST). Now: " + r);
  return r;
}

function ORBIT_FUND_DAILY() {
  const own = vtPayload_();
  if (!own) throw new Error("V&T screen not ready (VT_JSON empty or old)");
  const codes = a => [...new Set((a || []).map(r => String(r.code || "").toUpperCase()).filter(Boolean))];
  const ts = new Set(codes(own.turnover));
  const both = codes(own.volume).filter(x => ts.has(x));
  const mine = fundReadList_(), cache = CacheService.getUserCache(), t0 = Date.now();
  const list = [];
  both.forEach(sym => {
    if (Date.now() - t0 > 300000) { list.push({ sym, err: "time limit" }); return; }   // stay inside the 6-minute run
    try {
      const me = mine.find(x => x.sym === sym) || { gov: null, note: "" };
      let raw = null;
      try { raw = JSON.parse(cache.get("FUND_" + sym) || "null"); } catch (e) {}
      if (!raw) {     // same as fundOne() in the dashboard
        raw = { sym, at: Utilities.formatDate(new Date(), "Asia/Kolkata", "dd MMM yyyy, HH:mm") };
        try { raw.scr = fetchScreener_(sym); } catch (e) { raw.scrErr = String(e.message || e).slice(0, 120); }
        try { raw.px = fetchYahoo_(sym + ".NS"); raw.nifty = fetchYahoo_("^NSEI"); } catch (e) { raw.pxErr = String(e.message || e).slice(0, 120); }
        try { cache.put("FUND_" + sym, JSON.stringify(raw), 21600); } catch (e) {}
      }
      const d = fundScore_(raw, me);
      list.push({ sym, name: d.name || "", price: d.price, score: d.score, coverage: d.coverage, verdict: d.verdict });
    } catch (e) { list.push({ sym, err: String(e.message || e).slice(0, 80) }); }
  });
  list.sort((a, b) => (typeof b.score === "number" ? b.score : -1) - (typeof a.score === "number" ? a.score : -1));
  const out = { dataDate: own.dataDate || "", built: new Date().toISOString(), count: list.length, list };
  const ss = getV5Sheet_();
  let sh = ss.getSheetByName(ORBIT_FUND_SHEET);
  if (!sh) { sh = ss.insertSheet(ORBIT_FUND_SHEET); try { sh.hideSheet(); } catch (e) {} }
  sh.getRange("A1").setValue(JSON.stringify(out));
  return list.length + " Volume + Turnover shares saved";
}
