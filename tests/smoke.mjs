// Moltrix smoke test (headless Chrome) - run by the "Test" workflow on every pull request, or by hand:
//   python3 -m http.server 8123 &   then   node tests/smoke.mjs
// Microsoft sign-in is replaced by a stub (no real login). Fails (exit 1) on any page error. Part A: website as a signed-in owner, every menu item clicked, games opened.
// Part B: the Android app's bridge mocked (fake NSE / Yahoo data): F&O option chain, Screener, Log.
// Part C: Moltrix Sheet - formulas incl. Google-style ones, saving to a mocked OneDrive, .xlsx out and in.
// Part D: the phone saves its F&O Screener results to (mocked) OneDrive, the website shows them.
import fs from "node:fs";
import { EXCEL_CASES } from "./excel-cases.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH || "playwright-core");
const BASE = process.env.BASE || "http://localhost:8123";
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => fs.existsSync(p));
const LOCAL_NM = process.env.LOCAL_NM || "";   // optional: serve the CDN libraries from a local node_modules (no internet)
const local = { "@azure/msal-browser@5.16.0/lib/msal-browser.min.js": "@azure/msal-browser/lib/msal-browser.min.js", "jspdf@2.5.1/dist/jspdf.umd.min.js": "jspdf/dist/jspdf.umd.min.js",
  "jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js": "jspdf-autotable/dist/jspdf.plugin.autotable.min.js", "chart.js@4.5.0/dist/chart.umd.min.js": "chart.js/dist/chart.umd.min.js", "xlsx@0.18.5/dist/xlsx.full.min.js": "xlsx/dist/xlsx.full.min.js" };
const MSAL_STUB = "window.msal={PublicClientApplication:class{constructor(){} initialize(){return Promise.resolve()} handleRedirectPromise(){return Promise.resolve(null)} getAllAccounts(){return []} getAccountByHomeId(){return null} getActiveAccount(){return null} setActiveAccount(){} addEventCallback(){} acquireTokenSilent(){return Promise.reject(new Error('test: no sign-in'))} loginRedirect(){return new Promise(()=>{})} acquireTokenRedirect(){return new Promise(()=>{})} logoutRedirect(){return new Promise(()=>{})}}};";
const fails = [];
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
async function newPage(init) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 412, height: 900 }, timezoneId: "Asia/Kolkata" });
  await ctx.route("**/*", route => {
    const u = route.request().url();
    if (u.startsWith(BASE)) return route.continue();
    const m = /cdn\.jsdelivr\.net\/npm\/(.*)$/.exec(u);
    if (m && /msal-browser/.test(m[1])) return route.fulfill({ status: 200, contentType: "application/javascript", body: MSAL_STUB });   // no real Microsoft sign-in in a test
    if (m && LOCAL_NM && local[m[1]]) return route.fulfill({ status: 200, contentType: "application/javascript", body: fs.readFileSync(LOCAL_NM + local[m[1]]) });
    if (m && !LOCAL_NM) return route.continue();
    return route.abort();   // Microsoft sign-in, Graph, fonts, weather ... not needed for the test
  });
  if (init) {
    // the mocked NSE data is dated 20-Nov-2026 (expiries 20/24/25-Nov): keep the page's clock on that day, 11:30 IST,
    // otherwise every expiry is in the past once the real date has moved on and the option chain is never built
    await ctx.clock.setFixedTime(new Date("2026-11-20T06:00:00Z"));
    await ctx.addInitScript(init, "20-Nov-2026");
  }
  const p = await ctx.newPage();
  const errs = []; p.on("pageerror", e => errs.push(String(e).slice(0, 300)));
  p.on("dialog", d => d.dismiss());
  await p.route("**/index.html", async r => { const res = await r.fetch(); r.fulfill({ response: res, body: (await res.text()).replace(/ integrity="[^"]+"/g, "") }); });
  await p.goto(BASE + "/index.html", { waitUntil: "load" });
  await p.waitForTimeout(2500);
  return { p, errs, ctx };
}
const signIn = p => p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test", name: "Test" }; showSignedIn(); });

// ---------- A: website ----------
{
  const { p, errs, ctx } = await newPage(null);
  await signIn(p); await p.waitForTimeout(2000);
  const n = await p.evaluate(async () => {
    const items = [...document.querySelectorAll(".navItem, .bottomTabItem, .navDrawerItem")].filter(e => !/signout|logout|switchacc|apk|qr/i.test(e.id + " " + (e.dataset.drawerAction || "")));
    for (const el of items) { try { el.click(); } catch (e) {} await new Promise(r => setTimeout(r, 30)); document.querySelectorAll(".mzBkOv, #mzErrBox").forEach(x => x.remove()); }
    return items.length;
  });
  await p.evaluate(() => window.openGames && window.openGames()); await p.waitForTimeout(2500);
  const games = await p.evaluate(() => { const o = document.getElementById("gamesOverlay"); return !!o && !o.classList.contains("hidden"); });
  const errlog = await p.evaluate(() => { window.mzErr("Test", "sample error"); document.querySelector('[data-drawer-action="errlog"]').click(); const b = document.getElementById("mzErrBox"); const ok = !!b && /sample error/.test(b.textContent); if (b) b.remove(); return ok; });
  const pdfPrev = await p.evaluate(async () => { try { const d = new jspdf.jsPDF(); d.text("Moltrix", 20, 20); d.addPage(); await renderPdfPagesAsImages(d, "t.pdf"); return document.querySelectorAll("#pdfPages canvas").length; } catch (e) { return String(e); } });   // phone preview (pdf.js)
  if (pdfPrev !== 2) fails.push("A: PDF preview on the phone did not draw 2 pages: " + pdfPrev);
  if (!errlog) fails.push("A: error log did not show the sample error");
  if (!games) fails.push("A: games did not open");
  if (n < 50) fails.push("A: only " + n + " menu items found");
  // 22-Dec-2026: Market → Gold / Silver inside page: only the opened metal's data, chart, drawer, change of purity
  const gs = await p.evaluate(async () => {
    const U = a => ({ g1: a, g10: a * 10, g100: a * 100, kg: a * 1000, oz: a * 31.1, tola: a * 11.664 }), h = b => Array.from({ length: 800 }, (_, i) => [new Date(Date.now() - (799 - i) * 864e5).toISOString().slice(0, 10), b * (1 + Math.sin(i / 40) / 10)]);
    bxDebug.set({ fetchedAt: new Date().toISOString(), updated: "Tuesday, 22 Dec 2026 11:05 PM", gold: [Object.assign({ k: 24 }, U(12420)), Object.assign({ k: 22 }, U(11385))], silver: [Object.assign({ p: 999, name: "Fine" }, U(146)), Object.assign({ p: 925, name: "Sterling" }, U(135))],
      live: [{ name: "Gold · India MCX", unit: "₹/10 g", price: 123868, chg: -719, pct: -0.58, high: 124946, low: 123344, prev: 124587, time: "22 Dec, 23:05" }], news: [{ t: "Silver test", d: "22 Dec 2026", u: "javascript:alert(1)" }], hist: { gold: h(124200), silver: h(146000) } });
    const out = {}; for (const m of ["gold", "silver"]) { bxDebug.open(m); await new Promise(r => setTimeout(r, 200)); const b = document.getElementById("bxBody");
      b.querySelector(`.bnPurs [data-p="${m === "gold" ? 22 : 925}"]`).click(); out[m] = { your: b.querySelector(".bnYour .bnPrice").textContent, ch: b.querySelectorAll("#bxChart .ln, #bxRatio .ln").length, ex: b.querySelectorAll(".bnEx").length, news: b.querySelectorAll(".bnNews").length, js: b.querySelectorAll('a[href^="javascript"]').length, chg: b.querySelectorAll(".bnChg em").length }; }
    document.getElementById("bxBack").click(); return out; });
  if (JSON.stringify(gs) !== JSON.stringify({ gold: { your: "₹113,850", ch: 2, ex: 1, news: 0, js: 0, chg: 4 }, silver: { your: "₹135,000", ch: 2, ex: 0, news: 1, js: 0, chg: 4 } })) fails.push("Gold / Silver page " + JSON.stringify(gs));
  errs.forEach(e => fails.push("A: " + e));
  console.log(`A website: ${n} menu items clicked, games ${games ? "open" : "NOT open"}, error log ${errlog ? "ok" : "NOT ok"}, ${errs.length} page errors`);
  await ctx.close();
}

// ---------- B: Android app (mocked NSE / Yahoo) ----------
const NATIVE_MOCK = (today) => {
  const store = {}; let call = 0; window.__calls = [];
  const spotOf = { NIFTY: 25600, BANKNIFTY: 57800, FINNIFTY: 27100, MIDCPNIFTY: 13300, RELIANCE: 1510 };
  const stepOf = { NIFTY: 50, BANKNIFTY: 100, FINNIFTY: 50, MIDCPNIFTY: 25, RELIANCE: 10 };
  function chain(sym, exp, bump) {
    const S = spotOf[sym] || 1000, st = stepOf[sym] || 10, data = [];
    for (let i = -20; i <= 20; i++) {
      const k = Math.round(S / st) * st + i * st;
      const tv = Math.max(0.5, 120 * Math.exp(-Math.abs(k - S) / (6 * st)));
      const ceL = Math.max(0, S - k) + tv * (i === 0 ? bump : 1), peL = Math.max(0, k - S) + tv;
      const ceOI = 50000 + (k === Math.round(S / st) * st + 8 * st ? 400000 : 0) + Math.max(0, i) * 9000;
      const peOI = 50000 + (k === Math.round(S / st) * st - 6 * st ? 350000 : 0) + Math.max(0, -i) * 9500;
      data.push({ strikePrice: k, expiryDate: exp,
        CE: { strikePrice: k, expiryDate: exp, openInterest: ceOI, changeinOpenInterest: (i >= -2 && i <= 2) ? 3000 : 1000, lastPrice: +ceL.toFixed(2), impliedVolatility: 11.5, underlyingValue: S },
        PE: { strikePrice: k, expiryDate: exp, openInterest: peOI, changeinOpenInterest: (i >= -2 && i <= 2) ? 9000 : 1500, lastPrice: +peL.toFixed(2), impliedVolatility: 12.1, underlyingValue: S } });
    }
    return { records: { expiryDates: [exp], data, timestamp: "20-Nov-2026 11:30:00", underlyingValue: S } };
  }
  function bars(sym) { const S = spotOf[sym] || 1000, out = []; const now = Math.floor(Date.now() / 1000); for (let i = 300; i >= 0; i--) { const c = S * (0.985 + 0.015 * (300 - i) / 300); out.push({ t: now - i * 300, c, h: c * 1.001, l: c * 0.999, o: c, v: 1000 }); }
    return { chart: { result: [{ meta: { regularMarketPrice: S, chartPreviousClose: S / 1.01, currency: "INR", gmtoffset: 19800 }, timestamp: out.map(x => x.t), indicators: { quote: [{ open: out.map(x => x.o), high: out.map(x => x.h), low: out.map(x => x.l), close: out.map(x => x.c), volume: out.map(x => x.v) }] } }] } }; }
  function bars5(sym) {   // 12-Dec-2026 Order Block: 5 sessions of 5-min candles; yesterday a down candle, then a strong move (up or down) - an order block
    const n = +(/STK(\d+)/.exec(sym) || [0, 0])[1], side = n % 3 !== 0 ? 1 : -1, out = []; const now = Math.floor(Date.now() / 1000);
    let seed = n * 13 + 5; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 - 0.5; };
    let p = 500 + n * 37; const days = [];
    for (let d = 8; d >= 0 && days.length < 5; d--) { const dt = new Date(Date.now() - d * 86400000); if (dt.getUTCDay() % 6) days.push(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), 3, 45) / 1000); }
    days.slice(-5).forEach((t0, di, A) => {
      for (let s = 0; s < 75; s++) {
        const t = t0 + s * 300; if (t + 300 > now) break;
        let o = p, c = p * (1 + rnd() * 0.002);
        if (di === A.length - 2 && s >= 30 && s <= 32) c = o * (1 - side * 0.0015);        // the order-block candle (against the move)
        if (di === A.length - 2 && s >= 33 && s <= 41) c = o * (1 + side * 0.004);         // the impulse
        if (di === A.length - 1) c = o * (1 + side * 0.0008 + rnd() * 0.002);             // today
        out.push({ t, o, h: Math.max(o, c) * 1.0007, l: Math.min(o, c) * 0.9993, c, v: s >= 33 && s <= 41 ? 90000 : 30000 }); p = c;
      }
    });
    return { chart: { result: [{ timestamp: out.map(x => x.t), indicators: { quote: [{ open: out.map(x => x.o), high: out.map(x => x.h), low: out.map(x => x.l), close: out.map(x => x.c), volume: out.map(x => x.v) }] } }] } };
  }
  function bars15(sym) {   // 22 sessions of 15-min candles, rising; today's last candle with big volume
    const out = []; const now = new Date(); const dayMs = 86400000; let price = 1000, k = 0;
    const strong = /STK(1|2|4)\.NS$/.test(sym) ? -1 : 1; let seed = sym.length * 7 + 3; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 - 0.5; };
    for (let d = 21; d >= 0; d--) {
      const day = new Date(now.getTime() - d * dayMs); const wd = day.getUTCDay(); if (wd === 0 || wd === 6) continue;
      const y = day.getUTCFullYear(), m = day.getUTCMonth(), dd = day.getUTCDate();
      for (let s = 0; s < 25; s++) {
        const t = Date.UTC(y, m, dd, 3, 45) / 1000 + s * 900; if (t + 900 > now.getTime() / 1000) break;
        price *= 1 + strong * 0.0009 + rnd() * 0.006; k++;
        const o = price * (1 - 0.0008 * strong), c = price;
        out.push({ t, o, h: Math.max(o, c) * 1.001, l: Math.min(o, c) * 0.999, c, v: (d === 0 && t + 1800 > now.getTime() / 1000) ? 90000 : 30000 });
      }
    }
    return { chart: { result: [{ timestamp: out.map(x => x.t), indicators: { quote: [{ open: out.map(x => x.o), high: out.map(x => x.h), low: out.map(x => x.l), close: out.map(x => x.c), volume: out.map(x => x.v) }] } }] } };
  }
  window.__bump = 1;
  const reply = (id, s, t) => setTimeout(() => { store[id] = JSON.stringify({ s, t }); window.mzMkDone && window.mzMkDone(id); }, 20);
  window.MoltrixApp = { version: () => "3", lockOn: () => false, lockPossible: () => false, setLock() {}, notifyOn: () => false, notifyAllowed: () => true, setBars() {}, setNotify() {}, gameMode() {}, saveFile() {}, shareFile() {}, shareText() {}, askNotify() {},
    notify(t, bd) { window.__calls.push("NOTIFY " + t + " | " + bd); }, gwOn: false, gammaWatchOn() { return this.gwOn; }, gammaWatchStatus() { return this.gwOn ? "11:05 · NIFTY 25600.00 · watching" : ""; }, gammaWatch(on, cfg) { this.gwOn = on; window.__calls.push("GW " + on + " " + cfg); },
    widgets: {}, open: "", widgetSet(k, j) { this.widgets[k] = JSON.parse(j); }, takeOpen() { const o = this.open; this.open = ""; return o; },
    mkTake(id) { const r = store[id]; delete store[id]; return r || ""; },
    mkGet(id, page, path) { window.__calls.push(page.replace("https://www.", "") + " " + path);
      const sym = (/symbol=([^&]+)/.exec(path) || [])[1];
      if (/contract-info/.test(path)) return reply(id, 200, JSON.stringify({ expiryDates: ({ NIFTY: [today, "24-Nov-2026"], BANKNIFTY: ["25-Nov-2026", "30-Dec-2026"], FINNIFTY: ["25-Nov-2026"], MIDCPNIFTY: ["25-Nov-2026"] })[decodeURIComponent(sym)] || ["25-Nov-2026", "30-Dec-2026"] }));
      if (/option-chain-v3/.test(path)) return reply(id, 200, JSON.stringify(chain(decodeURIComponent(sym), decodeURIComponent((/expiry=([^&]+)/.exec(path) || [])[1]), window.__bump)));
      // 12-Dec-2026 Order Block → Big players: OI spurts + bulk / block deals
      if (/live-analysis-oi-spurts-underlyings/.test(path)) { const D = []; for (let n = 1; n < 60; n++) D.push({ symbol: "STK" + n, latestOI: 100000 + n * 900, prevOI: 100000, changeInOI: n * 900, volume: 5000 }); return reply(id, 200, JSON.stringify({ data: D })); }
      if (/snapshot-capital-market-largedeal/.test(path)) return reply(id, 200, JSON.stringify({ as_on_date: "19-Nov-2026", BULK_DEALS_DATA: [{ date: "19-Nov-2026", symbol: "STK2", clientName: "SOME FUND", buySell: "BUY", qty: "1500000", watp: "590.5" }], BLOCK_DEALS_DATA: [{ date: "19-Nov-2026", symbol: "STK5", clientName: "OTHER FUND", buySell: "SELL", qty: "800000", watp: "690" }] }));
      // 12-Dec-2026 Order Block: NSE sector index lists (a few F&O shares each)
      if (/equity-stockIndices\?index=NIFTY%20(BANK|IT|AUTO|PHARMA|METAL)$/.test(path)) { const ix = ["BANK", "IT", "AUTO", "PHARMA", "METAL"].indexOf(/NIFTY%20(\w+)$/.exec(path)[1]); const L = [{ symbol: "IDX", priority: 1 }]; for (let n = ix * 10 + 1; n <= ix * 10 + 8; n++) L.push({ symbol: "STK" + n, priority: 0 }); return reply(id, 200, JSON.stringify({ data: L })); }
      if (/equity-stockIndices\?index=NIFTY%20/.test(path) && !/NIFTY%20500/.test(path)) return reply(id, 404, "");
      if (/equity-stockIndex/.test(path)) { const L = [{ symbol: "SECURITIES IN F&O", priority: 1 }]; for (let n = 0; n < 60; n++) { const base = 500 + n * 37; const up = n % 3 !== 0; L.push({ symbol: n === 0 ? "RELIANCE" : "STK" + n, priority: 0, open: base, dayHigh: base * (up ? 1.03 : 1.01), dayLow: base * 0.995, lastPrice: base * (up ? 1.028 : 0.999), previousClose: base * 0.99, pChange: up ? 3.8 - n * 0.03 : -0.1, totalTradedVolume: 100000 }); } return reply(id, 200, JSON.stringify({ data: L })); }
      if (/allIndices/.test(path)) return reply(id, 200, JSON.stringify({ data: [{ index: "NIFTY 50", last: 25600 }, { index: "INDIA VIX", last: 13.25 }] }));
      reply(id, 404, "");
    },
    webGet(id, url) { window.__calls.push("web " + url); if (/sec_bhavdata_full_/.test(url)) { const d = +url.slice(-12, -10); let t = "SYMBOL, SERIES, DATE1, TTL_TRD_QNTY, DELIV_QTY, DELIV_PER\n"; for (let n = 1; n < 60; n++) t += `STK${n}, EQ, x, 1000, 500, ${n % 4 === 0 && d % 2 ? 75 : 40}\n`; return reply(id, 200, t); } reply(id, 200, /\.csv/.test(url) ? "a,b\n1,2\n3,4" : "<html><body><table><tr><th>X</th><th>Y</th></tr><tr><td>5</td><td>six</td></tr></table><ul><li>p</li><li>q</li></ul></body></html>"); },
    httpGet(id, url) { if (/screener\/predefined/.test(url)) { window.__calls.push("yscr " + url); const q = []; for (let n = 0; n < 30; n++) { const b = 50 + n * 7, up = n % 2 === 0; q.push({ symbol: "US" + n, quoteType: "EQUITY", regularMarketPrice: b * (up ? 1.028 : 0.972), regularMarketOpen: b, regularMarketDayHigh: b * (up ? 1.03 : 1.002), regularMarketDayLow: b * (up ? 0.998 : 0.97), regularMarketPreviousClose: b * (up ? 0.99 : 1.01), regularMarketChangePercent: up ? 3.8 : -3.8 }); } return reply(id, 200, JSON.stringify({ finance: { result: [{ quotes: q }] } })); }
      if (/interval=5m&range=5d/.test(url)) { const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]); window.__calls.push("y5 " + sym); return reply(id, 200, JSON.stringify(bars5(sym))); }
      if (/interval=15m/.test(url)) { const sym = decodeURIComponent(url.split("/chart/")[1].split("?")[0]); window.__calls.push("y15 " + sym); return reply(id, 200, JSON.stringify(bars15(sym))); } window.__calls.push("yahoo " + url.split("/chart/")[1]); const s = decodeURIComponent(url.split("/chart/")[1].split("?")[0]); const map = { "^NSEI": "NIFTY", "^NSEBANK": "BANKNIFTY", "NIFTY_FIN_SERVICE.NS": "FINNIFTY", "NIFTY_MID_SELECT.NS": "MIDCPNIFTY", "RELIANCE.NS": "RELIANCE" }; reply(id, 200, JSON.stringify(bars(map[s]))); }
  };
};
{
  const { p, errs, ctx } = await newPage(NATIVE_MOCK);
  await p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; document.body.classList.add("isOwner"); window.canMarket = () => true;
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-marketdash"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; } });
  await p.evaluate(() => { localStorage.setItem("fnoTab", "chain"); document.querySelector('#marketSubNav [data-submkt="fno"]').click(); });
  await p.waitForTimeout(3000);
  const chain = await p.evaluate(() => { const d = mzFno._test.state.data.NIFTY; return d ? { pcr: d.a.pcr, mp: d.a.maxPain, sig: d.sig.signal } : null; });
  if (!chain || !(chain.pcr > 0) || !chain.mp) fails.push("B: option chain not built " + JSON.stringify(chain));
  await p.evaluate(() => document.getElementById("gwTgl").click()); await p.waitForTimeout(600);
  const gw = await p.evaluate(() => (document.getElementById("gwTgl") || {}).textContent || "none");
  if (!/ON/.test(gw)) fails.push("B: background watch toggle " + gw);
  await p.evaluate(() => document.querySelector('[data-ftab="scr"]').click()); await p.waitForTimeout(6000);
  const sc = await p.evaluate(() => { const S = mzFno._test.scr; return { u: S.universe, n: S.list.length, err: S.err }; });
  if (!(sc.u > 0 && sc.n > 0) || sc.err) fails.push("B: screener " + JSON.stringify(sc));
  await p.evaluate(() => document.querySelector('[data-ftab="log"]').click()); await p.waitForTimeout(2500);
  const lg = await p.evaluate(() => mzFno._test.logLoad().length);
  // 25-Dec-2026: the share's own index - no PUT while it is bullish, no CALL while it is bearish; not found = not counted; every live call was looked at
  const ixr = await p.evaluate(async () => { const T = mzFno._test, o = [], r = (side, ix) => T.pickChecks({ at: Date.now() }, { q: { symbol: "SBIN", side }, ix, a: { go: "now", score: 9, chk: [], hv: 20 }, opt: { thp: 2, iv: 20, spr: 1, lv: "greeks" } }).chk.find(x => x.k === "ix").ok;
    for (const [up, dn] of [[true, false], [false, true], [false, false], [null, null]]) for (const sd of [1, -1]) o.push(r(sd, { n: "X", up, dn, txt: "" }));
    const L = ["SBIN", "TCS", "NOSUCH"].map(symbol => ({ q: { symbol } })); await T.indexTrend(L, { up: true, dn: false, txt: "N" }, { tz: "Asia/Kolkata" }); 
    const seen = T.scr.list.filter(x => x.pick && x.a.go === "now"); return o.join(" ") + " | " + L.map(x => x.ix.n + (x.ix.up === true && x.ix.txt === "N" ? "=N" : "")).join(", ") + " | " + seen.every(x => x.ix && x.ix.n && x.pick.chk.some(c => c.k === "ix")); });
  if (ixr !== "true false false true true true   | Nifty PSU Bank, Nifty IT, Nifty 50=N | true") fails.push("B: index of the share " + ixr);
  // 18-Dec-2026: Screener option calls carry the Greeks (mocked chain has IV) and the ⭐ Pick checks; at most 4 ⭐ a day
  const gk = await p.evaluate(() => { const L = mzFno._test.logLoad().filter(e => e.src === "scr");
    const X = mzFno._test.scr.idx || [];
    return { n: L.length, greeks: L.filter(e => typeof e.dl === "number" && typeof e.thp === "number").length, pc: L.filter(e => e.pc).length, pk: L.filter(e => e.pk).length, lv: [...new Set(L.map(e => e.lv))].join(","), ex: L[0] ? { dl: L[0].dl, gm: L[0].gm, thp: L[0].thp, iv: L[0].iv, hv: L[0].hv, p: L[0].entry, sl: L[0].sl, t1: L[0].t1 } : null,
      idx: X.map(r => r.q.symbol + ":" + (r.err || (r.a && r.a.signal))).join(" | "), idxCards: document.querySelectorAll("#fnoRoot .sHead").length }; });
  if (!gk.n || gk.greeks !== gk.n || gk.pc !== gk.n) fails.push("B: screener Greeks / ⭐ Pick " + JSON.stringify(gk));
  if ((gk.idx.match(/\|/g) || []).length !== 3 || /NIFTY:(undefined|null)/.test(gk.idx)) fails.push("B: screener indices " + gk.idx);
  console.log("B app: screener Greeks", JSON.stringify(gk));
  // 18-Dec-2026: day-end summary JPG for the bots (made from today's ⭐ calls in the Log)
  const sj = await p.evaluate(async () => { const T = mzFno._test, d = "2026-11-20", t = Date.parse("2026-11-20T05:00:00Z") / 1000;
    const rows = T.sumRows(d).concat([
      { e: { kind: "opt", sym: "RELIANCE", strike: 1500, type: "CE", exp: "25-Nov-2026", t, entry: 32.5, sl: 26, t1: 39, t2: 45.5, status: "T2" }, s: 1, lot: 500, exit: 45.5, traded: true, amt: 16250, pl: 6500 },
      { e: { kind: "opt", sym: "NIFTY", strike: 25600, type: "PE", exp: "24-Nov-2026", t, entry: 120, sl: 98, t1: 142, t2: 164, status: "SL" }, s: 1, lot: 75, exit: 98, traded: true, amt: 9000, pl: -1650 },
      { e: { kind: "opt", sym: "INFY", strike: 1600, type: "CE", exp: "25-Nov-2026", t, entry: 21, sl: 17, t1: 25, t2: 29, status: "NOT WATCHED" }, s: 1, lot: null, exit: null, traded: true, amt: null, pl: null }]);
    const j = await T.sumJpg(d, rows); return { n: j.n, pl: j.pl, jpg: j.url.startsWith("data:image/jpeg"), len: j.url.length, url: j.url }; });
  if (!sj.jpg || sj.n !== 3 || sj.pl !== 4850) fails.push("B: day-end summary JPG " + JSON.stringify({ n: sj.n, pl: sj.pl, jpg: sj.jpg }));
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT, Buffer.from(sj.url.split(",")[1], "base64"));
  console.log("B app: day-end summary JPG", sj.n, "rows, net", sj.pl, ",", Math.round(sj.len * 0.75 / 1024), "KB");
  // 25-Dec-2026: after charges on 1 lot (worked out by hand: 100 → 140 × 10 = 400 − 50.34; 100 → 80 × 10 = −200 − 49.19), by cap, SL in %
  const nt = await p.evaluate(async () => { const T = mzFno._test, r = x => x == null ? null : Math.round(x * 100) / 100, o = []; T.setCaps({ "2026-H1": { AAA: "S" }, "2026-H2": { AAA: "M", BBB: "L" } });
    const e = (sym, status, x) => Object.assign({ kind: "opt", sym, day: "2026-12-24", t: 1798086600, strike: 100, type: "CE", entry: 100, sl: 80, t1: 120, t2: 140, lot: 10, status, bk: 1, pk: true }, x);
    const L = [e("AAA", "T2"), e("BBB", "SL"), e("CCC", "SQ OFF", { lastP: 110 }), e("NIFTY", "SL", { idx: true }), e("AAA", "SL", { lot: undefined }), e("AAA", "NOT WATCHED"), e("AAA", "ACTIVE")];
    o.push(L.map(x => r(T.netOf(x))).join(" "), L.map(T.capOf).join(","), T.capOf(e("AAA", "T2", { day: "2026-06-30" })) + T.capOf(e("AAA", "T2", { day: "2027-03-01" })), T.slPct(100, 80), T.optCost === mzFno._bt.optCost);
    const s = T.netStats(L); o.push([s.n, s.nf, s.win, r(s.tot)].join(" ")); const h = document.createElement("div"); h.innerHTML = T.netBox(L, "2026-12-24", "2026-12-18"); o.push(h.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(h.textContent));
    const j = await T.sumJpg("2026-12-24", L.map(x => ({ e: x, lot: x.lot || null, traded: true, exit: x.status === "T2" ? 140 : x.status === "SL" ? 80 : x.status === "SQ OFF" ? 110 : null, amt: x.lot ? 1000 : null, pl: !x.lot || /ACTIVE|WATCH/.test(x.status) ? null : x.status === "T2" ? 400 : x.status === "SL" ? -200 : 100, pct: 0 }))); o.push(j.pl + " " + r(j.net)); T.setCaps(null); await T.capLoad(); o.push(T.capOf(e("RELIANCE", "T2")) + T.capOf(e("MCX", "T2"))); return { t: o.join(" | "), url: j.url }; });
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT + "3.jpg", Buffer.from(nt.url.split(",")[1], "base64"));
  const ntWant = "349.66 -249.19 50.24 -249.19    | M,L,,I,M,M,M | SM |  (−20.0 %) | true | 4 1 2 -98.48 | 3 false | 100 -98.48 | LM";
  if (nt.t !== ntWant) fails.push("B: after charges " + nt.t);
  // 23-Dec-2026: ⭐⭐ = ⭐ shares at or above the middle HV, T1 1:2 / T2 1:3, own log entry and result, own summary
  const ds = await p.evaluate(async () => { const T = mzFno._test, keep = T.logLoad(), day = new Date(Date.now() + 19800000).toISOString().slice(0, 10), t = Math.floor(Date.now() / 1000), o = {};
    o.med = [T.hvMedian(Array.from({ length: 11 }, (_, i) => ({ a: { hv: 20 + i } })).concat({ a: null }, { a: { hv: null } })), T.hvMedian([{ a: { hv: 30 } }])];
    const R = hv => T.twoOf({ q: {}, a: { hv }, opt: { p: 100, sl: 80 } }, 25); o.two = [R(25), R(24.9), R(null)].map(x => [x.ok, x.t1, x.t2]);
    const base = { kind: "opt", src: "scr", sym: "ZZZ", strike: 100, type: "CE", exp: "25-Nov-2026", day, t, entry: 100, sl: 80, status: "ACTIVE", lot: 10, final: false };
    const mk = () => [Object.assign({ key: day + "|opt|ZZZ|100CE", pk: true, t1: 120, t2: 140 }, base), Object.assign({ key: day + "|opt|ZZZ|100CE|2", ds: true, t1: 140, t2: 160 }, base)];
    const px = v => T.logWatchOptions("ZZZ", { exp: "25-Nov-2026", rows: [{ k: 100, ce: { lastPrice: v }, pe: null }] }), st = () => T.logLoad().map(e => e.status + ":" + (e.r == null ? "" : e.r)).join(" / ");
    o.path = []; T.logSave(mk()); for (const v of [125, 141, 161]) { px(v); o.path.push(st()); }
    T.logSave(mk()); px(125); px(79); o.path.push(st()); T.logSave(mk()); px(79); o.path.push(st());
    T.logSave(mk()); px(161);
    // the rule from 23-Dec-2026 evening: one exit at 1:2, SL stays - T1 touched and back to SL is a loss
    const mb = () => mk().map(e => Object.assign(e, { bk: 1 })); o.bk = [];
    for (const P of [[125, 79], [125, 141], [79], [125, 110], [141, 79], [141, 161]]) { T.logSave(mb()); P.forEach(px); o.bk.push(st()); }
    T.logSave(mb()); px(161); o.bs = [T.sumRows(day)[0].pl, T.sumRows(day, true)[0].pl]; o.url1 = (await T.sumJpg(day, T.sumRows(day))).url; T.logSave(mk()); px(161);
    const r1 = T.sumRows(day), r2 = T.sumRows(day, true); o.sum = [r1.length, r1[0].pl, r2.length, r2[0].pl]; o.url = (await T.sumJpg(day, r2, true)).url;
    T.logSave(keep); return o; });
  const dsWant = { med: [25, null], two: [[true, 140, 160], [false, 140, 160], [false, 140, 160]], path: ["ACTIVE · T1: / ACTIVE:", "T2:2 / ACTIVE · T1:", "T2:2 / T2:3", "T1:1 / SL:-1", "SL:-1 / SL:-1"], bk: ["SL:-1 / SL:-1", "T2:2 / ACTIVE:", "SL:-1 / SL:-1", "ACTIVE: / ACTIVE:", "T2:2 / SL:-1", "T2:2 / T2:3"], bs: [400, 600], sum: [1, 400, 1, 600] };
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT + "1.jpg", Buffer.from(ds.url1.split(",")[1], "base64")); delete ds.url1;
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT + "2.jpg", Buffer.from(ds.url.split(",")[1], "base64")); delete ds.url;
  if (JSON.stringify(ds) !== JSON.stringify(dsWant)) fails.push("B: ⭐⭐ calls " + JSON.stringify(ds));
  // 23-Dec-2026: 🕰️ Backtest (js/fno-bt.js), started with its own button: made-up candles; later candles must not change earlier calls
  // 23-Dec-2026: the Log tab opens as tiles; every tile opens its own part, the phone's back returns to the tiles
  const lgt = await p.evaluate(async () => { const q = x => [...document.querySelectorAll("#fnoRoot " + x)], keys = q(".fLogTile").map(x => x.dataset.log), o = { keys: keys.join(), bad: [] };
    const hid = []; for (let el = document.getElementById("fnoRoot"); el && el !== document.body; el = el.parentElement) if (el.classList.contains("hidden")) { hid.push(el); el.classList.remove("hidden"); }
    for (const k of keys) { q(`.fLogTile[data-log="${k}"]`)[0].click(); if (q(".fLogTile").length || !q(".fLogBack").length || !q(".fBox").length) o.bad.push(k); if (!appBackStep() || q(".fLogTile").length !== keys.length) o.bad.push(k + " back"); if (q(".fLogBack")[0]) q(".fLogBack")[0].click(); } hid.forEach(el => el.classList.add("hidden")); return o; });
  if (JSON.stringify(lgt) !== '{"keys":"star,star2,scr,chain,study,bt,btd,bt5,gam,live,all","bad":[]}') fails.push("B: Log tiles " + JSON.stringify(lgt));
  await p.evaluate(() => document.querySelector('#fnoRoot [data-log="bt"]').click());
  const bt = await p.evaluate(async () => {
    const F = mzFno._bt, keep = { yahoo: F.yahoo, listOf: F.listOf, lots: F.lots, saved: F.saved }, T = mzFnoBt._test, days = [], o = {}; let cut = null;
    for (let i = 1; days.length < 30; i++) { const d = new Date(Date.now() - i * 864e5); if (d.getUTCDay() % 6) days.unshift(d.toISOString().slice(0, 10)); }
    F.listOf = async () => Array.from({ length: 36 }, (_, i) => ({ symbol: "BTS" + i })); F.lots = async () => ({}); F.saved = () => {};
    F.yahoo = async (sym, iv) => { const n = iv === "5m" ? 3 : 1, out = []; let seed = 7; for (const c of sym) seed = (seed * 31 + c.charCodeAt(0)) % 233280; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 - 0.5; };
      let pr = 200 + Math.abs(rnd()) * 3000;
      days.forEach((d, di) => { const dr = rnd() * 0.0035, vo = 0.002 + Math.abs(rnd()) * 0.003, t0 = Date.parse(d + "T03:45:00Z") / 1000;
        for (let s = 0; s < 25; s++) { const c = pr * (1 + (cut && (di > cut[0] || di === cut[0] && s >= cut[1]) ? -3 : 1) * (dr + rnd() * vo)), v = 20000 + Math.abs(rnd()) * 120000; let q = pr;
          for (let k = 0; k < n; k++) { const e = pr + (c - pr) * (k + 1) / n; out.push({ t: t0 + (s * 3 + k * 3 / n) * 300, o: q, c: e, h: Math.max(q, e) * 1.0008, l: Math.min(q, e) * 0.9992, v: v / n }); q = e; } pr = c; } });
      return out; };
    const go = async () => { document.querySelector('#fnoRoot [data-act="btrun"]').click(); for (let i = 0; i < 300 && (mzFnoBt.busy() || !i); i++) await new Promise(r => setTimeout(r, 200)); return mzFnoBt.load(); };
    const A = await go(); cut = [22, 10]; const B = await go(), f = R => JSON.stringify(R.rows.filter(x => x.d < days[22] || x.d === days[22] && x.h <= "11:30").map(x => [x.d, x.h, x.s, x.k, x.y, x.e, x.sl]));
    Object.assign(o, { err: T.S.err, days: A.days.length, some: A.rows.length > 5, same: f(A) === f(B), diff: JSON.stringify(A.rows) !== JSON.stringify(B.rows), shown: [1, 2].map(i => { document.querySelector(`#fnoRoot [data-act="btview${i}"]`).click(); return document.querySelectorAll("#fnoRoot .btT tbody tr").length; }).join() });
    document.querySelector('#fnoRoot [data-act="btview0"]').click();
    o.exp = T.expiries("2026-11-20", ["2026-11-20", "2026-11-23", "2026-11-25"])[0]; o.bs = T.bs("CE", 100, 100, 1, 0.2).toFixed(2) + "/" + T.bs("PE", 100, 100, 1, 0.2).toFixed(2);
    const t0 = Date.parse("2026-12-01T05:00:00Z") / 1000, q = { exp: "2026-12-29", k: 1000, type: "CE", p: 30.05, sl: 24.05, t1: 36.05, t2: 42.05 };
    const w = (c, two) => { const b = c.map((x, i) => ({ t: t0 + i * 300, o: x[0], h: x[1], l: x[2], c: x[3] })); b.sec = 300; const z = T.follow(q, 1, 25, t0, "2026-12-01", b, two); return z.u.map(x => x[0] + x[1]).join("/"); };
    o.f = [w([[1000, 1040, 980, 1000]]), w([[1000, 1011, 999, 1010], [1010, 1030, 1009, 1029]]), w([[1000, 1013, 999, 1012], [1012, 1012, 970, 975]]), w([[1000, 1013, 999, 1012], [1012, 1012, 970, 975]], true)].join();
    Object.assign(F, keep); return o; });
  if (process.env.BTSHOT) for (const [k, n] of [["#fnoRoot", ""], ["back", "2"]]) { if (k === "back") await p.evaluate(() => document.querySelector("#fnoRoot .fLogBack").click());
    await p.evaluate(() => { const d = document.createElement("div"); d.id = "section-marketdash"; d.dataset.shot = "1"; d.style.cssText = "display:block;position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#efe9dd;padding:8px"; d.append(document.getElementById("fnoRoot").cloneNode(true)); document.body.append(d); });
    await p.waitForTimeout(700); await p.screenshot({ path: process.env.BTSHOT.replace(".png", n + ".png") }); await p.evaluate(() => document.querySelector("[data-shot]").remove()); }
  // 24-Dec-2026: results too big for localStorage are kept in IndexedDB, also found by the background page (no js/fno-bt.js there)
  const big = await p.evaluate(async () => {
    const B = mzFnoBt, T = B._test, o = {}, R = { v: 2, at: 1, days: [], rows: Array.from({ length: 60000 }, (_, i) => ({ s: "SHARE" + i, pad: "x".repeat(100) })) };
    localStorage.setItem("fnoBtD", "{}"); await T.keep("fnoBtD", R, "errD"); o.err = T.S.errD; o.ls = localStorage.getItem("fnoBtD"); o.n = B.load("fnoBtD").rows.length;
    window.mzFnoBt = null; o.bg = (await mzFno._test.btSaved()).map(x => x ? x.rows.length > 0 : null).join(); window.mzFnoBt = B;
    delete T.RES.fnoBtD; delete T.RES.fnoBt; const q = indexedDB.open("mzDhan"); await new Promise(r => { q.onsuccess = () => { const x = q.result.transaction("d", "readwrite"); x.objectStore("d").clear(); x.oncomplete = r; }; }); q.result.close(); return o; });
  // 24-Dec-2026: 📊 Study - charges, a real edge is found and holds, pure noise is (nearly) never called proven, the last 2 months do not touch the choice
  const std = await p.evaluate(() => { const T = mzFnoBt._test, days = Array.from({ length: 126 }, (_, i) => new Date(Date.UTC(2026, 5, 24 + i)).toISOString().slice(0, 10));
    const make = (seed, edge, late) => { const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, rows = [];
      days.forEach((d, di) => { for (let i = 0; i < 14; i++) { const iv = +(0.6 + rnd() * 0.7).toFixed(2), y = rnd() < 0.5 ? "CE" : "PE", win = rnd() < 0.35 + (edge && iv < 0.8 ? 0.25 : 0) - (late && di >= 84 ? 0.3 : 0), u = win ? ["T2", 2, 40] : ["SL", -1, -20], z = [[u, u, u], "", 0, 0];
        rows.push({ d, h: "1" + Math.floor(rnd() * 4) + ":" + (rnd() < 0.5 ? "00" : "30"), s: "S" + i, k: 100, y, x: new Date(Date.parse(d) + (3 + Math.floor(rnd() * 28)) * 864e5).toISOString().slice(0, 10), e: 100, sl: 80, t1: 120, t2: 140, lot: 150, a: z, b: i % 2 ? z : null, f: { sc: 8 + i % 3, rs: +(50 + rnd() * 20).toFixed(2), rv: +(1 + rnd() * 3).toFixed(2), hv: 20, hm: +(rnd() * 2).toFixed(2), ch: +(rnd() * 4).toFixed(2), nf: i % 5 ? 1 : 0, iv, th: +(2 + rnd() * 3).toFixed(2) } }); } });
      return { v: 2, real: 1, at: seed, days, n: 218, no: 0, ivx: 0, rows, log: {} }; };
    const o = { c: T.cost(100, 100, 100).toFixed(1) }, t0 = performance.now(), E = T.study(make(7, true)).best; o.edge = E.ok + " " + E.cs.some(c => c.name === "IV ÷ HV"); o.fast = performance.now() - t0 < 4000;
    let y = 0; for (let i = 1; i <= 20; i++) { const b = T.study(make(i * 977, false)).best; if (b && b.ok === "yes") y++; } o.noise = y <= 2;
    const f = R => JSON.stringify(((b => [b.k, b.q, b.cs.map(c => [c.name, c.t]), b.tr])(T.study(R).best))); o.blind = f(make(7, true)) === f(make(7, true, true)); o.late = T.study(make(7, true, true)).best.te.r < E.te.r;
    T.RES.fnoBtD = make(7, true); T.S.view = 4; const h = document.createElement("div"); h.innerHTML = mzFnoBt.page(true, null); o.rows = h.querySelectorAll("table").length + "/" + h.querySelectorAll('[data-act^="btview"]').length; o.bad = /NaN|undefined|Infinity/.test(h.textContent);
    T.RES.fnoBtD.rows.forEach(x => delete x.f); T.RES.fnoBtD = Object.assign({}, T.RES.fnoBtD); h.innerHTML = mzFnoBt.page(true, null); o.old = /once more/.test(h.textContent); delete T.RES.fnoBtD; T.S.view = 0; return o; });
  if (JSON.stringify(std) !== JSON.stringify({ c: "70.9", edge: "yes true", fast: true, noise: true, blind: true, late: true, rows: "2/5", bad: false, old: true })) fails.push("B: Dhan study " + JSON.stringify(std));
  // 24-Dec-2026: Dhan 5 years - parts, a lost connection goes on by itself, downloads thrown away, finished parts not asked again, same rows as the slow way
  const fy = await p.evaluate(async () => {
    const F = mzFno._bt, T = mzFnoBt._test, keep = { callT: F.callT, lots: F.lots, bl: T.G5.parts }, had = MoltrixApp.dhanGet, o = {}, H = {}; let reqs = 0, drop = 700, opt = 0; T.S.gap = 0; MoltrixApp.dhanGet = () => {};
    const syms = Array.from({ length: 60 }, (_, i) => "ZZ" + i), id = Object.fromEntries(syms.map((x, i) => [x, String(100 + i)])); { const m = {}; for (let y = 2021; y < 2027; y++) for (let k = 1; k < 13; k++) m[y + "-" + String(k).padStart(2, "0")] = { s: Object.fromEntries(syms.filter(x => x !== "ZZ7").map(x => [x, 500 + k])) }; T.setLists({ m }); } await T.dbPut("5syms", syms); await T.dbPut("ids", { at: Date.now(), m: id }); F.lots = async () => Object.fromEntries(syms.map(x => [x, 500]));
    const rn = n => { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); return ((x ^ x >>> 16) >>> 0) / 4294967296; };
    const base = s => 300 + s % 100 * 20, px = (s, t) => { const d = Math.floor(t / 86400), k = Math.floor(t % 86400 / 900) - 15, nf = rn(d * 7 + 1) - 0.5, dr = nf * 0.02 + (rn(d * 131 + s * 17) - 0.5) * 0.04; return base(s) * (1 + Math.sin(d / 9 + s) * 0.05) * (1 + dr * Math.min(1, (k + 1) / 20) + (rn(d * 977 + s * 31 + k) - 0.5) * 0.002); };
    const wk = d => ![0, 6].includes(new Date(d * 864e5).getUTCDay());
    F.callT = async (ms, fn, what, body) => { reqs++; if (drop > 0 && reqs > drop && reqs <= drop + 24) { o.msg = o.msg || /No answer .*Unable to resolve/.test(T.S.msg); return { s: 0, t: "Unable to resolve host" }; } if (drop > 0 && reqs > 900 && reqs <= 930) { o.lim = o.lim || /too many requests/.test(T.S.msg); return { s: 429, t: "" }; } const q = JSON.parse(body), s = +q.securityId, a = Date.parse(q.fromDate) / 864e5, b = Date.parse(q.toDate) / 864e5, g = {};
      if (what === "intraday") { ["timestamp", "open", "high", "low", "close", "volume"].forEach(k => g[k] = []); for (let d = a; d < b; d++) if (wk(d)) for (let i = 0; i < 25; i++) { const t = d * 86400 + 13500 + i * 900, x = px(s, t - 900), y = px(s, t); g.timestamp.push(t); g.open.push(x); g.close.push(y); g.high.push(Math.max(x, y) * 1.0004); g.low.push(Math.min(x, y) * 0.9996); g.volume.push(1e5 * (0.6 + rn(t + s) * 3)); } return { s: 200, t: JSON.stringify(g) }; }
      opt++; if (s === 105) return { s: 400, t: JSON.stringify({ errorCode: "DH-907", errorMessage: "no data" }) }; ["timestamp", "open", "high", "low", "close", "iv", "strike", "spot"].forEach(k => g[k] = []); const off = +(q.strike.slice(3) || 0), st = 10, ce = q.drvOptionType === "CALL";
      for (let i = 0; i < 375; i++) { const t = a * 86400 + 13500 + i * 60, sp = px(s, t) * (1 + (rn(t + s) - 0.5) * 0.004), k = Math.round(sp / st) * st + off * st, v = mzFnoBt._test.bs(ce ? "CE" : "PE", sp, k, 25 / 365, 0.2); g.timestamp.push(t); g.strike.push(k); g.spot.push(sp); g.iv.push(20); g.open.push(v); g.close.push(v); g.high.push(v * 1.003); g.low.push(v * 0.997); }
      return { s: 200, t: JSON.stringify({ data: { ce: ce ? g : null, pe: ce ? null : g } }) }; };
    const L = T.parts5(), two = [L[0], L[4]]; o.n = L.length > 18 && L.length < 24 && L[0] === "2026-12-13"; L.forEach(x => { if (!two.includes(x)) T.G5.parts[x] = { v: 1, a: x, days: [], n: 0, miss: 0, no: 0, ivx: 0, fit: 1, rows: [] }; });
    const t0 = performance.now(); await T.run5(); o.err = T.S.err5; o.sec = performance.now() - t0; const A = two.map(x => T.G5.parts[x]); o.rows = A.every(x => x && x.rows.length > 10); o.hash = [A.map(x => x.rows.length), opt, JSON.stringify(A.map(x => x.rows)).split("").reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)].join(); o.real = A.every(x => x && !x.rows.some(y => y.s === "ZZ7") && x.rows.every(y => y.lot === 500 + +y.d.slice(5, 7))); o.none = A.every(x => x && !x.rows.some(y => y.s === "ZZ5") && x.no > 0);
    o.left = (await T.dbKeys("5o|")).length + "/" + (await T.dbKeys("5c|NSE_EQ|")).filter(k => k.split("|")[3] >= two[1]).length; o.old = A.every(x => x && x.days.every(d => d < "2026-12-24")) && A[0].days.includes("2026-12-23"); const quick = opt; reqs = 0; drop = 0;
    await T.run5(); o.again = reqs < 40; const J = x => JSON.stringify(x.rows); const was = J(A[1]); delete T.G5.parts[two[1]]; { const q = indexedDB.open("mzDhan"); await new Promise(r => { q.onsuccess = () => { const x = q.result.transaction("d", "readwrite"); x.objectStore("d").delete("7r|" + two[1]); x.oncomplete = r; }; }); q.result.close(); }
    const oa = T.price; await T.run5(); o.same = J(T.G5.parts[two[1]]) === was;
    // the saved way of the calls: played again from the minutes it gives the same endings; share candles = the made-up prices
    { let bad = 0, n = 0, sh = 0, shBad = 0, join = 0; for (const a of two) { const W = await T.dbGet("7p|" + a), R = T.G5.parts[a].rows; if (W.prem.length !== R.length) bad += 999;
      R.forEach((x, i) => { if (W.calls.some(c => c.d === x.d && c.h === x.h && c.s === x.s && c.sd === (x.y === "CE" ? 1 : -1) && c.st === "ok" && c.lot === x.lot)) join++; if (!x.a[0]) return; const P = W.prem[i], sl = x.sl / x.e * 1000, t1 = x.t1 / x.e * 1000, t2 = x.t2 / x.e * 1000, m0 = T.PMIN - P.length / 3 + 1; let near = false, st = "15:15"; for (let m = 0; m < P.length / 3 && m0 + m < 915; m++) { const [hi, lo] = [P[m * 3], P[m * 3 + 1]]; if (!hi) continue; if (Math.abs(lo - sl) <= 1 || Math.abs(hi - t2) <= 1) near = true; if (lo <= sl) { st = "SL"; break; } if (hi >= t2) { st = "T2"; break; } } if (near) return; n++; if (st !== x.a[0][2][0]) bad++; });
      W.calls.forEach((c, i) => { const s = +id[c.s], t = Date.parse(c.d + "T00:00:00Z") / 1000 - 19800 + +c.h.slice(0, 2) * 3600 + +c.h.slice(3) * 60, at = i * T.SW; for (const k of [0, 3]) { if (t + k * 900 > Date.parse(c.d + "T00:00:00Z") / 1000 - 19800 + 55000) continue; sh++; if (Math.abs(W.share[at + k * 4] * c.lp - px(s, t + (k - 1) * 900)) > c.lp * 2e-4 || Math.abs(W.share[at + k * 4 + 3] * c.lp - px(s, t + k * 900)) > c.lp * 2e-4) shBad++; } });
      if (join < 1) bad++; o.way = (o.way || "") + (W.calls.length >= R.length && W.calls.some(c => !c.pre) ? "y" : "n"); } o.way += ` ${bad} ${shBad} ${n > 200} ${sh > 500} ${join === two.reduce((q, a) => q + T.G5.parts[a].rows.length, 0)}`; }
    { let bad = 0, n = 0; for (const a of two) { const W = await T.dbGet("7p|" + a); T.G5.parts[a].rows.forEach((x, i) => { if (!x.a[0]) return; const y = JSON.parse(JSON.stringify(x)), R = x.e - x.sl; y.a[0].forEach((u, q) => { const v = u[0] === "SL" ? x.sl : u[0] === "ENTRY" ? x.e : u[0] === "T1" ? x.t1 : u[0] === "T2" ? x.t2 : null; if (v != null) { u[2] = +(v - x.e).toFixed(2); u[1] = +((v - x.e) / R).toFixed(2); } }); T.rejump(y, W.prem[i]); y.a[0].forEach((u, q) => { n++; if (Math.abs(u[2] - x.a[0][q][2]) > x.e * 0.0025 + 0.011) bad++; }); }); } o.jump = `${bad <= n * 0.01 ? 0 : bad} ${n > 500}`; }
    // 🌙 Next day: the saved open / close of the next 5 sessions are the made-up prices of exactly those days; the page's sums
    { let n = 0, bad = 0, gone = 0; const nxt = d => { let x = d; do x = kt5.add(x, 1); while ([0, 6].includes(new Date(x + "T00:00:00Z").getUTCDay())); return x; }, kt5 = mzFnoBt.kit, O = mzNext._test.fresh(); for (const a of two) { const W = await T.dbGet("7p|" + a); mzNext._test.add(W, O); W.calls.forEach((c, i) => { let d = c.d; for (let k = 0; k < 5; k++) { d = nxt(d); const t = Date.parse(d + "T00:00:00Z") / 1000, op = W.share[i * T.SW + T.SC * 4 + k * 2], cl = W.share[i * T.SW + T.SC * 4 + k * 2 + 1]; if (!(cl > 0)) { gone++; continue; } n++; if (Math.abs(op * c.lp - px(+id[c.s], t + 13500 - 900)) > c.lp * 2e-4 || Math.abs(cl * c.lp - px(+id[c.s], t + 13500 + 24 * 900)) > c.lp * 2e-4) bad++; } }); }
      const f = O.L.find(x => x.Nc != null), h = document.createElement("div"); O.parts = 99; mzNext._test.set(O, 2); h.innerHTML = mzNext.page(); o.next = `${bad} ${n > 1000} ${gone < n / 2} ${!!f} ${h.querySelectorAll("table").length} ${/NaN|undefined|Infinity/.test(h.textContent)} ${(mzNext._test.net(1, 1, 1.01) * 10000).toFixed(2)} ${(mzNext._test.net(-1, 1, 0.99) * 10000).toFixed(2)}`; mzNext._test.set(null, 0); }
    // 📏 Large, mid or small: AMFI's list of the half year before; every share of NSE's real monthly F&O lists has a cap
    { const C = mzCap._test, h = await C.list(), LM = (await (await fetch("data/fno-lists.json")).json()).m, O = C.fresh(); let miss = 0; for (const m in LM) if (m >= "2022") for (const s in LM[m].s) if (!C.capOf(h, s, m + "-15")) miss++;
      const fake = JSON.parse(JSON.stringify(h)), nm = [...new Set(two.flatMap(a => T.G5.parts[a].rows.map(x => x.s)))]; for (const k in fake) nm.forEach((s, i) => { fake[k][s] = "LMS"[i % 3]; }); let all = 0; for (const a of two) { const R = await T.dbGet("7r|" + a); C.add(R, await T.dbGet("7p|" + a), fake, O); all += R.rows.filter(x => x.a && x.a[0] && x.lot > 0 && x.e > x.sl).length; }
      O.parts = 99; C.set(O, 2); const q = document.createElement("div"); q.innerHTML = mzCap.page(); o.cap = `${miss} ${O.L.length === all} ${C.capOf({ "2024-H1": { A: "S" }, "2024-H2": { A: "M" } }, "A", "2024-06-30")}${C.capOf({ "2024-H1": { A: "S" }, "2024-H2": { A: "M" } }, "A", "2024-07-01")} ${q.querySelectorAll("table").length} ${/NaN|undefined|Infinity/.test(q.textContent)}`; C.set(null, 0); }
    // 🧭 Index filter: index = Nifty's own candles for every index, so the state must be the run's own Nifty check in every call
    { const I = mzIndex._test, J = await I.list(), O = I.fresh(), t = [], c = []; for (const d of [...new Set(two.flatMap(a => T.G5.parts[a].days))].sort()) for (let q = 0; q < 25; q++) { const y = Date.parse(d + "T00:00:00Z") / 1000 + 13500 + q * 900; t.push(y); c.push(px(13, y)); }
      const S0 = { t: Float64Array.from(t), c: Float64Array.from(c) }, bias = I.maker(Object.fromEntries(J.ix.map(x => [x.id, S0])), [...new Set(t.map(x => new Date((x + 19800) * 1000).toISOString().slice(0, 10)))]); O.no = [];
      for (const a of two) I.add(await T.dbGet("7r|" + a), await T.dbGet("7p|" + a), bias, J, O); O.parts = 99; I.set(O, 2); const h = document.createElement("div"); h.innerHTML = mzIndex.page(); o.ixf = `${O.L.length + O.nf > 0} ${O.L.every(r => r.rel === r.nr)} ${h.querySelectorAll("table").length} ${/NaN|undefined|Infinity/.test(h.textContent)}`; I.set(null, 0); }
    // 🎯 Set-up on those parts: "now" ends like the run itself, the trailing SL never books between the first SL and 1:2, the page is whole
    { const G = mzSetup._test, O = G.fresh(); let bad = 0, n = 0; for (const a of two) { const W = await T.dbGet("7p|" + a), R = T.G5.parts[a]; G.add(R, W, O); R.rows.forEach((x, i) => { if (!x.a[0]) return; n++; const g = G.play("now", x, W.prem[i]), u = x.a[0][2]; if (u[0] !== g.why && !(Math.abs(g.p - x.e - u[2]) < x.e * 0.01)) bad++; const t = G.play("trail", x, W.prem[i]), m = (t.p - x.e) / (x.e - x.sl); if (t.why === "SL" && !(Math.abs(m + 1) < 0.01 || m > 1.9 || t.p < x.sl || W.prem[i].some((v, z) => z % 3 === 0 && z > 0 && Math.abs(v * x.e / 1000 - t.p) < 1e-6))) bad += 99; }); }
      const E = { e: 100, sl: 90 }, mk = L => { const P = new Uint16Array(300); for (let m = 0; m < 100; m++) (L[m] || L[L.length - 1]).forEach((v, i) => { P[m * 3 + i] = v * 10; }); return P; }, h1 = G.play("trail", E, mk([[101, 99, 100], [121, 100, 121], [131, 121, 130.5], [130.6, 125, 126]])), h2 = G.play("trail", E, mk([[119, 99, 118], [118, 89, 90]]));
      O.parts = 2; await mzSetup.partDone(); G.set(O, 2); const h = document.createElement("div"); h.innerHTML = mzSetup.page(); o.setup = `${bad <= n * 0.01 ? 0 : bad} ${n > 200} ${O.n === n} ${h1.p} ${h2.p} ${h.querySelectorAll("table").length} ${/NaN|undefined|Infinity/.test(h.textContent)} ${O.dir[1].length > 0}`; G.set(null, 0); }
    const Z = T.sum5(Object.values(T.G5.parts)); o.sum = Z.now[0][1].n > 20 && Z.rule[0][1].n <= Z.now[0][1].n; const h = document.createElement("div"); h.innerHTML = mzFnoBt.page5(); o.html = h.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(h.textContent) + " " + /no verdict/.test(h.textContent);
    { const k = T.G5.parts[two[0]].why || {}; o.why = (k.refused || 0) + (k.skipped || 0) + (k.empty || 0) + (k.notrade || 0) + (k.noiv || 0) + (k.other || 0) === T.G5.parts[two[0]].no; }
    await T.probe5(); o.probe = T.S.err5 + T.S.probe.out.length + " " + T.S.probe.out[0].n + " " + (T.S.probe.out[0].data + T.S.probe.out[0].ref === 15 && T.S.probe.out[0].use > 0) + " " + /Old data/.test(mzFnoBt.page5()); T.S.probe = null;
    o.exp = T.expiries("2025-08-01", ["2025-08-01"]).slice(0, 2).join(); 
    { L.forEach(x => { T.G5.old[x] = { a: x, rows: [], days: [], why: {} }; }); const full = T.cur5() === T.G5.parts; delete T.G5.parts[L[0]]; o.shown = full && T.cur5() === T.G5.old && /Real lists: 18\/19|Real lists: \d+\/\d+/.test(mzFnoBt.page5()); L.forEach(x => delete T.G5.old[x]); T.setLists(null); }
    F.callT = keep.callT; F.lots = keep.lots; T.S.gap = null; Object.keys(T.G5.parts).forEach(k => delete T.G5.parts[k]); if (had) MoltrixApp.dhanGet = had; else delete MoltrixApp.dhanGet;
    const q = indexedDB.open("mzDhan"); await new Promise(r => { q.onsuccess = () => { const x = q.result.transaction("d", "readwrite"); x.objectStore("d").clear(); x.oncomplete = r; }; }); q.result.close(); await mzSetup.partDone(); return o; });
  console.log("B Dhan 5 years:", JSON.stringify(fy)); delete fy.sec; delete fy.hash;
  if (JSON.stringify(fy) !== JSON.stringify({ n: true, msg: true, lim: true, err: "", rows: true, real: true, none: true, left: "0/0", old: true, again: true, same: true, way: "yy 0 0 true true true", jump: "0 true", next: "0 true true true 2 false 9382.02 9387.68", cap: "0 true SM 6 false", ixf: "true true 4 false", setup: "0 true true 130 90 7 false true", sum: true, html: "2 false false", why: true, probe: "8 15 true true", exp: "2025-08-28,2025-09-30", shown: true })) fails.push("B: Dhan 5 years " + JSON.stringify(fy));
  // 24-Dec-2026: 📉 Why calls lose - a planted bad group is left out and holds, noise is not called proven, 2025-26 does not touch the choice
  const lo = await p.evaluate(() => { const T = mzFnoBt._test, days = Array.from({ length: 900 }, (_, i) => new Date(Date.UTC(2022, 4, 9) + i * 1.8 * 864e5).toISOString().slice(0, 10));
    const make = (seed, bad, late) => { const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, rows = [];
      days.forEach(d => { for (let i = 0; i < 6; i++) { const rv = +(1 + rnd() * 3).toFixed(2), p = (bad ? rv >= 3 ? 0.1 : 0.45 : 0.337) - (late && d >= "2025-01-01" ? 0.3 : 0), w = rnd() < p, u = w ? ["T2", 2, 40] : ["SL", -1, -20], z = [[u, u, u], w ? "14:00" : ["11:10", "11:50", "14:20"][i % 3], 0, !w && i === 4 ? 1 : 0];
        rows.push({ d, h: "11:00", s: "S" + i, k: 100, y: rnd() < 0.5 ? "CE" : "PE", x: new Date(Date.parse(d) + 15 * 864e5).toISOString().slice(0, 10), e: 100, sl: 80, lot: 300, a: z, b: null, f: { sc: 8 + i % 3, rs: +(50 + rnd() * 20).toFixed(2), rv, hv: 20, hm: +(rnd() * 2).toFixed(2), ch: +(rnd() * 4).toFixed(2), nf: i % 4 ? 1 : 0, iv: +(0.6 + rnd()).toFixed(2), th: +(1 + rnd() * 2).toFixed(2) } }); } }); return rows; };
    const o = {}, t0 = performance.now(), A = T.lossStudy(make(5, true)), b = A.best; o.found = b.ok + " " + b.cs.some(c => c.name === "Volume ×" && /≥/.test(c.t)); o.out = b.out[1].l > b.out[1].w * 3; o.fast = performance.now() - t0 < 4000; o.ends = A.ends.reduce((n, x) => n + x[1].n, 0) === A.nl && A.ends.length === 4;
    let y = 0; for (let i = 1; i <= 15; i++) if (T.lossStudy(make(i * 997, false)).best.ok === "yes") y++; o.noise = y <= 2; const f = R => { const q = T.lossStudy(R).best; return JSON.stringify([q.q, q.cs.map(c => [c.name, c.t]), q.tr]); }; o.blind = f(make(5, true)) === f(make(5, true, true));
    const L = T.parts5(); L.forEach((a, i) => { T.G5.parts[a] = { v: 1, a, days: [], rows: i ? [] : make(5, true), no: 0, ivx: 0, miss: 0, fit: 1 }; }); const h = document.createElement("div"); h.innerHTML = mzFnoBt.lossPage(); o.page = h.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(h.textContent); L.forEach(a => delete T.G5.parts[a]); return o; });
  // 24-Dec-2026: ⚡ Gamma Hero Zero - expiry days, contract of the day, one call worked out by hand, bought only after the alert, resume
  const gz = await p.evaluate(async () => {
    const G = mzGamma._test, F = mzFno._bt, kt = mzFnoBt.kit, S = kt.S, o = {}, { M0, NM } = G, nan = () => new Float32Array(NM).fill(NaN);
    const sess = Array.from({ length: 1700 }, (_, i) => new Date(Date.UTC(2022, 0, 3 + i)).toISOString().slice(0, 10)).filter(d => ![0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay()) && d !== "2025-10-02" && d !== "2024-08-15"), PL = G.plan(sess, "2026-08-01"), has = (s, d) => PL.some(q => q.s === s && q.d === d);
    o.plan = [has("NIFTY", "2024-08-14"), has("NIFTY", "2025-08-28"), has("NIFTY", "2025-09-02"), !has("NIFTY", "2025-09-04"), has("BANKNIFTY", "2024-11-13"), !has("BANKNIFTY", "2025-01-09"), has("BANKNIFTY", "2025-01-30"), has("BANKNIFTY", "2026-06-30"), !has("BANKNIFTY", "2026-06-23"), has("BANKNIFTY", "2023-09-06"), PL.every(q => /^(BANK)?NIFTY$/.test(q.s))].map(Number).join("");
    const mk = (path, k) => { const v = { d: "2026-06-30", s: "NIFTY", spot: nan().fill(24000), K: {} }, g = [nan(), nan(), nan(), nan()]; for (let m = 0; m < NM; m++) { const x = path(m); g[0][m] = g[3][m] = x; g[1][m] = x * 1.0; g[2][m] = x; } v.K[k || "CE|24100"] = g; return v; }, at = h => G.mi(h);
    // 2.00 till 13:29, 3.20 from 13:30 (+60 %) → bought 13:31 at 3.20, 40 at 14:30 (12.5×), 0.05 at 15:20
    const A = G.prep(mk(m => m < at("13:30") ? 2 : m < at("14:30") ? 3.2 : m < at("14:40") ? 40 : 0.05)), q = G.first(A, G.BASE); o.call = [G.tm(q.m), q.e.toFixed(2), q.top.toFixed(2), q.end.toFixed(2)].join();
    const qy = 10000 / 3.2, sale = qy * 32, ord = Math.ceil(qy / 1800) * 2, tx = (10000 + sale) * 0.0003553, se = (10000 + sale) * 1e-6; o.gain = Math.abs(G.gain(q, 10) - (sale - 10000 - (20 * ord + tx + se) * 1.18 - sale * 0.0015 - 0.3)) < 0.5; o.zero = Math.round(G.money(3.2, 0, 1)); 
    o.early = !G.first(G.prep(mk(m => m < at("12:40") ? 2 : 3.2)), G.BASE); o.dear = !G.first(G.prep(mk(m => m < at("13:30") ? 8 : 12.5)), G.BASE);
    // a made-up Dhan: only WEEK expires that day; three days left to do, then a second run asks for nothing
    const keep = F.callT, had = MoltrixApp.dhanGet; MoltrixApp.dhanGet = () => {}; S.gap = 0; let reqs = 0; const lv = { 13: 24000, 25: 52000, 27: 24500, 442: 13000 };
    F.callT = async (ms, fn, what, body) => { const b = JSON.parse(body), g = {}; if (what === "intraday") { ["timestamp", "open", "high", "low", "close", "volume"].forEach(k => g[k] = []); for (let t = Date.parse(b.fromDate) / 1000; t < Date.parse(b.toDate) / 1000; t += 86400) if (![0, 6].includes(new Date(t * 1000).getUTCDay())) { g.timestamp.push(t + 13500); ["open", "high", "low", "close", "volume"].forEach(k => g[k].push(24000)); } return { s: 200, t: JSON.stringify(g) }; }
      reqs++; const S0 = lv[b.securityId], st = 50, ce = b.drvOptionType === "CALL", off = +(b.strike.slice(3) || 0), t0 = Date.parse(b.fromDate) / 1000 + 13500; ["open", "high", "low", "close", "strike", "spot", "timestamp"].forEach(k => g[k] = []);
      for (let i = 0; i < 375; i++) { const sp = S0 + (i > 300 ? (i - 300) * 4 : 0), k = Math.round(sp / st) * st + off * st, T = (b.expiryFlag === "WEEK" ? 375 - i + 0.5 : 375 - i + 7 * 1440) / 525600, x = mzFnoBt._test.bs(ce ? "CE" : "PE", sp, k, T, 0.12); g.timestamp.push(t0 + i * 60); ["open", "high", "low", "close"].forEach(z => g[z].push(Math.max(0.05, x))); g.strike.push(k); g.spot.push(sp); } return { s: 200, t: JSON.stringify({ data: { ce: ce ? g : null, pe: ce ? null : g } }) }; };
    const today = new Date().toISOString().slice(0, 10), ss = []; for (let d = kt.add(today, -5 * 365 + 5 - 80); d < today; d = kt.add(d, 1)) if (![0, 6].includes(new Date(d + "T00:00:00Z").getUTCDay())) ss.push(d);
    const real = await (await fetch("data/fno-expiries.json")).json(), lst = await (await fetch("data/fno-lists.json")).json(); o.real = Object.keys(lst.m).length > 55 && real.exp.NIFTY.includes("2025-10-20") && !real.exp.NIFTY.includes("2025-10-21");
    { const X = G.plan(real.days, "2026-12-25", real), n = s => X.filter(q => q.s === s).map(q => q.d).sort().join(); o.nse = n("NIFTY") === real.exp.NIFTY.filter(d => d < "2026-12-25").join() && n("BANKNIFTY") === real.exp.BANKNIFTY.filter(d => d < "2026-12-25").join(); o.stk = real.days.every(d => { const z = real.exp.STOCK.find(x => x >= d); return !z || mzFnoBt._test.expiries(d, real.days)[0] === z; }); }
    const all = G.plan(ss, today, real); G.D["gz|2025-10-21|NIFTY"] = { d: "2025-10-21", s: "NIFTY", C: [] }; G.setLoaded(true); all.forEach((x, i) => { if (i > 5) G.D["gz|" + x.d + "|" + x.s] = { none: 1, d: x.d, s: x.s }; }); await mzGamma.run(); o.gone = !G.D["gz|2025-10-21|NIFTY"]; o.err = S.errG; const six = all.slice(0, 6).map(x => G.D["gz|" + x.d + "|" + x.s]); o.six = six.filter(v => v && v.C).length; o.found = six.every(v => v && v.C && v.C.some(x => x.type === "CE" && x.top > 3)); const n1 = reqs; await mzGamma.run(); o.again = reqs === n1; o.done = S.gzDone;
    // the page with made-up days
    Object.keys(G.D).forEach(k => delete G.D[k]); let sd = 3; const rnd = () => { sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    all.forEach(x => { G.D["gz|" + x.d + "|" + x.s] = { d: x.d, s: x.s, C: Array.from({ length: 12 }, () => { const m = at("13:01") + Math.floor(rnd() * 100); return { m, sm: m - 1, e: 0.5 + rnd() * 9.4, jump: 1.3 + rnd(), tr: rnd() - 0.4, type: "CE", strike: 100, k: "CE|100", top: rnd() < 0.08 ? 12 : rnd() * 6, end: 0 }; }).sort((a, b) => a.m - b.m) }; });
    G.reset(); const t1 = performance.now(), h = document.createElement("div"); h.innerHTML = mzGamma.page(); o.fast = performance.now() - t1 < 3000; o.page = h.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(h.textContent);
    Object.keys(G.D).forEach(k => delete G.D[k]); G.reset(); S.gzDone = false; F.callT = keep; S.gap = null; if (had) MoltrixApp.dhanGet = had; else delete MoltrixApp.dhanGet; await kt.dbDel((await kt.dbKeys("gz")).concat(await kt.dbKeys("5c|"))); return o; });
  // 24-Dec-2026: 🔍 Live or backtest? - live calls played again on made-up minutes; endings, ₹ and charges worked out by hand
  const lv = await p.evaluate(async () => {
    const F = mzFno._bt, X = mzFnoBt._test, kt = mzFnoBt.kit, S = kt.S, L = mzLive._test, keep = [F.callT, F.logLoad], had = MoltrixApp.dhanGet, o = {}; MoltrixApp.dhanGet = () => {}; S.gap = 0; await X.dbPut("ids", { at: Date.now(), m: { AAA: "901", BBB: "902", CCC: "903", DDD: "904" } });
    const ts = (d, h) => Date.parse(d + "T" + h + ":00+05:30") / 1000, E = (sym, h, status, extra) => Object.assign({ kind: "opt", src: "scr", pk: true, sym, day: "2026-12-22", t: ts("2026-12-22", h) + 20, exp: "29-Dec-2026", strike: 100, type: "CE", entry: 10, sl: 9, t1: 11, t2: 12, lot: 1000, status, key: "2026-12-22|opt|" + sym + "|100CE" }, extra);
    const log = [E("AAA", "10:30", "T2"), E("BBB", "10:30", "SQ OFF", { lastP: 10.6 }), E("CCC", "11:00", "T1"), E("DDD", "11:00", "SL"), E("ZZZ", "11:00", "SL"), E("AAA", "13:00", "SL", { exp: "25-Jan-2027", strike: 105, entry: 12, sl: 11, t1: 13, t2: 14, key: "jan" }), E("NIFTY", "11:00", "T2", { idx: 1 }), E("AAA", "12:00", "T2", { ds: true, pk: false, key: "x" })]; F.logLoad = () => log;
    // AAA goes to 12.4 at 11:00; BBB's low touches 8.9 at 12:00 and comes back to 10.6; CCC 11.2, then 8.8 at 13:00; DDD never touches 9 and is 9.7 at 15:15; the strike leaves ATM for ATM-1 from 12:30
    const px = { 901: m => m < 105 ? 10 : 12.4, 902: m => m < 160 ? 10 : 10.6, 903: m => m < 150 ? 10 : m < 225 ? 11.2 : 8.8, 904: m => m < 360 ? 9.8 : 9.7 };
    F.callT = async (ms, fn, what, body) => { const b = JSON.parse(body), g = {}; if (what === "intraday") { ["timestamp", "open", "high", "low", "close", "volume"].forEach(k => g[k] = []); for (let t = Date.parse(b.fromDate) / 1000; t < Date.parse(b.toDate) / 1000; t += 86400) if (![0, 6].includes(new Date(t * 1000).getUTCDay())) { g.timestamp.push(t + 13500); ["open", "high", "low", "close", "volume"].forEach(k => g[k].push(24000)); } return { s: 200, t: JSON.stringify(g) }; }
      const off = +(b.strike.slice(3) || 0), f = px[b.securityId]; o.codes = [...new Set((o.codes || []).concat(b.expiryCode))].sort(); if (b.fromDate !== "2026-12-22") o.badReq = 1; ["open", "high", "low", "close", "iv", "strike", "spot", "timestamp"].forEach(k => g[k] = []); for (let m = 0; m < 375; m++) { const atm = m < 195 ? 100 : 105, v = f(m); g.timestamp.push(ts(b.fromDate, "09:15") + m * 60); g.open.push(v); g.high.push(v); g.low.push(b.securityId === "902" && m === 165 ? 8.9 : v); g.close.push(v); g.iv.push(20); g.spot.push(atm); g.strike.push(atm + off * 5); } return { s: 200, t: JSON.stringify({ data: { ce: g, pe: null } }) }; };
    await mzLive.run(); o.err = S.errL || ""; const R = L.rows(); o.end = R.map(q => q.e.sym + ":" + (q.g && q.g.u ? q.g.u[0] + Math.round(q.real) : "nf")).join(); o.log = R.map(q => Math.round(q.log)).join(); o.net = Math.abs(R[0].net - (2400 - X.cost(10, 12.4, 1000))) < 0.01; o.same = R.filter(q => q.same).length;
    o.str = JSON.stringify(L.streaks([1, 1, -1, 1, -1, -1, 1])); const h = document.createElement("div"); h.innerHTML = mzLive.page(); o.page = /NaN|undefined|Infinity/.test(h.textContent) + " " + /5 of 6/.test(h.textContent) + " " + /share not known to Dhan1/.test(h.textContent) + " " + h.querySelectorAll("table").length;
    [F.callT, F.logLoad] = keep; S.gap = null; L.set(null); if (had) MoltrixApp.dhanGet = had; else delete MoltrixApp.dhanGet; await kt.dbDel((await kt.dbKeys("live")).concat(await kt.dbKeys("ids"), await kt.dbKeys("c|"), await kt.dbKeys("o|"))); return o; });
  if (JSON.stringify(lv) !== JSON.stringify({ codes: ["1", "2"], err: "", end: "AAA:T22400,BBB:SL-1000,CCC:SL-1200,DDD:15:15-300,ZZZ:nf,AAA:15:15400", log: "2000,600,1000,-1000,-1000,-1000", net: true, same: 1, str: '{"days":57.14285714285714,"four":25}', page: "false true true 2" })) fails.push("B: live check " + JSON.stringify(lv));
  if (JSON.stringify(gz) !== JSON.stringify({ plan: "11111111111", call: "13:31,3.20,12.50,0.05", gain: true, zero: -10052, early: true, dear: true, real: true, nse: true, stk: true, gone: true, err: "", six: 6, found: true, again: true, done: true, fast: true, page: "5 false" })) fails.push("B: gamma " + JSON.stringify(gz));
  if (JSON.stringify(lo) !== JSON.stringify({ found: "yes true", out: true, fast: true, ends: true, noise: true, blind: true, page: "4 false" })) fails.push("B: loss study " + JSON.stringify(lo));
  if (JSON.stringify(big) !== JSON.stringify({ err: "", ls: null, n: 60000, bg: "true,true" })) fails.push("B: big backtest result " + JSON.stringify(big));
  const btWant = { err: "", days: 18, some: true, same: true, diff: true, shown: "18,18", exp: "2026-11-23", bs: "10.99/5.17", f: "SL-1/SL-1/SL-1,T11/T22/T22,T11/ENTRY0/SL-1,SL-1/SL-1/SL-1" };
  if (JSON.stringify(bt) !== JSON.stringify(btWant)) fails.push("B: backtest " + JSON.stringify(bt));
  // 23-Dec-2026: the 6-month backtest from Dhan: real premium minute by minute, the strike followed at ATM±1…3, a dead token named, nothing asked twice
  const dhn = await p.evaluate(async () => {
    const F = mzFno._bt, T = mzFnoBt._test, keep = F.callT, had = MoltrixApp.dhanGet, o = {}; let mode = "", reqs = 0; T.S.gap = 0;
    const w = (c, two, lost) => { const t0 = Date.parse("2026-11-03T05:00:00Z") / 1000, b = c.map((x, i) => ({ t: t0 + (x[4] == null ? i : x[4]) * 60, o: x[0], h: x[1], l: x[2], c: x[3] })); b.lost = lost ? Array.from({ length: 12 }, (_, i) => t0 + i * 60 - 900) : [];
      const z = T.walk({ p: 100, sl: 80, t1: 120, t2: 140 }, b, two); return z.nf ? "?" : z.u.map(x => x[0] + x[1]).join("/") + (z.both ? "b" : ""); };
    o.w = [w([[100, 125, 79, 100]]), w([[100, 121, 99, 120], [120, 141, 119, 140]]), w([[100, 121, 99, 120], [120, 121, 70, 75]]), w([[100, 121, 99, 120], [120, 121, 70, 75]], true), w([[100, 101, 99, 100], [110, 111, 109, 110, 285]]), w([[100, 101, 99, 100]]), w([[100, 150, 99, 140]], false, true), w([[100, 121, 99, 120], [120, 121, 99, 101], [110, 111, 109, 110, 285]])].join();
    MoltrixApp.dhanGet = () => {}; const step = 10, spot = i => 1000 + i * 0.2, d = "2026-11-03", t0 = Date.parse(d + "T03:45:00Z") / 1000;
    F.callT = async (ms, fn, what, body) => { reqs++; if (mode) return { s: 401, t: JSON.stringify({ errorCode: "DH-901", errorMessage: "token is invalid or expired" }) }; if (what === "profile") return { s: 200, t: '{"dataPlan":"Active"}' };
      const q = JSON.parse(body), g = { timestamp: [], open: [], high: [], low: [], close: [], iv: [], strike: [], spot: [] }; if (what === "intraday") return { s: 200, t: JSON.stringify({ timestamp: [1], open: [1], high: [1], low: [1], close: [1], volume: [1] }) };
      const t = Date.parse(q.fromDate + "T03:45:00Z") / 1000, off = +(q.strike.slice(3) || 0); for (let i = 0; i < 200; i++) { const k = Math.round(spot(i) / step) * step + off * step; g.timestamp.push(t + i * 60); g.strike.push(k); g.spot.push(spot(i)); g.iv.push(20); ["open", "high", "low", "close"].forEach(x => g[x].push(k)); }
      return { s: 200, t: JSON.stringify({ data: { ce: g, pe: null } }) }; };
    const T1 = Array.from({ length: 200 }, (_, i) => t0 + i * 60), K = T1.map((_, i) => Math.round(spot(i) / step) * step), A = [T1, K, K, K, K, K.map(() => 20), K, T1.map((_, i) => spot(i))];
    const B = await T.strikeBars({ A, i: 0, k: 1000, type: "CE", code: 1 }, "9", d); o.bars = B.length; o.lost = B.lost.length; o.one = B.every(x => x.o === 1000); o.reqs = reqs;
    await T.strikeBars({ A, i: 0, k: 1000, type: "CE", code: 1 }, "9", d); o.again = reqs - o.reqs;
    await T.checkD(); o.chk = T.S.chk.map(x => x[1]).join(); mode = "x"; await T.checkD(); o.bad = T.S.chk.map(x => x[1] + (/expired/.test(x[2]) ? "" : x[2])).join(); T.S.chk = null; T.S.gap = null; T.S.errD = "";
    F.callT = keep; if (had) MoltrixApp.dhanGet = had; else delete MoltrixApp.dhanGet; await new Promise(r => { const q = indexedDB.open("mzDhan"); q.onsuccess = () => { const x = q.result.transaction("d", "readwrite"); x.objectStore("d").clear(); x.oncomplete = r; }; }); return o; });
  const dhWant = { w: "SL-1/SL-1/SL-1b,T11/T22/T22,T11/ENTRY0/SL-1,SL-1/SL-1/SL-1,15:150.5/15:150.5/15:150.5,?,?,T11/ENTRY0/15:150.5", bars: 175, lost: 25, one: true, reqs: 3, again: 0, chk: "true,true,true", bad: "false,false,false" };
  if (JSON.stringify(dhn) !== JSON.stringify(dhWant)) fails.push("B: Dhan backtest " + JSON.stringify(dhn));
  const hd = await p.evaluate(() => [mzFno._test.hdISO("26-Jan-2027"), mzFno._test.hdISO("5-Mar-2027"), mzFno._test.hdISO("2027-01-26")]);
  if (hd.join() !== "2027-01-26,2027-03-05,") fails.push("B: NSE holiday date " + JSON.stringify(hd));
  const wc = await p.evaluate(() => typeof mzFno.bgWatch === "function" && typeof mzFno.watchCount() === "number");
  if (!wc) fails.push("B: live watch functions missing");
  const lt = await p.evaluate(() => [mzFno._test.findLot({ a: { b: [{ x: 1 }, { marketLot: "550" }] } }, 0), mzFno._test.findLot({ lotSize: 0 }, 0)]);
  if (lt[0] !== 550 || lt[1] !== null) fails.push("B: lot size from NSE answer " + JSON.stringify(lt));
  const wm = await p.evaluate(() => { const w = MoltrixApp.widgets.mkt; return w ? { n: w.idx.length, nifty: w.idx[0].pcr > 0, scr: !!w.scr } : null; });
  if (!wm || wm.n !== 4 || !wm.nifty || !wm.scr) fails.push("B: market widget data " + JSON.stringify(wm));
  await p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; document.getElementById("app").classList.remove("hidden"); MoltrixApp.open = "scr"; window.mzWidgetOpen(); }); await p.waitForTimeout(1500);
  const wo = await p.evaluate(() => localStorage.getItem("fnoTab"));
  if (wo !== "scr") fails.push("B: widget button (Screener) " + wo);
  // production widget: a fake Prod. sheet (today 3 heats of 30 MT + a MIN row; yesterday 2 heats)
  const wp = await p.evaluate(async () => {
    const ser = iso => Math.round((Date.parse(iso + "T00:00:00Z") - Date.UTC(1899, 11, 30)) / 86400000);
    const t = todayISO(), d = new Date(); d.setDate(d.getDate() - 1); const y = localDateToISO(d);
    const row = (a, heat, mt) => { const r = new Array(28).fill(""); r[0] = a; r[1] = heat; r[27] = mt; return r; };
    const values = [row("", "", ""), row(ser(y), "H1", 20), row("", "H2", 22), row("", "MIN", ""), row(ser(t), "H3", 30), row("", "H4", 30), row("", "H5", 30), row("", "", ""), row("", "MIN", "")];
    window.getToken = async () => "x"; window.getWorkbooksForRange = async () => ({ results: [{ wb: "WB", cru: "A" }], missing: [] });
    window.graphFetch = async () => ({ values });
    return await mzWidgetProd();
  });
  if (!wp || wp.mt !== 90 || wp.heats !== 3 || wp.days.length !== 7 || wp.days[6].mt !== 90 || (wp.yMt !== 42 && new Date().getDate() !== 1)) fails.push("B: production widget " + JSON.stringify(wp));
  // 22-Dec-2026: Intraday is gone - no tile, no module, and the F&O log view with its 📊 Study still works
  await p.evaluate(() => { document.getElementById("backToMarketMenuBtn").click(); document.querySelector('#marketSubNav [data-submkt="fno"]').click(); });
  const st = await p.evaluate(async () => {
    const t = Math.floor(Date.parse("2026-11-19T05:00:00Z") / 1000), L = [];
    for (let i = 0; i < 24; i++) L.push({ key: "k" + i, kind: "opt", src: i % 3 ? "scr" : "chain", sym: "S" + i, strike: 100, type: i % 2 ? "CE" : "PE", day: "2026-12-19", t: t + i * 900, entry: 100, sl: 90, t1: 110, t2: 120, pk: i % 4 === 0,
      status: ["SL", "T1", "T2", "SQ OFF"][i % 4], r: [-1, 1, 2, 0.3][i % 4], final: true, score: 6 + (i % 5), dte: i % 9, ck: { vwap: 1, ema: 1, st: 1, rsi: i % 2, macd: i % 3 ? 1 : 0 } });
    mzFno._test.logSave(L.concat({ key: "old", kind: "stock", sym: "OLDSHARE", day: "2026-12-19", t }));
    document.querySelector('#fnoRoot [data-ftab="log"]').click(); await new Promise(r => setTimeout(r, 1500));
    const V = () => (document.getElementById("fnoLogView") || {}).textContent || "", go = k => document.querySelector(`#fnoRoot [data-log="${k}"]`).click();
    go("study"); const study = V(); go(""); go("all"); const all = V(); go("");
    return { txt: study + all, tile: !!document.querySelector('[data-submkt="intra"]'), mod: !!window.mzIntra }; });
  if (st.tile || st.mod || /OLDSHARE|Intraday/i.test(st.txt)) fails.push("B: Intraday is still there " + JSON.stringify({ tile: st.tile, mod: st.mod }));
  if (!/Study/.test(st.txt) || !/Each check/.test(st.txt) || !/RSI ✗/.test(st.txt) || !/Entry time/.test(st.txt)) fails.push("B: F&O study view " + st.txt.slice(0, 200));
  errs.forEach(e => fails.push("B: " + e));
  console.log(`B app: gamma toggle ${gw}, option chain ${chain ? "PCR " + chain.pcr.toFixed(2) + " · max pain " + chain.mp + " · " + chain.sig : "none"}, screener ${sc.n}/${sc.u}, log ${lg}, widget ${wm ? wm.n + " indices" : "none"} / prod ${wp ? wp.mt + " MT " + wp.heats + " heats" : "none"}, ${errs.length} page errors`);
  await ctx.close();
}
// ---------- C: Moltrix Sheet (Univer grid, Google-style functions, saving to a mocked OneDrive, .xlsx) ----------
{
  const { p, errs, ctx } = await newPage(NATIVE_MOCK);
  const store = {};
  await p.route("https://graph.microsoft.com/**", async r => {
    const u = decodeURIComponent(r.request().url()), m = r.request().method();
    if (/Moltrix Sheets:\/children/.test(u)) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ value: Object.keys(store).map(n => ({ name: n, lastModifiedDateTime: new Date().toISOString(), size: store[n].length })) }) });
    const fm = /Moltrix Sheets\/([^:?]+):\/content/.exec(u);
    if (fm && m === "PUT") { store[fm[1]] = r.request().postData(); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ lastModifiedDateTime: new Date().toISOString() }) }); }
    if (fm) return store[fm[1]] ? r.fulfill({ status: 200, contentType: "application/json", body: store[fm[1]] }) : r.fulfill({ status: 404, body: "" });
    return r.fulfill({ status: 404, body: "{}" });
  });
  await p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; window.getToken = async () => "tok"; document.querySelector('.navItem[data-section="msheet"]').click(); });
  const cells = { 0: { 0: { v: 5, t: 2 }, 1: { f: "=SUM(A1,10)" }, 2: { f: '=SPLIT("a,b",",")' } },
    2: { 0: { v: "Name", t: 1 }, 1: { v: "Dept", t: 1 }, 2: { v: "Pay", t: 1 } }, 3: { 0: { v: "A", t: 1 }, 1: { v: "QA", t: 1 }, 2: { v: 50, t: 2 } },
    4: { 0: { v: "B", t: 1 }, 1: { v: "SMS", t: 1 }, 2: { v: 70, t: 2 } }, 5: { 0: { v: "C", t: 1 }, 1: { v: "QA", t: 1 }, 2: { v: 60, t: 2 } },
    7: { 0: { f: '=QUERY(A3:C6,"select B, sum(C) group by B order by sum(C) desc",1)' } }, 11: { 0: { f: '=GOOGLEFINANCE("NSE:RELIANCE")' }, 1: { f: '=GOOGLEFINANCE("NSE:RELIANCE","changepct")' } },
    12: { 0: { f: '=IMPORTHTML("https://example.com/t","table",1)' } }, 14: { 0: { f: '=XLOOKUP("B",A4:A6,C4:C6)' }, 1: { f: '=TEXTJOIN("-",TRUE,A4:A6)' } } };
  await p.evaluate(c => mzSheet.open("T1", { app: "Moltrix Sheet", v: 1, name: "T1", wb: { id: "ms-t1", name: "T1", sheetOrder: ["s1"], sheets: { s1: { id: "s1", name: "Sheet1", rowCount: 200, columnCount: 20, cellData: c } }, styles: {} } }), cells);
  await p.waitForFunction(() => window.mzSheet._test.cur && window.mzSheet._test.cur.api, null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(5000);
  const g = a => p.evaluate(a => { const c = mzSheet._test.cur; return c ? c.api.getActiveWorkbook().getActiveSheet().getRange(a).getValue() : "no sheet"; }, a);
  const got = { B1: await g("B1"), D1: await g("D1"), A8: await g("A8"), B9: await g("B9"), A12: await g("A12"), B12: await g("B12"), B14: await g("B14"), A15: await g("A15"), B15: await g("B15") };
  const want = { B1: 15, D1: "b", A8: "Dept", B9: 110, A12: 1510, B12: 1, B14: "six", A15: 70, B15: "A-B-C" };
  for (const k in want) if (!(got[k] === want[k] || (typeof want[k] === "number" && Math.abs(got[k] - want[k]) < 1e-6))) fails.push(`C: ${k} = ${JSON.stringify(got[k])}, expected ${JSON.stringify(want[k])}`);
  // an edit is saved to OneDrive a few seconds later
  await p.evaluate(() => mzSheet._test.cur.api.getActiveWorkbook().getActiveSheet().getRange("A1").setValue(7));
  await p.waitForTimeout(5000);
  const saved = (() => { try { const j = JSON.parse(store["T1.json"] || "{}"); return j.wb.sheets.s1.cellData[0][0].v; } catch (e) { return null; } })();
  if (saved !== 7) fails.push("C: edit not saved to OneDrive (" + saved + ")");
  // IMPORTRANGE from another sheet, .xlsx out and back in
  const x = await p.evaluate(async () => {
    const r = await mzSheet._test.readRange({ book: "T1", sheet: "Sheet1", range: "A3:C4" });
    const T = mzSheet._test, buf = T.toXlsx(T.cur.api.getActiveWorkbook().save()), back = T.fromXlsx(new Uint8Array(buf));
    const c = back.sheets[back.sheetOrder[0]].cellData;
    return { r, a1: c[0][0].v, b1f: c[0][1].f, size: buf.byteLength };
  });
  if (JSON.stringify(x.r) !== JSON.stringify([["Name", "Dept", "Pay"], ["A", "QA", 50]]) || x.a1 !== 7 || x.b1f !== "=SUM(A1,10)") fails.push("C: importrange / xlsx " + JSON.stringify(x));
  // Excel functions: a sample with known results, and the ones added in js/sheet-fns.js
  const ex = await p.evaluate(async cases => {
    const ws = mzSheet._test.cur.api.getActiveWorkbook().insertSheet("Excel");
    cases.forEach((c, i) => ws.getRange(i, 0).setValue({ f: "=" + c[0] }));
    const t = [...Array(24).keys()].map(i => i + 1), y = t.map(i => 100 + 2 * (i - 1) + 10 * Math.sin(2 * Math.PI * (i - 1) / 6));
    t.forEach((v, i) => { ws.getRange(i, 5).setValue(v); ws.getRange(i, 6).setValue(+y[i].toFixed(6)); });
    ws.getRange("I1:J3").setValues([[1, 1], [2, 5], [3, 3]]);
    const extra = [['FORECAST.ETS(25,G1:G24,F1:F24)', 148], ['FORECAST.ETS.SEASONALITY(G1:G24,F1:F24)', 6], ['JIS("AB 1")', "ＡＢ　１"], ['INFO("recalc")', "Automatic"],
      ['INDEX(TRIMRANGE(F1:G30),24,1)', 24], ['DETECTLANGUAGE("This is a simple English sentence for the test")', "en"],
      ['INDEX(PIVOTBY({"QA";"SMS";"QA"},{"Q1";"Q1";"Q2"},{10;20;30},"SUM",0),4,4)', 60], ['ROWS(STOCKHISTORY("XNSE:RELIANCE",DATE(2026,11,1),DATE(2026,11,20)))', ">1"]];
    extra.forEach((c, i) => ws.getRange(150 + i, 0).setValue({ f: "=" + c[0] }));
    await new Promise(r => setTimeout(r, 6000));
    const bad = [];
    const ok = (v, w) => w === ">1" ? v > 1 : typeof w === "number" ? typeof v === "number" && Math.abs(v - w) <= 1e-6 * Math.max(1, Math.abs(w)) : w === true ? (v === true || v === 1) : v === w;
    const val = r => { const x = r.getRawValue ? r.getRawValue() : undefined; return x === undefined || x === null ? r.getValue() : x; };
    cases.forEach((c, i) => { const v = val(ws.getRange(i, 0)); if (!ok(v, c[1])) bad.push(c[0] + " = " + JSON.stringify(v) + " (Excel: " + JSON.stringify(c[1]) + ")"); });
    extra.forEach((c, i) => { const v = val(ws.getRange(150 + i, 0)); if (!ok(v, c[1])) bad.push(c[0] + " = " + JSON.stringify(v) + " (expected " + JSON.stringify(c[1]) + ")"); });
    return { n: cases.length + extra.length, bad };
  }, EXCEL_CASES);
  ex.bad.forEach(b => fails.push("C: " + b));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.evaluate(() => mzSheet.close()); await p.waitForTimeout(1500);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT.replace(".png", "-list.png") });
  const listed = await p.evaluate(() => [...document.querySelectorAll("#msList .msItem")].map(b => b.dataset.name));
  if (!listed.includes("T1")) fails.push("C: sheet list " + JSON.stringify(listed));
  errs.forEach(e => fails.push("C: " + e));
  console.log(`C sheet: ${JSON.stringify(got)}, saved A1=${saved}, xlsx ${x.size} bytes, list ${listed.length}, Excel functions ${ex.n - ex.bad.length}/${ex.n}, ${errs.length} page errors`);
  await ctx.close();
}
// ---------- D: website relay (03-Dec-2026) - the phone saves its screener results to OneDrive, the website shows them ----------
{
  let relayBody = null;
  const graphRelay = async (p, serve) => p.route("https://graph.microsoft.com/**", async r => {
    const u = decodeURIComponent(r.request().url()), m = r.request().method();
    if (/scr_relay\.json:\/content/.test(u)) {
      if (m === "PUT") { relayBody = r.request().postData(); return r.fulfill({ status: 200, contentType: "application/json", body: "{}" }); }
      return serve ? r.fulfill({ status: 200, contentType: "application/json", body: relayBody }) : r.fulfill({ status: 404, body: "" });
    }
    return r.fulfill({ status: 404, body: "{}" });
  });
  const openMkt = (p, k) => p.evaluate(k => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; msalInstance.acquireTokenSilent = async () => ({ accessToken: "tok" });
    document.body.classList.add("isOwner"); window.canMarket = () => true;
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-marketdash"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; }
    const b = document.getElementById("backToMarketMenuBtn"); if (b) b.click();
    document.querySelector(`#marketSubNav [data-submkt="${k}"]`).click(); }, k);
  // D1 phone: a Screener scan saves scr_relay.json
  {
    const { p, errs, ctx } = await newPage(NATIVE_MOCK);
    await graphRelay(p, false);
    await p.evaluate(() => localStorage.setItem("fnoTab", "scr"));
    await openMkt(p, "fno"); await p.waitForTimeout(1500);
    await p.evaluate(() => { const a = account; setInterval(() => { account = a; }, 100); });   // the page's own sign-in check clears the test account while it loads
    await p.evaluate(() => document.querySelector('#fnoRoot [data-ftab="scr"]').click()); for (let i = 0; i < 60 && !relayBody; i++) await p.waitForTimeout(500);   // saved about 2 s after the scan and its log check
    if (process.env.DBG) console.log(await p.evaluate(() => { const S = mzFno._test.scr; return JSON.stringify({ n: S.list.length, at: S.at, err: S.err, go: S.list.filter(x => x.a && x.a.go).length, w: S.list.filter(x => x.a && x.a.signal === "WATCH").length, sig: S.list.slice(0, 5).map(x => x.a && x.a.signal) }); }), (relayBody || "").slice(0, 300));
    let R = null; try { R = JSON.parse(relayBody || "null"); } catch (e) {}
    const got = R ? { fno: (R.packs.fno || { list: [] }).list.length, lf: R.logs.fno.length, intra: !!(R.packs.intra || R.packs.us || R.logs.intra) } : null;
    if (!got || !got.fno || got.intra) fails.push("D: phone did not save the Screener " + JSON.stringify(got));
    errs.forEach(e => fails.push("D1: " + e));
    console.log("D phone → OneDrive: " + JSON.stringify(got) + ", " + (relayBody || "").length + " bytes");
    await ctx.close();
  }
  // D2 website: the same file shown read-only
  {
    const { p, errs, ctx } = await newPage(null);
    await graphRelay(p, true);
    await p.evaluate(() => { localStorage.setItem("fnoTab", "chain"); });
    await openMkt(p, "fno"); await p.waitForTimeout(2500);
    const f = await p.evaluate(() => { const r = document.getElementById("fnoRoot"), v = document.getElementById("fnoScrView");
      return { note: (r.querySelector(".relayNote") || {}).textContent || "", cards: v ? v.querySelectorAll(".sCard").length : -1, chainTab: !!r.querySelector('[data-ftab="chain"]'), btn: (v && v.querySelector('[data-act="scan"]') || {}).textContent }; });
    await p.evaluate(() => document.querySelector('#fnoRoot [data-ftab="log"]').click()); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#fnoRoot [data-log="scr"]').click());
    const fl = await p.evaluate(() => (document.getElementById("fnoLogView") || {}).textContent || "");
    if (!/From the phone/.test(f.note) || f.cards < 1 || f.chainTab || !/Reload/.test(f.btn || "")) fails.push("D: website F&O " + JSON.stringify(f));
    if (!/Screener · BUY CE/.test(fl) || /🗑/.test(fl)) fails.push("D: website F&O log " + fl.slice(0, 120));
    errs.forEach(e => fails.push("D2: " + e));
    console.log(`D website: F&O ${f.cards} card(s), "${f.note.slice(0, 60)}"`);
    await ctx.close();
  }
}
// ---------- E: Stock Lot Calculator (03-Dec-2026) - the 6 heap shapes of the sheet ----------
{
  const { p, errs, ctx } = await newPage(null);
  await signIn(p); await p.waitForTimeout(1000);
  const r = await p.evaluate(async () => {
    const c = window.mzStockLot.calc, near = (x, y) => Math.abs(x - y) < 0.001;
    const v = {
      s1: c("1", { A: 13, B: 11.22, a: 9, b: 8.17, h: 2.1 }).V, s2: c("2", { A: 10, B: 6, a: 4, h: 3 }).V, s2p: c("2", { A: 10, B: 6, a: 0, h: 3 }).V,
      s3d: c("3", { D: 10, C: null, h: 3 }).V, s3c: c("3", { D: null, C: 31.4159, h: 3 }).V, s4: c("4", { D1: 10, D2: 4, C1: null, C2: null, h: 2 }).V,
      s5: c("5", { L: 5, W: 4, H: 2.5 }).V, s6: c("6", { s: 2, rows: [[1, 2, 3, 2], [0, 1, null, 1]] }).V, s7: c("7", { A: 13, B: 11.22, a: 9, b: 8.17, h: 2.1 }).V };
    const ok = near(v.s1, 226.0895) && near(v.s2, 3 * 6 * 24 / 6) && near(v.s2p, 60) && near(v.s3d, 78.54) && near(v.s3c, 78.5513) && near(v.s4, 1.0472 * 2 * 39) && near(v.s5, 50) && near(v.s6, 4 * 2 + 4 * 0.5) && near(v.s7, 226.0895);
    // the screen: Stock → Stock Lot Calculator, shape 1, lumps 1.79
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-stock"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; }
    document.querySelector('[data-substock="lot"]').click();
    const set = (id, val) => { const i = document.getElementById(id); i.value = val; i.dispatchEvent(new Event(i.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
    set("slShape", "1"); set("slMat", "0"); set("slLot", "L-7");
    [["A", 13], ["B", 11.22], ["a", 9], ["b", 8.17], ["h", 2.1]].forEach(([k, x]) => set("slF_" + k, x));
    const res = document.getElementById("slResult").textContent;
    document.getElementById("slAdd").click();
    set("slShape", "6"); set("slF_s", 2);
    document.querySelector('#slGridBody input[data-r="0"][data-c="0"]').value = 1; document.querySelector('#slGridBody input[data-r="0"][data-c="0"]').dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("slAdd").click();
    const list = document.getElementById("slList").textContent;
    document.getElementById("slPdf").click(); await new Promise(r => setTimeout(r, 2500));
    return { v, ok, res, list, svg: !!document.querySelector("#slDiagram svg") };
  });
  if (!r.ok) fails.push("E: lot formulas " + JSON.stringify(r.v));
  if (!/226\.090 m³/.test(r.res) || !/404\.700 MT/.test(r.res) || !/\[2\.1\/6 × \(13×11\.22 \+ 9×8\.17/.test(r.res)) fails.push("E: lot screen " + r.res.slice(0, 300));
  if (!/L-7/.test(r.list) || !/Total/.test(r.list) || !r.svg) fails.push("E: lot list " + r.list.slice(0, 200));
  errs.forEach(e => fails.push("E: " + e));
  console.log(`E stock lot: frustum ${r.v.s1.toFixed(3)} m³, list ${r.list.length} chars, ${errs.length} page errors`);
  if (process.env.SHOT) { await p.evaluate(() => { [...document.querySelectorAll("body *")].filter(e => /Access denied/.test(e.textContent || "") && getComputedStyle(e).position === "fixed").forEach(e => e.style.display = "none"); document.querySelectorAll(".pdfPrevOverlay, #pdfPreviewOverlay, .mzBkOv").forEach(x => x.remove()); });
    await p.evaluate(() => { const s = document.getElementById("slShape"); s.value = "1"; s.dispatchEvent(new Event("change", { bubbles: true })); }); await p.waitForTimeout(300);
    await p.locator("#substock-lot .card").screenshot({ path: process.env.SHOT.replace(".png", "-lot.png") }); }
  await ctx.close();
}
// ---------- F: risk review ticker on the Market screen (03-Dec-2026) ----------
{
  const { p, errs, ctx } = await newPage(null);
  let asked = "";
  await p.route("https://script.google.com/**", r => { asked = r.request().url();
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ date: "2026-12-03", pillar: 23.25, gate: "🔴 Geopolitical / Policy Shock (Freeze)",
      items: [{ icon: "⚔️", name: "War / Geopolitical Conflict", nameHi: "युद्ध / भू-राजनीतिक तनाव", word: "Elevated", wordHi: "ऊँचा", score: 2.5, changed: "", evHi: "होर्मुज़ में नाकेबंदी जारी" },
              { icon: "🌐", name: "Global Trade War", nameHi: "वैश्विक व्यापार युद्ध / टैरिफ / प्रतिबंध", word: "Elevated", wordHi: "ऊँचा", score: 2.5, changed: "5 → 2.5", evHi: "नए टैरिफ <b>प्रस्तावित</b>" }] }) }); });
  await signIn(p); await p.waitForTimeout(800);
  const r = await p.evaluate(async () => {
    localStorage.setItem("marketDashUrl", "https://script.google.com/macros/s/TESTID/exec?key=abcdefabcdefabcdefabcdef");
    account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" };
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-marketdash"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; }
    await new Promise(r => setTimeout(r, 1500));
    const t = document.getElementById("rkTicker"), shown = !t.classList.contains("hidden"), txt = t.textContent;
    const before = document.getElementById("marketSubNav").previousElementSibling === t;
    document.querySelector('#marketSubNav [data-submkt="fno"]').click(); await new Promise(r => setTimeout(r, 300));
    const hiddenInTile = t.classList.contains("hidden");
    return { shown, before, hiddenInTile, txt: txt.slice(0, 400), html: document.getElementById("rkRun").innerHTML.includes("<b>प्रस्तावित") };
  });
  if (!r.shown || !r.before || !r.hiddenInTile || !/युद्ध/.test(r.txt) || !/बदला 5 → 2.5/.test(r.txt) || !/फ़्रीज़/.test(r.txt) || r.html || !/api=risknews/.test(asked)) fails.push("F: risk ticker " + JSON.stringify(r) + " " + asked);
  errs.forEach(e => fails.push("F: " + e));
  console.log(`F risk ticker: shown ${r.shown}, above tiles ${r.before}, hidden inside a tile ${r.hiddenInTile}`);
  await ctx.close();
}
// ---------- G: ERP Stock (04-Dec-2026) - the phone app's result shown as a table, Fetch hands over to the ERP part ----------
{
  const { p, errs, ctx } = await newPage(null);
  await signIn(p); await p.waitForTimeout(800);
  const r = await p.evaluate(async () => {
    let sent = null;
    const data = { v: 1, at: Date.now(), from: "2026-12-01", to: "2026-12-04", status: "success",
      cols: ["WS_SEQID", "ITEM_NAME", "UM", "OPENING_QTY", "RECEIPT_QTY", "ISSUE_QTY", "CLOSING_QTY", "EMPTY_COL"],
      rows: [["1", "SPONGE IRON LUMPS", "MT", "1234.5", "300", "280.25", "1254.25", null], ["2", "PIG IRON", "MT", "10", "0", "5", "5", ""]] };
    window.MoltrixApp = { erpStock: () => JSON.stringify({ status: "", statusAt: 0, data }), version: () => "7" };
    window.erpAppOpen = async payload => { sent = payload; };
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-erpprod"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; }
    document.querySelector('[data-suberp="stock"]').click(); await new Promise(r => setTimeout(r, 400));
    const t = document.getElementById("esTable");
    const head = [...t.querySelectorAll("th")].map(x => x.textContent), first = [...t.querySelectorAll("tr")[1].children].map(x => x.textContent);
    document.getElementById("esFrom").value = "2026-12-01"; document.getElementById("esTo").value = "2026-12-03";
    document.getElementById("esFetch").click(); await new Promise(r => setTimeout(r, 300));
    const oldSent = sent;
    document.getElementById("esFind").value = "pig"; document.getElementById("esFind").dispatchEvent(new Event("input"));
    const found = t.querySelectorAll("tr").length - 1;
    document.getElementById("esFind").value = ""; document.getElementById("esFind").dispatchEvent(new Event("input"));
    document.getElementById("esPdf").click(); await new Promise(r => setTimeout(r, 2000));
    // the new app: started inside Moltrix (no separate ERP screen)
    let inside = null; sent = null;
    MoltrixApp.erpStockStart = j => { inside = JSON.parse(j); return "ok"; }; MoltrixApp.erpStockShow = () => {}; MoltrixApp.erpStockStop = () => {};
    document.getElementById("esFetch").disabled = false; document.getElementById("esFetch").click(); await new Promise(r => setTimeout(r, 300));
    const fetchSent = sent; sent = inside;
    return { head, first, sent, fetchSent, found, meta: document.getElementById("esMeta").textContent, fetchShown: !document.getElementById("esFetchRow").classList.contains("hidden") };
  });
  // M2M Report (05-Dec-2026): the ERP's own column names → the ERP screen's names, a Total row, Fetch with mode m2m
  const m2 = await p.evaluate(async () => {
    const data = { v: 1, mode: "m2mrep", at: Date.now(), from: "2026-11-01", to: "2026-12-04",
      cols: ["ROWID_SEQ", "1", "GROUP_SEQ_PARENT_FKEY", "GROUP_SEQ_CHILD_FKEY", "WS_SEQID", "DIV_NAME", "ITEM_GROUP", "ITEM_NAME", "QTYRECD", "QTYISSUED", "AQTYRECD", "AQTYISSUED"],
      rows: [["1", "1", null, null, "9", "SMS", "BL", "ITEM A", "132.782", "196.821", "132.782", "197.528"], ["2", "1", null, null, "9", "SMS", "BL", "ITEM B", null, "631.246", null, "631.246"]] };
    let started = null;
    window.MoltrixApp.erpReport = m => JSON.stringify(m === "m2mrep" ? { status: "", statusAt: 0, data } : {});
    window.MoltrixApp.erpStockStart = j => { started = JSON.parse(j); return "ok"; };
    document.querySelector('[data-suberp="m2mrep"]').click(); await new Promise(r => setTimeout(r, 400));
    const t = document.getElementById("mmTable"), trs = [...t.querySelectorAll("tr")];
    document.getElementById("mmFetch").disabled = false; document.getElementById("mmFetch").click(); await new Promise(r => setTimeout(r, 300));
    return { head: [...trs[0].children].map(x => x.textContent), total: [...trs[trs.length - 1].children].map(x => x.textContent), started };
  });
  if (JSON.stringify(m2.head) !== JSON.stringify(["#", "Division Name", "Item Group", "Item Name", "Accepted Qty", "Issued Qty", "Net Qty (Issued − Accepted)"])
    || m2.total[3] !== "Total" || m2.total[5] !== "828.067" || m2.total[6] !== "695.285" || !m2.started || m2.started.mode !== "m2mrep") fails.push("G: M2M " + JSON.stringify(m2));
  console.log(`G M2M: ${m2.head.length - 1} columns, total row ${m2.total.slice(3).join(" | ")}`);
  // 05-Dec-2026: ERP Production, RM Consumption, GRN, Store Issue - each tile shows its rows, Fetch sends its mode
  const more = await p.evaluate(async () => {
    const sets = {
      prodeng: { cols: ["ROWID_SEQ", "SERIES", "VRDATE", "ITEM_NAME", "BATCHNO", "QTYRECD", "AQTYRECD"], rows: [["1", "Q2", "01-Dec-2026", "BILLET", "1/12/5", "2.97", "5"]], pre: "pe", head: "Heat No" },
      rmcons: { cols: ["ROWID_SEQ", "ITEM_NAME", "VRDATE", "QTYISSUED"], rows: [["1", "IRON ORE PELLET", "02-Dec-2026", "33.31"]], pre: "rc", head: "Consumed Qty (UM)" },
      grn: { cols: ["ROWID_SEQ", "VRDATE", "VRNO", "VENDOR_NAME", "PARTYQTY", "QTYRECD"], rows: [["1", "02-Dec-2026", "GA26D02-0002", "PARTY A", "10", "10"]], pre: "gr", head: "GRN No" },
      issue: { cols: ["ROWID_SEQ", "VRDATE", "VRNO", "DEPT_NAME", "ITEM_NAME", "QTYISSUED"], rows: Array.from({ length: 1200 }, (x, i) => [String(i + 1), "04-Apr-2026", "SQ-" + i, "QUALITY", "GLOVES", "2"]), pre: "si", head: "Department" }
    };
    const started = [];
    window.MoltrixApp.erpReport = m => sets[m] ? JSON.stringify({ status: "", statusAt: 0, data: { v: 1, mode: m, at: Date.now(), from: "2026-12-01", to: "2026-12-02", cols: sets[m].cols, rows: sets[m].rows } }) : "{}";
    window.MoltrixApp.erpStockStart = j => { started.push(JSON.parse(j).mode); return "ok"; };
    const out = {};
    for (const k of Object.keys(sets)) {
      document.querySelector(`[data-suberp="${k}"]`).click(); await new Promise(r => setTimeout(r, 300));
      const t = document.getElementById(sets[k].pre + "Table");
      out[k] = { heads: [...t.querySelectorAll("th")].map(x => x.textContent), rows: t.querySelectorAll("tr").length };
      const f = document.getElementById(sets[k].pre + "Fetch"); f.disabled = false; f.click(); await new Promise(r => setTimeout(r, 200));
      out[k].ok = out[k].heads.includes(sets[k].head);
    }
    return { out, started };
  });
  for (const k of ["prodeng", "rmcons", "grn", "issue"]) if (!more.out[k] || !more.out[k].ok) fails.push("G: " + k + " " + JSON.stringify(more.out[k]));
  if (more.out.issue.rows > 1003) fails.push("G: issue shows more than 1000 rows " + more.out.issue.rows);
  if (JSON.stringify(more.started) !== JSON.stringify(["prodeng", "rmcons", "grn", "issue"])) fails.push("G: fetch modes " + JSON.stringify(more.started));
  console.log(`G more ERP reports: ${Object.keys(more.out).map(k => k + " " + more.out[k].rows + " rows").join(", ")}`);
  const okHead = JSON.stringify(r.head) === JSON.stringify(["#", "Item Name", "UM", "Opening Qty", "Receipt Qty", "Issue Qty", "Closing Qty"]);
  if (!okHead || r.first[3] !== "1,234.5" || r.fetchSent || !r.sent || r.sent.mode !== "stock" || r.sent.from !== "2026-12-01" || r.sent.to !== "2026-12-03" || r.found !== 1 || !/2 row/.test(r.meta) || !r.fetchShown)
    fails.push("G: ERP stock " + JSON.stringify(r));
  errs.forEach(e => fails.push("G: " + e));
  console.log(`G ERP stock: columns ${r.head.length - 1}, first row ${r.first.slice(1, 3).join(" / ")}, fetch → ${JSON.stringify(r.sent)}`);
  if (process.env.SHOT) { await p.evaluate(() => { [...document.querySelectorAll("body *")].filter(e => /Access denied/.test(e.textContent || "") && getComputedStyle(e).position === "fixed").forEach(e => e.style.display = "none"); document.querySelectorAll(".pdfPrevOverlay, #pdfPreviewOverlay, .mzBkOv").forEach(x => x.remove()); });
    await p.locator("#suberp-stock .card").screenshot({ path: process.env.SHOT.replace(".png", "-erpstock.png") }); }
  await ctx.close();
}
// ---------- H: Order Block (12-Dec-2026) - phone scan (mocked NSE / Yahoo), then the website shows the phone's copy ----------
{
  const { p, errs, ctx } = await newPage(NATIVE_MOCK);
  const store = {};
  await p.route("https://graph.microsoft.com/**", async r => {
    const u = r.request().url();
    if (/ob_relay\.json/.test(u) && r.request().method() === "PUT") { store.ob = r.request().postData(); return r.fulfill({ status: 200, body: "{}" }); }
    return r.fulfill({ status: 404, body: "" });
  });
  // the page's own sign-in check clears the test account while it loads: kept in place from before the scan, at every reading of it (24-Dec-2026: a 100 ms repair left a gap in which the one save after the scan could fail)
  await p.evaluate(() => { const a = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; account = a; setInterval(() => { account = a; }, 5); const f = window.mzMkt && mzMkt.relayToken; if (f) mzMkt.relayToken = (...z) => { account = a; return f(...z); }; });
  await p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; document.body.classList.add("isOwner"); window.canMarket = () => true;
    msalInstance.acquireTokenSilent = async () => ({ accessToken: "tok" });
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-marketdash"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; }
    document.querySelector('#marketSubNav [data-submkt="ob"]').click(); });
  await p.waitForTimeout(9000);
  const ob = await p.evaluate(() => { const S = mzOb._test.S, r = document.getElementById("obRoot");
    return { n: S.stocks.length, err: S.err, at: !!S.at, lines: S.stocks.filter(s => s.line && s.line.some(v => v != null)).length, bull: mzOb._test.ranks(1).length, bear: mzOb._test.ranks(-1).length,
      secs: mzOb._test.sectors().map(x => x.name).join(","), vis: !!r && !r.classList.contains("hidden"), up: r.querySelector('[data-k="up"]').textContent, dn: r.querySelector('[data-k="dn"]').textContent,
      tiles: r.querySelectorAll(".obTile").length, rows: r.querySelectorAll(".obRow").length }; });
  const bp = await p.evaluate(() => { const S = mzOb._test.S; return { buy: mzOb._test.bigRanks(1).length, sell: mzOb._test.bigRanks(-1).length, oi: S.stocks.filter(s => s.bp && s.bp.type).length, dl: S.stocks.filter(s => s.bp && s.bp.dl).length, deals: S.stocks.filter(s => s.bp && s.bp.dn).length, src: (document.querySelector('#obRoot [data-k="bpsrc"]') || {}).textContent, rows: document.querySelectorAll("#obRoot .obBpRow").length }; });
  if (!(bp.buy > 0 && bp.oi > 50 && bp.dl > 50 && bp.deals === 2 && bp.rows > 0 && !/OI NOT FOUND/.test(bp.src))) fails.push("H: big players " + JSON.stringify(bp));
  console.log("H big players: " + JSON.stringify(bp));
  if (!(ob.n === 60 && ob.at && !ob.err && ob.lines > 50 && ob.bull > 0 && ob.bear > 0 && ob.vis && ob.tiles === 60 && ob.rows > 0 && /BANK/.test(ob.secs) && /OTHERS/.test(ob.secs))) fails.push("H: order block scan " + JSON.stringify(ob));
  await p.screenshot({ path: "/tmp/ob-app.png", fullPage: true }).catch(() => {});
  await p.evaluate(() => { const i = document.getElementById("obQ"); i.value = "stk1"; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await p.waitForTimeout(800);
  const det = await p.evaluate(() => { const d = document.getElementById("obDetHost"); return { open: !!d && !d.classList.contains("hidden"), txt: (d && d.textContent || "").slice(0, 300), sel: mzOb._test.S.sel }; });
  if (!det.open || det.sel !== "STK1" || !/Zone|NOT FOUND/.test(det.txt)) fails.push("H: stock chart " + JSON.stringify(det));
  await p.screenshot({ path: "/tmp/ob-detail.png" }).catch(() => {});
  await p.waitForTimeout(2000);
  for (let i = 0; i < 20 && !store.ob; i++) await p.waitForTimeout(1000);
  if (!store.ob) fails.push("H: phone did not save ob_relay.json");
  // the background scan (scr-bg.html → mzOb.bgScan): skipped right after a scan on the screen, runs (and saves for the website) otherwise
  const bg1 = await p.evaluate(() => mzOb.bgScan());
  store.ob = null;
  const bg2 = await p.evaluate(async () => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; localStorage.removeItem("obScanAt"); return mzOb.bgScan(); });
  if (!/scanned in the app/.test(bg1.skip || "") || !(bg2.checked === 60 && bg2.web === "ok") || !store.ob) fails.push("H: background scan " + JSON.stringify({ bg1, bg2, saved: !!store.ob }));
  errs.forEach(e => fails.push("H: " + e));
  console.log(`H order block (app): ${ob.n} stocks, ${ob.lines} lines, ${ob.bull} bullish / ${ob.bear} bearish ranked, sectors ${ob.secs}, background ${bg2.checked} checked, saved for website ${store.ob ? Math.round(store.ob.length / 1024) + " KB" : "NO"}`);
  await ctx.close();
  // the website (no phone app) reads the copy
  const w = await newPage(null);
  await w.p.route("https://graph.microsoft.com/**", r => /ob_relay\.json/.test(r.request().url()) && store.ob ? r.fulfill({ status: 200, contentType: "application/json", body: store.ob }) : r.fulfill({ status: 404, body: "" }));
  await w.p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; window.canMarket = () => true;
    msalInstance.acquireTokenSilent = async () => ({ accessToken: "tok" });
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-marketdash"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; }
    document.querySelector('#marketSubNav [data-submkt="ob"]').click(); });
  await w.p.waitForTimeout(2500);
  const web = await w.p.evaluate(() => { const r = document.getElementById("obRoot"); return { n: mzOb._test.S.stocks.length, rows: r.querySelectorAll(".obRow").length, note: (r.querySelector('[data-k="relay"]') || {}).textContent || "" }; });
  if (!(web.n === 60 && web.rows > 0 && /phone/.test(web.note))) fails.push("H: website copy " + JSON.stringify(web));
  await w.p.evaluate(() => document.querySelector("#obRoot .obRow").click()); await w.p.waitForTimeout(600);
  await w.p.screenshot({ path: "/tmp/ob-web-detail.png" }).catch(() => {});
  w.errs.forEach(e => fails.push("H web: " + e));
  console.log(`H order block (website): ${web.n} stocks, ${web.rows} ranked rows, "${web.note}"`);
  await w.ctx.close();
}
await browser.close();
if (fails.length) { console.log("\nFAILED:\n- " + fails.join("\n- ")); process.exit(1); }
console.log("\nAll checks passed.");
