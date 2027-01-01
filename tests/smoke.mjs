// Moltrix smoke test (headless Chrome) - run by the "Test" workflow on every pull request, or by hand:
//   python3 -m http.server 8123 &   then   node tests/smoke.mjs
// Microsoft sign-in is replaced by a stub (no real login). Fails (exit 1) on any page error. Part A: website as a signed-in owner, every menu item clicked, games opened.
// Part B: the Android app's bridge mocked (fake NSE / Yahoo data): F&O option chain, Screener, Log.
// Part C: Moltrix Sheet - formulas incl. Google-style ones, saving to a mocked OneDrive, .xlsx out and in.
// Part D: the phone saves its F&O Screener results to (mocked) OneDrive, the website shows them.
import zlib from "node:zlib";
import fs from "node:fs";
import { EXCEL_CASES } from "./excel-cases.mjs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH || "playwright-core");
const BASE = process.env.BASE || "http://localhost:8123";
const CHROME = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => fs.existsSync(p));
const LOCAL_NM = process.env.LOCAL_NM || "";   // optional: serve the CDN libraries from a local node_modules (no internet)
const local = { "jspdf@2.5.1/dist/jspdf.umd.min.js": "jspdf/dist/jspdf.umd.min.js",
  "jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js": "jspdf-autotable/dist/jspdf.plugin.autotable.min.js", "chart.js@4.5.0/dist/chart.umd.min.js": "chart.js/dist/chart.umd.min.js", "xlsx@0.18.5/dist/xlsx.full.min.js": "xlsx/dist/xlsx.full.min.js" };
const MSAL_STUB = "window.msal={PublicClientApplication:class{constructor(){} initialize(){return Promise.resolve()} handleRedirectPromise(){return Promise.resolve(null)} getAllAccounts(){return []} getAccountByHomeId(){return null} getActiveAccount(){return null} setActiveAccount(){} addEventCallback(){} acquireTokenSilent(){return Promise.reject(new Error('test: no sign-in'))} loginRedirect(){return new Promise(()=>{})} acquireTokenRedirect(){return new Promise(()=>{})} logoutRedirect(){return new Promise(()=>{})}}};";
const fails = [];
const OB_IX = [...fs.readFileSync("js/order-block.js", "utf8").split("const SECTORS = [")[1].split("];")[0].matchAll(/\["[^"]+", "(NIFTY [^"]+)"\]/g)].map(m => m[1]);
{ const J = JSON.parse(fs.readFileSync("data/ob-sectors.json", "utf8")); if (OB_IX.length !== 19 || !OB_IX.every(x => (J.m[x] || []).length >= 5) || !J.m["NIFTY PRIVATE BANK"].includes("HDFCBANK") || !J.m["NIFTY IT"].includes("TCS")) fails.push("H: sector lists of NSE (data/ob-sectors.json)"); }
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox"] });
async function newPage(init, onlyNifty) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 412, height: 900 }, timezoneId: "Asia/Kolkata" });
  await ctx.route("**/*", route => {
    const u = route.request().url();
    if (/vendor\/msal-browser/.test(u)) return route.fulfill({ status: 200, contentType: "application/javascript", body: MSAL_STUB });   // no real Microsoft sign-in in a test
    if (/data\/ob-sectors\.json/.test(u) && init) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ made: "2026-11-16", m: Object.fromEntries(OB_IX.map((x, i) => [x, Array.from({ length: 9 }, (_, n) => "STK" + ((i % 5) * 10 + n + 1))])) }) });   // the test's own shares
    if (u.startsWith(BASE)) return route.continue();
    const m = /cdn\.jsdelivr\.net\/npm\/(.*)$/.exec(u);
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
  if (!onlyNifty) await ctx.addInitScript(() => { window.__allShares = 1; });      // the parts for shares and other indexes are switched off in the app; their code is still tested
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
  // 27-Dec-2026: signed in as a real owner - before, the page stood on "Access denied" and the menu was clicked with nothing open
  await p.evaluate(() => { const em = "test@example.com"; localStorage.setItem("roleCache:" + em, JSON.stringify({ r: "owner", t: Date.now() })); applyOwnerCfg({ owners: [em], viewers: [], revoke: [] }); account = { username: em, homeAccountId: "test", localAccountId: "test", name: "Test" }; getToken = async () => "test"; showSignedIn(); }); await p.waitForTimeout(2000);
  const seen = await p.evaluate(async () => { const S = new Set(), W = innerWidth, bad = []; for (const el of document.querySelectorAll(".navItem")) { el.click(); await new Promise(r => setTimeout(r, 40)); const s = document.querySelector(".sectionPanel:not(.hidden)"); if (s && s.offsetWidth > 0) S.add(s.id); if (document.documentElement.scrollWidth > W + 2) bad.push(s && s.id); document.querySelectorAll(".mzBkOv").forEach(x => x.remove()); } return { n: S.size, bad: bad.join() }; });
  if (seen.n < 20) fails.push("A: only " + seen.n + " pages opened"); if (seen.bad) fails.push("A: page wider than the phone: " + seen.bad);
  { const h = await p.evaluate(async () => { const x = await (await fetch("index.html")).text(); return [/<script src="vendor\/msal-browser-[\d.]+\/msal-browser\.min\.js"/.test(x), /<script[^>]+src="https?:/.test(x), [...x.matchAll(/<link[^>]+href="https?:[^>]+rel="stylesheet"[^>]*>/g)].every(m => /media="print" onload=/.test(m[0]))].join(); }); if (h !== "true,false,true") fails.push("A: the app must start without any other website (sign-in file, fonts): " + h); }
  // 27-Dec-2026: seen on a 360 px phone: the line's x button as wide as a date, an empty picture box
  { const z = await p.evaluate(async () => { const d = [...document.querySelectorAll(".snDel")], im = document.getElementById("bcPreview"); return [d.length > 0, d.every(x => !x.style.minWidth), !im.getAttribute("src") && getComputedStyle(im).display].join(); }); if (z !== "true,true,none") fails.push("A: narrow phone layout: " + z); }
  const n = await p.evaluate(async () => {
    const items = [...document.querySelectorAll(".navItem, .bottomTabItem, .navDrawerItem")].filter(e => !/signout|logout|switchacc|apk|qr/i.test(e.id + " " + (e.dataset.drawerAction || "")));
    for (const el of items) { try { el.click(); } catch (e) {} await new Promise(r => setTimeout(r, 30)); document.querySelectorAll(".mzBkOv, #mzErrBox").forEach(x => x.remove()); }
    return items.length;
  });
  await p.evaluate(() => window.openGames && window.openGames()); await p.waitForTimeout(2500);
  const games = await p.evaluate(() => { const s = document.getElementById("section-games"); return !!s && !s.classList.contains("hidden") && s.querySelectorAll(".navItem[data-game]").length === 3 && s.offsetHeight > 0; });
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
  // 23-Dec-2026: ⭐⭐ calls, T1 1:2 / T2 1:3 (not made any more from 25-Dec-2026; the old ones in the Log must still be counted right)
  const ds = await p.evaluate(async () => { const T = mzFno._test, keep = T.logLoad(), day = new Date(Date.now() + 19800000).toISOString().slice(0, 10), t = Math.floor(Date.now() / 1000), o = {};
    o.med = [T.hvMedian(Array.from({ length: 11 }, (_, i) => ({ a: { hv: 20 + i } })).concat({ a: null }, { a: { hv: null } })), T.hvMedian([{ a: { hv: 30 } }])];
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
  const dsWant = { med: [25, null], path: ["ACTIVE · T1: / ACTIVE:", "T2:2 / ACTIVE · T1:", "T2:2 / T2:3", "T1:1 / SL:-1", "SL:-1 / SL:-1"], bk: ["SL:-1 / SL:-1", "T2:2 / ACTIVE:", "SL:-1 / SL:-1", "ACTIVE: / ACTIVE:", "T2:2 / SL:-1", "T2:2 / T2:3"], bs: [400, 600], sum: [1, 400, 1, 600] };
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT + "1.jpg", Buffer.from(ds.url1.split(",")[1], "base64")); delete ds.url1;
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT + "2.jpg", Buffer.from(ds.url.split(",")[1], "base64")); delete ds.url;
  if (JSON.stringify(ds) !== JSON.stringify(dsWant)) fails.push("B: ⭐⭐ calls " + JSON.stringify(ds));
  // 23-Dec-2026: 🕰️ Backtest (js/fno-bt.js), started with its own button: made-up candles; later candles must not change earlier calls
  // 23-Dec-2026: the Log tab opens as tiles; every tile opens its own part, the phone's back returns to the tiles
  { const c = await p.evaluate(() => { const q = document.querySelector("#fnoRoot .sHead"), t = document.createElement("i"); t.style.color = "var(--ink)"; document.body.appendChild(t); const r = q ? [getComputedStyle(q).color, getComputedStyle(t).color] : null; t.remove(); return r; }); if (!c || c[0] !== c[1]) fails.push("B: Screener headings not in the page's text colour " + JSON.stringify(c)); }   // 27-Dec-2026: white on cream before
  const lgt = await p.evaluate(async () => { const q = x => [...document.querySelectorAll("#fnoRoot " + x)], keys = q(".fLogTile").map(x => x.dataset.log), o = { keys: keys.join(), bad: [] };
    const hid = []; for (let el = document.getElementById("fnoRoot"); el && el !== document.body; el = el.parentElement) if (el.classList.contains("hidden")) { hid.push(el); el.classList.remove("hidden"); }
    for (const k of keys) { q(`.fLogTile[data-log="${k}"]`)[0].click(); if (q(".fLogTile").length || !q(".fLogBack").length || !q(".fBox").length) o.bad.push(k); if (!appBackStep() || q(".fLogTile").length !== keys.length) o.bad.push(k + " back"); if (q(".fLogBack")[0]) q(".fLogBack")[0].click(); } hid.forEach(el => el.classList.add("hidden")); return o; });
  if (JSON.stringify(lgt) !== '{"keys":"star3,star35,nx,paper,ix","bad":[]}') fails.push("B: Log tiles " + JSON.stringify(lgt));
  // made-up candles through the scans of the Dhan runs: later candles must not change earlier calls
  const bt = await p.evaluate(async () => { const T = mzFnoBt._test, days = [], o = {}; for (let i = 0; days.length < 30; i++) { const d = new Date(Date.UTC(2026, 9, 1 + i)); if (d.getUTCDay() % 6) days.push(d.toISOString().slice(0, 10)); }
    const mk = (sym, cut) => { let seed = 7; for (const c of sym) seed = (seed * 31 + c.charCodeAt(0)) % 233280; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 - 0.5; }, A = [[], [], [], [], [], []]; let pr = 200 + Math.abs(rnd()) * 3000;
      days.forEach((d, di) => { const dr = rnd() * 0.0035, vo = 0.002 + Math.abs(rnd()) * 0.003, t0 = Date.parse(d + "T03:45:00Z") / 1000; for (let s = 0; s < 25; s++) { const c = pr * (1 + (cut && (di > 22 || di === 22 && s >= 10) ? -3 : 1) * (dr + rnd() * vo)), v = 20000 + Math.abs(rnd()) * 120000; [t0 + s * 900, pr, Math.max(pr, c) * 1.0008, Math.min(pr, c) * 0.9992, c, v].forEach((x, i) => A[i].push(x)); pr = c; } }); return A.map(x => Float64Array.from(x)); };
    const go = async cut => { const N = mk("NIFTY", cut), nifty = Array.from(N[0], (_, i) => ({ t: N[0][i], o: N[1][i], h: N[2][i], l: N[3][i], c: N[4][i], v: N[5][i] })), { nd, sess } = T.sessions(nifty), H = new Map(Array.from({ length: 36 }, (_, i) => ["BTS" + i, T.wrapT(mk("BTS" + i, cut))])), out = []; await T.scans(H, nifty, nd, sess, sess.slice(12), () => 0, c => out.push([c.d, c.h, c.s, c.side, c.lp, c.a.score, c.pre])); return out; };
    const A = await go(false), B = await go(true), f = R => JSON.stringify(R.filter(x => x[0] < days[22] || x[0] === days[22] && x[1] <= "11:30")); o.some = A.length > 20; o.same = f(A) === f(B); o.diff = JSON.stringify(A) !== JSON.stringify(B);
    o.exp = T.expiries("2026-11-20", ["2026-11-20", "2026-11-23", "2026-11-25"])[0]; o.bs = T.bs("CE", 100, 100, 1, 0.2).toFixed(2) + "/" + T.bs("PE", 100, 100, 1, 0.2).toFixed(2); return o; });
  if (JSON.stringify(bt) !== JSON.stringify({ some: true, same: true, diff: true, exp: "2026-11-23", bs: "10.99/5.17" })) fails.push("B: past scans " + JSON.stringify(bt));
  // 24-Dec-2026: results too big for localStorage are kept in IndexedDB
  const big = await p.evaluate(async () => {
    const B = mzFnoBt, T = B._test, o = {}, R = { v: 2, at: 1, days: [], rows: Array.from({ length: 60000 }, (_, i) => ({ s: "SHARE" + i, pad: "x".repeat(100) })) };
    localStorage.setItem("fnoBtD", "{}"); await T.keep("fnoBtD", R, "errD"); o.err = T.S.errD; o.ls = localStorage.getItem("fnoBtD"); o.n = B.load("fnoBtD").rows.length;
    delete T.RES.fnoBtD; const q = indexedDB.open("mzDhan"); await new Promise(r => { q.onsuccess = () => { const x = q.result.transaction("d", "readwrite"); x.objectStore("d").clear(); x.oncomplete = r; }; }); q.result.close(); return o; });
  // 25-Dec-2026: Dhan 6 months shows the set-up of now only (no tabs of the old one), nothing on the website
  const std = await p.evaluate(() => { const T = mzFnoBt._test, o = { c: T.cost(100, 100, 100).toFixed(1) }; T.RES.fnoBtD = { v: 2, real: 1, at: 1e12, days: ["2026-07-06", "2026-07-07"], n: 218, rows: [], log: {} }; mzStar3._test.set({ L: [], M: { cut: 0, g: [] }, days: ["2026-07-06", "2026-07-07"] }, 1);
    const h = document.createElement("div"), A = window.MoltrixApp, had = A.dhanGet, st = A.dhanStatus; A.dhanGet = () => {}; A.dhanStatus = () => '{"has":true,"exp":1}'; h.innerHTML = mzFnoBt.page(null); if (had) A.dhanGet = had; else delete A.dhanGet; if (st) A.dhanStatus = st; else delete A.dhanStatus; o.tabs = h.querySelectorAll('[data-act^="btview"],[data-act^="btrule"]').length; o.t = h.querySelectorAll("table").length; o.old = /Old set-up|⭐⭐ Days|Check: calls/.test(h.textContent); o.bad = /NaN|undefined|Infinity/.test(h.textContent); o.run = h.querySelectorAll('[data-act^="dh"]').length > 1; o.web = mzFnoBt.page({ btd: T.RES.fnoBtD }) + mzFnoBt.tile({ btd: T.RES.fnoBtD }); delete T.RES.fnoBtD; mzStar3._test.set(null, 0); return o; });
  if (JSON.stringify(std) !== JSON.stringify({ c: "70.9", tabs: 0, t: 5, old: false, bad: false, run: true, web: "" })) fails.push("B: Dhan 6 months page " + JSON.stringify(std));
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
    // large / mid / small: every share of NSE's real monthly F&O lists has a cap; the newest list is used when a new one is not there yet
    { const M = mzFno._test, LM = (await (await fetch("data/fno-lists.json")).json()).m; await M.capLoad(); let miss = 0; for (const m in LM) if (m >= "2022") for (const s in LM[m].s) if (!M.capOf({ sym: s, day: m + "-15" })) miss++; o.cap = miss + " " + M.capOf({ sym: "SBIN", day: "2027-03-01" }); }
    // ▶ Fill the gaps: a third of the shares lose their premiums, calls and minutes; asked again they must come back as they were, the rest stays untouched
    { const a = two[0], R0 = T.G5.parts[a], W0 = await T.dbGet("7p|" + a), cut = s => +s.slice(2) % 3 === 0, keepI = R0.rows.map((x, i) => i).filter(i => !cut(R0.rows[i].s)), lost = R0.rows.length - keepI.length, R1 = Object.assign({}, R0, { rows: keepI.map(i => R0.rows[i]) }), W1 = Object.assign({}, W0, { prem: keepI.map(i => W0.prem[i]), calls: W0.calls.map(c => c.pre && cut(c.s) ? Object.assign({}, c, { st: "nf" }) : c) });
      await T.dbPut("7r|" + a, R1); await T.dbPut("7p|" + a, W1); L.forEach(x => { if (x !== a) T.G5.parts[x] = Object.assign({}, T.G5.parts[x], { fl: { q: 0, n: 0 } }); }); T.G5.parts[a] = R1; await T.fill5(); const R2 = T.G5.parts[a], W2 = await T.dbGet("7p|" + a), key = x => [x.d, x.h, x.s, x.k, x.y].join(), old = new Map(R0.rows.map((x, i) => [key(x), i])); let bad = 0, un = 0;
      R2.rows.forEach((x, i) => { const j = old.get(key(x)); if (j == null) { un++; return; } const y = Object.assign({}, x); delete y.g; if (!!x.g !== cut(x.s)) bad++; if (JSON.stringify(y) !== JSON.stringify(R0.rows[j]) || W2.prem[i].join() !== W0.prem[j].join()) bad++; });
      const sv = await T.dbGet("7r|" + a), r0 = reqs; await T.fill5(); o.fill = [T.S.err5, lost > 5, Math.abs(R2.rows.length - R0.rows.length) <= 1, un <= 1, bad <= 1, W2.prem.length === R2.rows.length, JSON.stringify(sv) === JSON.stringify(R2), R2.fl.n === R2.rows.filter(x => x.g).length, W2.calls.filter(c => c.st === "nf").length === R2.no, reqs - r0 < 40, /calls found/.test(mzFnoBt.page5())].join();
      if (!/^,true,true,true,true,true,true,true,true,true,true$/.test(o.fill)) o.fill += ` lost ${lost} rows ${R2.rows.length}/${R0.rows.length} new ${un} different ${bad}`; }
    const Z = T.sum5(Object.values(T.G5.parts)); o.sum = Z.now[0][1].n > 20 && Z.rule[0][1].n <= Z.now[0][1].n; const h = document.createElement("div"); h.innerHTML = mzFnoBt.page5(); o.html = h.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(h.textContent) + " " + /no verdict/.test(h.textContent);
    { const k = T.G5.parts[two[0]].why || {}; o.why = (k.refused || 0) + (k.skipped || 0) + (k.empty || 0) + (k.notrade || 0) + (k.noiv || 0) + (k.other || 0) === T.G5.parts[two[0]].no; }
    await T.probe5(); o.probe = T.S.err5 + T.S.probe.out.length + " " + T.S.probe.out[0].n + " " + (T.S.probe.out[0].data + T.S.probe.out[0].ref === 15 && T.S.probe.out[0].use > 0) + " " + /Old data/.test(mzFnoBt.page5()); T.S.probe = null;
    o.exp = T.expiries("2025-08-01", ["2025-08-01"]).slice(0, 2).join(); 
    { L.forEach(x => { T.G5.old[x] = { a: x, rows: [], days: [], why: {} }; }); const full = T.cur5() === T.G5.parts; delete T.G5.parts[L[0]]; o.shown = full && T.cur5() === T.G5.old && /Real lists: 18\/19|Real lists: \d+\/\d+/.test(mzFnoBt.page5()); L.forEach(x => delete T.G5.old[x]); T.setLists(null); }
    F.callT = keep.callT; F.lots = keep.lots; T.S.gap = null; Object.keys(T.G5.parts).forEach(k => delete T.G5.parts[k]); if (had) MoltrixApp.dhanGet = had; else delete MoltrixApp.dhanGet;
    const q = indexedDB.open("mzDhan"); await new Promise(r => { q.onsuccess = () => { const x = q.result.transaction("d", "readwrite"); x.objectStore("d").clear(); x.oncomplete = r; }; }); q.result.close(); return o; });
  console.log("B Dhan 5 years:", JSON.stringify(fy)); delete fy.sec; delete fy.hash;
  if (JSON.stringify(fy) !== JSON.stringify({ n: true, msg: true, lim: true, err: "", rows: true, real: true, none: true, left: "0/0", old: true, again: true, same: true, way: "yy 0 0 true true true", jump: "0 true", cap: "0 L", fill: ",true,true,true,true,true,true,true,true,true,true", sum: true, html: "2 false false", why: true, probe: "8 15 true true", exp: "2025-08-28,2025-09-30", shown: true })) fails.push("B: Dhan 5 years " + JSON.stringify(fy));
  // 25-Dec-2026: live ⭐⭐⭐: the same points as the 5-year page gives with this rule; the trailing SL followed reading by reading; own log entry, own summary
  const t3 = await p.evaluate(async () => { const T = mzFno._test, Q = mzStar3._test, o = {}, keep = T.logLoad(), day = new Date(Date.now() + 19800000).toISOString().slice(0, 10), nse = d => { const [y, m, z] = d.split("-"); return z + "-" + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1] + "-" + y; };
    const M = { cut: T.S3.cut, g: Q.FEAT.map(([k]) => { const [c, p, v] = T.S3.g[k]; return v ? { k, v: c, p } : { k, c, p }; }) }; let bad = 0, n = 0, pass = 0, sd = 11; const R = () => { sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, r2 = v => Math.round(v * 100) / 100;
    for (let i = 0; i < 3000; i++) { const y = R() < 0.5 ? "PE" : "CE", side = y === "PE" ? -1 : 1, e = r2(5 + R() * 90), sl = r2(e * (0.85 + R() * 0.08)), rsi = 25 + R() * 55, rv = 1 + R() * 4, ch = (1 + R() * 3), hv = 15 + R() * 40, med = 28, iv = hv * (0.6 + R() * 0.7), th = 0.8 + R() * 4, nf = [1, 0, null][Math.floor(R() * 3)], rel = [1, 0, null][Math.floor(R() * 3)], sc = 8 + Math.floor(R() * 3), h = "1" + Math.floor(R() * 4) + ":" + ["00", "15", "30", "45"][Math.floor(R() * 4)], x = new Date(Date.parse(day) + Math.floor(1 + R() * 35) * 864e5).toISOString().slice(0, 10);
      const a = T.threeOf({ q: { symbol: "S", side, ch: side * ch }, ix: rel == null ? undefined : { up: rel ? side > 0 : false, dn: rel ? side < 0 : false }, a: { score: sc, rsi, rv, hv, chk: [{ k: "nifty", ok: nf == null ? null : !!nf }] }, opt: { p: e, sl, iv, thp: th, exp: nse(x) } }, med, h);
      const b = Q.points(M, { d: day, h, y, x, e, sl, rel, f: { sc, nf, rs: r2(rsi), rv: r2(rv), ch: r2(ch), hm: r2(hv / med), iv: r2(iv / hv), th: r2(th) } }); n++; if (a.pt !== b || a.ok !== (b >= T.S3.cut)) bad++; if (a.ok) pass++; } o.pts = bad + " " + (pass > 0 && pass < n);
    const mk = () => [{ kind: "opt", src: "scr", sym: "ZZZ", strike: 100, type: "CE", exp: "25-Nov-2026", day, t: Math.floor(Date.now() / 1000), entry: 100, sl: 90, t1: 120, t2: 140, l2: 120, l3: 130, ts: true, pk: false, bk: 1, lot: 10, key: day + "|opt|ZZZ|100CE|3", status: "ACTIVE" }], px = v => T.logWatchOptions("ZZZ", { exp: "25-Nov-2026", rows: [{ k: 100, ce: { lastPrice: v }, pe: null }] });
    o.path = [[119, 89], [121, 121.5, 120], [121, 129, 131, 135, 129.5], [121, 141], [131, 125], [119.95, 121, 126]].map(P => { T.logSave(mk()); P.forEach(px); const e = T.logLoad()[0]; return e.status + "/" + (e.r == null ? "" : e.r) + "/" + (e.tsl || "") + "/" + (T.netOf(e) == null ? "" : Math.round(T.netOf(e))); }).join(" ");
    // 25-Dec-2026 evening: with l1 (110) the SL goes up already at 1:1
    o.path1 = [[109.95, 89], [110, 110], [112, 121, 119], [112, 111], [112, 141], [112, 108]].map(P => { T.logSave(mk().map(e => Object.assign(e, { l1: 110 }))); P.forEach(px); const e = T.logLoad()[0]; return e.status + "/" + (e.r == null ? "" : e.r) + "/" + (e.tsl || "") + "/" + (T.netOf(e) == null ? "" : Math.round(T.netOf(e))); }).join(" "); o.l1 = T.threeOf({ q: { symbol: "S", side: 1, ch: 1 }, a: { score: 9, rsi: 60, rv: 2, hv: 20, chk: [] }, opt: { p: 100, sl: 90, exp: "26-Jan-2027" } }, 28, "11:00").l1;
    T.logSave(mk()); px(131); px(125); const S = T.sumRows(day, 3); o.sum = [S.length, S[0].exit, S[0].pl, T.sumRows(day).length, T.sumRows(day, true).length].join(); const j = await T.sumJpg(day, S, 3); o.st = T.stats(T.logLoad()).t1; T.logSave(keep); return { o, url: j.url }; });
  if (process.env.SUM_OUT) fs.writeFileSync(process.env.SUM_OUT + "4.jpg", Buffer.from(t3.url.split(",")[1], "base64"));
  if (JSON.stringify(t3.o) !== JSON.stringify({ pts: "0 true", path: "SL/-1//-149 TRAIL/2/120/150 TRAIL/3/130/250 T2/4/120/350 TRAIL/3/130/250 ACTIVE · 1:2//120/", path1: "SL/-1//-149 TRAIL/1/110/50 TRAIL/2/120/150 ACTIVE · 1:1//110/ T2/4/110/350 TRAIL/1/110/50", l1: 110, sum: "1,130,300,0,0", st: 100 })) fails.push("B: three-star live " + JSON.stringify(t3.o));
  // 25-Dec-2026: 📊 INDEX calls (Nifty 50): SL up from 1:1 on like ⭐⭐⭐, own key, own summary, never in the ⭐⭐⭐ count, sent as ag5 only; no candles of today = no call
  const nx = await p.evaluate(async () => { const T = mzFno._test, keep = T.logLoad(), day = new Date(Date.now() + 19800000).toISOString().slice(0, 10), o = {}, mk = () => [{ key: day + "|opt|NIFTY|100CE|5", day, kind: "opt", src: "scr", nx: true, idx: true, bk: 1, sym: "NIFTY", strike: 100, type: "CE", exp: "x", t: Math.floor(Date.now() / 1000), entry: 100, sl: 90, l1: 110, l2: 120, l3: 130, t1: 120, t2: 140, lot: 65, status: "ACTIVE", seen: 1 }];
    const px = v => T.logWatchOptions("NIFTY", { exp: "x", rows: [{ k: 100, ce: { lastPrice: v } }] });
    o.w = [[111, 109], [105, 90], [121, 131, 141]].map(P => { T.logSave(mk()); P.forEach(px); const e = T.logLoad()[0]; return e.status + "/" + e.r; }).join();
    o.sum = [T.sumRows(day, 5).length, T.sumRows(day, 3).length].join(); T.logSave(keep); const S = {}; o.no = (await T.scanNx(S, [{ t: 1e9, o: 1, h: 1, l: 1, c: 1 }, { t: 1e9 + 86400, o: 1, h: 1, l: 1, c: 1 }], { tz: "Asia/Kolkata" })).why; return JSON.stringify(o); });
  if (nx !== '{"w":"TRAIL/1,SL/-1,T2/4","sum":"1,0","no":"no candles of today"}') fails.push("B: 📊 INDEX calls " + nx);
  // 📡 Live seconds: SL and target at their own second, a level lifts the SL at the end of its minute, a lost connection is never guessed
  const lsx = await p.evaluate(() => { const o = [], A = window.MoltrixApp || (window.MoltrixApp = {}), k0 = [A.liveInfo, A.liveSecs], D = Date.now, day = "2026-01-06", t0 = Date.parse(day + "T00:00:00+05:30") / 1000; let R = [], al = "33000-56000", sub = 33000;
    A.liveInfo = () => JSON.stringify({ on: true, day, alive: al }); A.liveSecs = (d, e, k, y, f) => e === "2026-01-13" && k === 25000 && y === "CE" ? sub + "|" + R.filter(r => r[0] >= f).map(r => [r[0]].concat(r.slice(1).map(v => Math.round(v * 20))).join()).join(";") : ""; Date.now = () => (t0 + 55000) * 1000;
    const go = (rows, lv, tg) => { R = rows; const p = { day, exp: "13-Jan-2026", k: 25000, y: "CE", q: 65, t: t0 + 36000, e: 100, sl: 90, o: [] }; const w = mzPaper.live.walk(p, tg || 140, lv ? [110, 120, 130] : [], "T"); return [w, p.done || 0, p.why || "", p.x == null ? "-" : p.x, p.tx ? p.tx - t0 : 0].join(); }, eq = (n, a, b) => { if (a !== b) o.push(n + ": " + a + " not " + b); };
    eq("SL", go([[36001, 95, 95, 94, 94.9, 95.1], [36005, 89, 91, 89, 88.8, 89.1]], 1), "true,1,SL,88.8,36005"); eq("no bid", go([[36005, 89, 91, 89, 0, 89.1]], 1), "true,1,SL,-,36005"); eq("target", go([[36010, 141, 141, 139, 140.5, 141]], 1), "true,1,T,140,36010");
    eq("lift", go([[36010, 111, 111, 109, 110.9, 111], [36020, 108, 109, 107, 107.9, 108], [36059, 112, 112, 108, 111.9, 112], [36070, 109, 112, 109, 108.9, 109]], 1), "true,1,SL at 1:1,108.9,36070"); eq("minute end", go([[36010, 121, 121, 109, 120.9, 121], [36059, 118, 119, 118, 117.9, 118]], 1), "true,1,SL at 1:2,117.9,36060"); eq("fixed", go([[36010, 131, 131, 109, 130.9, 131], [36059, 95, 95, 95, 94.9, 95], [54905, 99, 99, 99, 98, 99]], 0), "true,1,15:15,94.9,54900");
    al = "33000-36020;36100-56000"; eq("gap", go([[36010, 100, 100, 100, 99, 101]], 1).slice(0, 7), "false,0"); sub = 40000; al = "33000-56000"; eq("late", go([[40010, 80, 80, 80, 79, 81]], 1).slice(0, 7), "false,0"); const h = mzPaper.page(); if (!/Live seconds/.test(h) || /NaN|undefined/.test(h)) o.push("card");
    [A.liveInfo, A.liveSecs] = k0; if (!k0[0]) { delete A.liveInfo; delete A.liveSecs; } Date.now = D; return o.join("; "); });
  if (lsx) fails.push("B: live seconds: " + lsx);
  // 📡 the INDEX call's Log entry on seconds, and Nifty's last candle from seconds instead of an unfinished one of Yahoo; the seconds chart page is built from the same chart code
  const lsy = await p.evaluate(() => { const o = [], T = mzFno._test, A = window.MoltrixApp || (window.MoltrixApp = {}), k0 = [A.liveInfo, A.liveSecs], RD = Date, day = "2026-01-06", t0 = RD.parse(day + "T00:00:00+05:30") / 1000, cm = localStorage.getItem("nxCmp"); let s = 40000, R = []; class MD extends RD { constructor(...a) { if (a.length) super(...a); else super((t0 + s) * 1000); } static now() { return (t0 + s) * 1000; } }
    A.liveInfo = () => JSON.stringify({ on: true, day, alive: "33000-" + s }); A.liveSecs = (d, e, k, y, f) => "33000|" + R.filter(r => r[0] >= f && r[0] <= s).map(r => [r[0]].concat(r.slice(1).map(v => Math.round(v * 20))).join()).join(";"); window.Date = MD;
    try { const go = rows => { R = rows; const e = { nx: true, day, exp: "13-Jan-2026", strike: 25000, type: "CE", t: t0 + 39000, entry: 100, sl: 90, l1: 110, l2: 120, l3: 130, t2: 140, status: "ACTIVE" }; const w = T.secLog(e); return [w, e.status, e.r == null ? "" : e.r, e.tsl || "", e.endAt || ""].join(); }, eq = (n, a, b) => { if (a !== b) o.push(n + ": " + a + " not " + b); };
      eq("T2", go([[39010, 141, 141, 100, 140, 142]]), "true,T2,4,,10:50"); eq("SL", go([[39010, 89, 100, 89, 88, 90]]), "true,SL,-1,,10:50"); eq("trail", go([[39010, 121, 121, 100, 120, 122], [39070, 125, 125, 124, 124, 126], [39200, 119, 124, 119, 118, 120]]), "true,TRAIL,2,120,10:53"); eq("open", go([[39010, 111, 111, 100, 110, 112]]), "true,ACTIVE · 1:1,,110,");
      s = 36003; R = [[35100, 10, 11, 9, 0, 0], [35999, 12, 13, 8, 0, 0], [36001, 20, 21, 19, 0, 0]]; const B = T.secBars([{ t: t0 + 34200, o: 1, h: 1, l: 1, c: 1 }, { t: t0 + 35100, o: 5, h: 5, l: 5, c: 5 }]).map(b => [b.t - t0, b.o, b.h, b.l, b.c].join()).join(" "); eq("candles", B, "34200,1,1,1,1 35100,10,13,8,12 36000,20,21,19,20"); } finally { window.Date = RD; [A.liveInfo, A.liveSecs] = k0; if (!k0[0]) { delete A.liveInfo; delete A.liveSecs; } if (cm == null) localStorage.removeItem("nxCmp"); else localStorage.setItem("nxCmp", cm); }
    return o.join("; "); });
  if (lsy) fails.push("B: INDEX call on seconds: " + lsy);
  // 26-Dec-2026: chart window: tools in the column on the left, indicator list with values, periods below
  for (const f of ["tg-chart.html", "sec-chart.html"]) { const c = fs.readFileSync(f, "utf8"); if (!["id=\"csTool\"", "id=\"csBot\"", "csLgd", "CS.legV = i"].every(x => c.includes(x))) fails.push("B: chart layout: " + f); }
  // 26-Dec-2026: a drawing must be seen also when RSI / MACD is below the price (the width was read as 0)
  for (const f of ["tg-chart.html", "sec-chart.html"]) if (!/PW = csPW\(c\.M\)/.test(fs.readFileSync(f, "utf8"))) fails.push("B: drawings cut away under RSI: " + f);
  { const c = fs.readFileSync("sec-chart.html", "utf8"); if (!/\["1s", "1s"\]/.test(c) || /yahoo|fetch\(|connect-src 'self'/i.test(c.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")) && /fetch\(/.test(c)) fails.push("B: seconds chart page"); }
  // 27-Dec-2026: the Dhan token renews itself: the whole Android app may know only these addresses of Dhan (prices, profile, renewal), and the token is never logged
  { const D = "android-erp/app/src/main/java/com/mishrachemist/moltrixerp/", ok = new Set(["https://api.dhan.co/v2/", "https://api.dhan.co/v2/profile", "https://api.dhan.co/v2/RenewToken"]);
    for (const f of fs.readdirSync(D)) { const s = fs.readFileSync(D + f, "utf8"); for (const u of s.match(/https?:\/\/(api|auth)\.dhan\.co[^"\s]*/g) || []) if (!ok.has(u)) fails.push("B: unknown Dhan address in " + f + ": " + u); if (/"[^"]*(\/orders|\/super|\/forever|generateAccessToken)/.test(s)) fails.push("B: order or login address in " + f); }
    const s = fs.readFileSync(D + "DhanToken.java", "utf8") + fs.readFileSync(D + "DhanRenew.java", "utf8"); if (/Log\.|println|printStackTrace/.test(s)) fails.push("B: the token must not be logged"); if (!/JavascriptInterface/.test(fs.readFileSync(D + "MoltrixActivity.java", "utf8")) || /JavascriptInterface/.test(s)) fails.push("B: the renewal must not be open to the page"); }
  // 27-Dec-2026: Nifty's candles from Dhan for the live strategy; the background scan may only read candles
  { const j = fs.readFileSync("android-erp/app/src/main/java/com/mishrachemist/moltrixerp/ScrService.java", "utf8"); if (!/void dhanGet\(String id, String what, String body\) \{ dhan\.get\(id, what, body\); \}/.test(j) || /dhanAsk|dhanStatus|store\.pw/.test(j)) fails.push("B: the background scan must only read Dhan's prices");
    const dd = fs.readFileSync("android-erp/app/src/main/java/com/mishrachemist/moltrixerp/DhanData.java", "utf8"), put = [...dd.matchAll(/READ\.put\("([a-z]+)", "([a-z/]+)"\)/g)].map(m => m[2]).join(); if (put !== "charts/intraday,charts/rollingoption,charts/historical,optionchain,marketfeed/quote" || !/if \(!post && !"profile"\.equals\(what\)\) \{ out\.put\(id, 0, "not allowed"\); return; \}/.test(dd)) fails.push("B: Dhan addresses changed: " + put); }
  { const r = await p.evaluate(async () => {
      const T = mzFno._test, F = mzFno._bt, A = window.MoltrixApp, k0 = [A.dhanGet, A.mkTake, A.httpGet, T.NXD.W.slice()], RD = Date, o = {}, st = {}; const t0 = RD.parse("2026-11-03T00:00:00+05:30") / 1000; let now = 0, mode = "ok", asked = 0;
      class MD extends RD { constructor(...a) { if (a.length) super(...a); else super(now * 1000); } static now() { return now * 1000; } } const m = { tz: "Asia/Kolkata", bias: "^NSEI", open: "09:15", close: "15:30", win: ["09:30", "14:45"], sfx: ".NS", id: "in", tick: 0.05 };
      const bars = []; for (let d = -7; d <= 0; d++) for (let s = 33300; s < 55800; s += 900) bars.push({ t: t0 + d * 86400 + s, o: 25000, h: 25010, l: 24990, c: 25001 });
      const put = (id, r) => { st[id] = JSON.stringify(r); setTimeout(() => mzMkDone(id), 0); }, upto = n => bars.filter(b => b.t <= n);
      A.dhanGet = (id, what, body) => { asked++; if (what !== "intraday" || JSON.parse(body).securityId !== "13") o.bad = 1; if (mode === "tok") return put(id, { s: 401, t: '{"errorCode":"DH-901"}' }); const Q = upto(now).filter(b => mode !== "late" || b.t < Math.floor(now / 900) * 900 - 900);
        put(id, { s: 200, t: JSON.stringify({ timestamp: Q.map(b => b.t), open: Q.map(b => b.o), high: Q.map(b => b.h), low: Q.map(b => b.l), close: Q.map(b => b.c) }) }); };
      A.httpGet = (id, u) => { const Q = upto(now).filter(b => mode !== "late" || b.t < Math.floor(now / 900) * 900 - 900); put(id, { s: 200, t: JSON.stringify({ chart: { result: [{ timestamp: Q.map(b => b.t), indicators: { quote: [{ open: Q.map(b => b.o), high: Q.map(b => b.h), low: Q.map(b => b.l), close: Q.map(b => b.c), volume: Q.map(() => 0) }] } }] } }) }); }; A.mkTake = id => st[id] || "";
      const RT = window.setTimeout; try { window.Date = MD; T.NXD.W.splice(0, 99, 0, 1, 1); now = t0 + 37800 + 3; window.setTimeout = (f, ms, ...a) => RT(f, ms === 5000 ? 0 : ms, ...a);
        for (mode of ["ok", "tok", "late"]) { const s = {}; asked = 0; const B = await T.nxBars(m, s); o[mode] = [s.name, s.why || "", asked, B.some(b => b.t === t0 + 36900)].join(); if (mode === "late") { const S = {}; o.no = (await T.scanNx(S, B, m)).why; } } }
      finally { window.Date = RD; window.setTimeout = RT; [A.dhanGet, A.mkTake, A.httpGet] = k0; if (!k0[0]) delete A.dhanGet; if (!k0[1]) delete A.mkTake; if (!k0[2]) delete A.httpGet; T.NXD.W.splice(0, 99, ...k0[3]); }
      return JSON.stringify(o); });
    const w = '{"ok":"Dhan,,1,true","tok":"Yahoo,token expired or no data plan,1,true","late":"Yahoo,last candle late,3,false","no":"the last 15-min candle has not come yet: no call"}'; if (r !== w) fails.push("B: Nifty candles from Dhan: " + r); }
  { const f = fs.readFileSync("js/fno.js", "utf8"); if (/dhanGet|fetch\(|https?:/.test(fs.readFileSync("js/fno-paper.js", "utf8"))) fails.push("B: expiry-day robot not connected, or the paper robot has an address"); }
  // 25-Dec-2026: 3.5⭐ - the 5 minutes reading by reading, then the call on the ⭐⭐⭐ call's SL and prices with what was really paid; all by hand (ref 100, SL 90, 120 / 130 / 140, lot 10)
  const h5 = await p.evaluate(async () => { const T = mzFno._test, keep = T.logLoad(), real = Date.now, o = {}, t0 = Math.floor(real() / 1000), day = new Date(real() + 19800000).toISOString().slice(0, 10), key = day + "|opt|ZZZ|100CE|4"; let add = 0; Date.now = () => real() + add * 1000;
    const mk = x => [Object.assign({ kind: "opt", src: "scr", sym: "ZZZ", strike: 100, type: "CE", exp: "25-Nov-2026", day, t: t0, t0, ref: 100, entry: 100, sl: 90, t1: 120, t2: 140, l2: 120, l3: 130, hs: true, pk: false, bk: 1, lot: 10, key, status: "WAITING" }, x)], px = (s, v) => { add = s; T.logWatchOptions("ZZZ", { exp: "25-Nov-2026", rows: [{ k: 100, ce: { lastPrice: v }, pe: null }] }); };
    const run = P => { T.logSave(mk()); P.forEach(([s, v]) => px(s, v)); const e = T.logLoad()[0], n = T.netOf(e); return [e.status, e.entry, e.r == null ? "" : e.r, e.tsl || "", n == null ? "" : Math.round(n)].join("/"); }, five = [[60, 101], [120, 100], [180, 99.97], [240, 103]];
    o.wait = [[[10, 95], [60, 101]], five.concat([[305, 105]]), [[60, 101], [120, 99.95]], [[60, 101], [310, 104]], five.concat([[500, 104]]), five.concat([[305, 121]])].map(run);
    const B = five.concat([[305, 105]]); o.after = [[[400, 89]], [[400, 121], [460, 119]], [[400, 131], [460, 128]], [[400, 141]]].map(x => run(B.concat(x)));
    T.logSave(mk()); B.forEach(([s, v]) => px(s, v)); const c = () => window.__calls.filter(x => /⭐⭐⭐½/.test(x)).length, a = c(), n1 = T.hsTell(), n2 = T.hsTell(); o.tell = [n1, n2, c() - a, T.inSumHs(day).length, T.hsOn(T.logLoad()[0])].join(); const j = await T.sumJpg(day, T.inSumHs(day), 4); o.jpg = j.url.length > 5000;
    const L = [].concat(mk(), mk({ key: "b", status: "DIPPED", final: true }), mk({ key: "c", status: "SL", r: -1, final: true })), d = document.createElement("div"); d.innerHTML = T.hsBox(L); const SL = [mk({ status: "SL", r: -1, final: true, pk: true, hs: undefined, key: "s" })[0], mk({ status: "SL", r: -1, final: true, ts: true, hs: undefined, key: "s|3" })[0], mk({ status: "SL", r: -1, final: true, key: "s|4" })[0]].map(e => Object.assign(e, { day: "2026-12-28" })), sd = document.createElement("div"); sd.innerHTML = T.studyHtml(SL); o.half = [sd.querySelectorAll(".hStar").length, /<em|½/.test(sd.textContent)].join(); o.box = [...d.querySelectorAll("b")].map(x => x.textContent).join(); o.sum = T.sumRows(day, 3).length;
    T.logSave(mk({ day: "2026-01-05", seen: 3, lastP: 104 })); T.logCloseOptions(); o.close = T.logLoad()[0].status; Date.now = real; T.logSave(keep); return o; });
  if (JSON.stringify(h5) !== JSON.stringify({ wait: ["WAITING/100///", "ACTIVE/105///", "DIPPED/100///", "NOT BOUGHT/100///", "NOT BOUGHT/100///", "NOT BOUGHT/100///"], after: ["SL/105/-1//-199", "TRAIL/105/1/120/100", "TRAIL/105/1.67/130/200", "T2/105/2.33//300"], tell: "1,0,1,1,true", jpg: true, half: "1,false", box: "1,1,1,0", sum: 0, close: "NOT BOUGHT" })) fails.push("B: 3.5 star " + JSON.stringify(h5));
  // ... and the clock itself: it reads the option chain on its own, makes the call and tells the phone, once
  const hw = await p.evaluate(async () => { const T = mzFno._test, keep = T.logLoad(), day = new Date(Date.now() + 19800000).toISOString().slice(0, 10), t0 = Math.floor(Date.now() / 1000) - 301, mk = (ref, k) => ({ kind: "opt", src: "scr", sym: "RELIANCE", strike: 1500, type: "CE", exp: "25-Nov-2026", day, t: t0, t0, ref, entry: ref, sl: ref * 0.5, t1: 9e5, t2: 9e6, l2: 9e5, l3: 9e5 + 1, wn: 4, hs: true, pk: false, bk: 1, lot: 10, key: k, status: "WAITING" });
    T.logSave([mk(0.5, "up"), mk(90000, "down")]); const c = () => window.__calls.filter(x => /^NOTIFY .*⭐⭐⭐½/.test(x)).length, a = c(), q = window.__calls.length; T.hsWatch(50); await new Promise(r => setTimeout(r, 3500)); const L = T.logLoad(), u = L.find(e => e.key === "up"), d = L.find(e => e.key === "down"), o = [u.status, u.entry > 1, u.told, d.status, c() - a, window.__calls.slice(q).some(x => /option-chain-v3.*RELIANCE/.test(x))].join(); T.logSave(keep); return o; });
  if (hw !== "ACTIVE,true,1,DIPPED,1,true") fails.push("B: 3.5 star clock " + hw);
  // 25-Dec-2026: a call with only the first step gets no notification and no badge
  const n1 = await p.evaluate(() => { const T = mzFno._test, n = () => window.__calls.filter(x => /^NOTIFY/.test(x)).length, r = (s, x) => Object.assign({ q: { symbol: s, side: 1 }, a: { go: "now" }, opt: { k: 100, type: "CE", p: 10, sl: 9, t2: 12 }, isPick: true, two: { t2: 13 }, three: { l2: 12, l3: 13, t2: 14 } }, x), a = n(); T.scrNotify([r("NONE1", {})]); const b = n(); T.scrNotify([r("TWO1", { isTwo: true }), r("NONE2", {})]); const c = n(); T.scrNotify([r("THR1", { isThree: true })]); const L = window.__calls.filter(x => /^NOTIFY/.test(x)).slice(-2).join(" "); return [b - a, c - b, n() - c, /THR1/.test(L) && !/NONE|TWO1/.test(L), /⭐⭐⭐/.test(L)].join(); });
  if (n1 !== "0,0,1,true,true") fails.push("B: single-star notification " + n1);
  // 25-Dec-2026: nothing makes, shows or sends a ⭐⭐ call any more
  { const src = fs.readFileSync("js/fno.js", "utf8"), bad = ["ds: true", "isTwo", "twoOf", '["fno2"', "ag2: !!", '"star2"'].filter(x => src.includes(x)); if (bad.length) fails.push("B: two-star leftovers " + bad.join()); }
  // 25-Dec-2026: ⭐⭐⭐ rule - a planted edge is found, 2025-26 results never touch the points, about half pass, shuffled results are seldom "better"; trailing SL by hand
  const s3 = await p.evaluate(() => { const Q = mzStar3._test, o = {}, rn = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const make = (seed, edge, flip) => { const R = rn(seed), L = []; for (let i = 0; i < 1100; i++) { const d = new Date(Date.UTC(2022, 4, 9) + i * 1.5 * 864e5).toISOString().slice(0, 10); for (let q = 0; q < 6; q++) { const th = +(1 + R() * 3).toFixed(2), late = d >= "2025-01-01", w = R() < 0.35 + (edge && th < 2 ? late && flip ? -0.2 : 0.25 : 0), r = w ? 2 : -1.05; L.push({ d, h: "1" + q % 4 + ":15", s: "S" + q, y: q % 2 ? "CE" : "PE", x: d, e: 100, sl: 80, rel: q % 3 ? 1 : 0, f: { sc: 8 + q % 3, nf: q % 4 ? 1 : 0, rs: 50 + R() * 20, rv: R() * 3, ch: R() * 4, hm: R() * 2, iv: R(), th }, tr: [d, r * 1000, r, w ? 2 : 0], h1: q % 2 ? null : [d, r * 1000, r, 100, 110, 0], w5: q % 2 ? null : [d, r * 1000, r, 100, 110, 0], cu: Array.from({ length: 2 }, () => [d, r * 1000, r, w ? 2 : 0, w ? 0 : 1]), out: 100 + r * 20, lot: 50 }); } } return L; };
    const go = L => { const z = { L, M: Q.learn(L), days: [], parts: 99, nf: 0, ag: 0 }; L.forEach(x => { x.pt = Q.points(z.M, x); }); return z; }, A = go(make(5, true)), B = go(make(5, true, true)), n = A.L.filter(x => x.d >= "2025-01-01"); o.found = Q.judge(A); o.gone = Q.judge(B); o.blind = JSON.stringify(A.M.g) === JSON.stringify(B.M.g); const h = n.filter(x => x.pt >= A.M.cut).length / n.length; o.half = h > 0.4 && h < 0.6;
    let y = 0; for (let i = 1; i <= 24; i++) if (Q.judge(go(make(i * 313, false))) !== "no") y++; o.noise = y <= 13;
    const x = { e: 100, sl: 90 }, mk = L => { const P = new Uint16Array(300); for (let m = 0; m < 100; m++) (L[m] || L[L.length - 1]).forEach((v, i) => { P[m * 3 + i] = v * 10; }); return P; }; o.play = [[[101, 99, 100], [121, 100, 121], [131, 121, 130.5], [130.6, 125, 126]], [[119, 99, 118], [118, 89, 90]], [[101, 99, 100], [121, 119.5, 120.5], [121, 119, 119]], [[101, 99, 100], [131, 121, 130.5], [145, 131, 138]], [[101, 99, 100], [150, 142, 149]]].map(L => (g => g.p + "/" + g.k)(Q.play(true, x, mk(L)))).join(); o.spike = [[[101, 99, 100], [600, 600, 600]], [[101, 99, 100], [121, 100, 118]]].map(L => (g => g.p + "/" + g.k)(Q.play(false, x, mk(L), 1, 2))).join();
    // buying by hand (entry 100, SL 90): filled at 99.9 in minute 2, its high of 125 before the fill is not counted; never a tick below = missed; SL in the fill minute = a loss; one minute later = the close of minute 0
    { const y = { d: "2026-01-05", e: 100, sl: 90, lot: 10 }, P1 = mk([[101, 99, 101], [102, 100, 101], [125, 99.9, 100], [121, 100, 121], [121.5, 119, 120]]), P2 = mk([[101, 99, 102], [131, 100, 130], [141, 129, 140]]), P3 = mk([[101, 100, 100], [101, 89, 90]]), g = P => { const f = Q.limitFill(y, P), z = f < 0 ? null : Q.playFrom(y, P, f, 100, true), w = P[2] / 10; return f + ":" + (z ? z.p + "/" + z.k : "-") + ":" + w + ">" + Q.playFrom(y, P, 1, w, false).p; }; o.buy = [P1, P2, P3].map(g).join(" "); }
    // SL going up later, by hand (levels 120 / 130 / 140): touched 122, back to 115, then 131, 118 | ... and the 5-minute wait
    { const y = { d: "2026-01-05", e: 100, sl: 90, lot: 10 }, P = mk([[101, 99, 101], [122, 101, 121], [121, 115, 116], [131, 116, 131], [130, 118, 119]]), Pn = mk([[101, 99, 102], [104, 101, 103], [106, 102, 105], [106, 103, 104], [107, 104, 106], [109, 105, 108], [121, 108, 120.5], [120.5, 119, 119]]); const b = Q.waitBuy(y, Pn); o.wait = [b, Q.waitBuy(y, P), Q.playFrom(y, Pn, 6, b, false).p].join("/"); }
    // fewer SL hits, by hand (100 / SL 90, 1:1 = 110): touches 110 and falls to 89 | never 110, then SL | touches 110 and stays between 104 and 109 | 1:1 and 1:2 in one minute
    { const y = { d: "2026-01-05", e: 100, sl: 90, lot: 10 }, a = mk([[101, 99, 101], [110, 101, 108], [107, 89, 90]]), fl = Array.from({ length: 100 }, (_, i) => i < 45 ? [105, 99, 104] : i < 60 ? [103, 96, 97] : [92, 89, 90]), c = mk([[101, 99, 101], [104, 100, 103], [110, 103, 109]].concat(Array(97).fill([109, 104, 105]))), u = mk([[122, 99, 121], [121, 119, 119]]); const v = mk([[112, 99, 112], [113, 109, 112], [107, 89, 90]]); o.cut = [a, mk(fl), c, u, v].map(P => [2, 1].map(w => { const g = Q.play(true, y, P, w); return Math.round(g.p * 100) / 100 + g.why + g.k; }).join("/")).join(" "); }
    // the verdict by hand: fewer SL hits and more R, but less ₹ in 2025 = not "yes"
    { const mkv = m => ["2025-03-03", "2026-03-03"].flatMap(d => [0, 1].map(i => ({ d, cu: [[d, 100, 0.1, 0, i], [d, d < "2026" ? m : 200, 0.2, 1, 0]] }))); o.verdict = [150, 50].map(m => Q.cutPick(mkv(m)).ok).join(); }
    // the report by hand: two days, one call each hour; +1000, -500 | -300, -200; money 5000 each
    { const c = (d, h, m) => ({ d, h, e: 100, lot: 50, out: 120, tr: [d, m, m / 1000, 0] }), z = Q.report([c("2026-01-05", "10:00", 1000), c("2026-01-05", "11:00", -500), c("2026-01-06", "10:00", -300), c("2026-01-06", "11:00", -200)]); o.rep = [z.n, z.days, z.tot, z.up, z.avg, z.most, z.pay, z.best, z.worst, z.dd, z.ld, z.lc].join(); o.late = Math.round(Q.late(c("2026-01-05", "10:00", 0), 1)); }
    // Dhan 6 months, new set-up (25-Dec-2026), by hand: one call of 100 / SL 90, lot 10, way = ... 140 = booked at 1:4; after 5 minutes at 109; the old set-up of the same call ended at SL
    { const T = mzFnoBt._test, G = T.G5.parts, keepG = Object.assign({}, G), row = { d: "2026-07-06", h: "10:00", s: "ZZZ", k: 100, y: "CE", x: "2026-07-28", e: 100, sl: 90, lot: 10, a: [[["SL", -1, -10], ["SL", -1, -10], ["SL", -1, -10]], "10:30", 0, 0], b: null, f: { sc: 9 } }, P = mk([[103, 100, 102], [104, 101, 103], [106, 102, 105], [106, 103, 104], [107, 104, 106], [109, 105, 109], [121, 108, 120.5], [141, 121, 140]]), O = Q.fresh(), oc = mzFno._bt.optCost, c2 = v => Math.round(v * 100) / 100;
      Object.keys(G).forEach(k => delete G[k]); G.t = { rows: [row], days: ["2026-07-06"] }; Q.add(G.t, { prem: [P], calls: [] }, () => 1, { s: {}, ix: [{ id: "13" }] }, O); O.M = { cut: 0, g: [] }; O.L.forEach(x => { x.pt = 1; }); const R = { days: ["2026-07-06", "2026-07-07"], rows: [row] }, Z = Q.sixData(R, O), h5 = Z.h5[0];
      o.six = [c2(Z.t3[0].tr[1]) === c2(400 - oc(100, 140, 10)), Z.t3[0].tr[3], h5.e, c2(h5.tr[1]) === c2(310 - oc(109, 140, 10)), Z.miss].join(); Q.set(O, 1); const e = document.createElement("div"); e.innerHTML = mzStar3.six(R); o.sixPage = e.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(e.textContent); delete G.t; Object.assign(G, keepG); }
    Q.set(A, 2); const d = document.createElement("div"); d.innerHTML = mzStar3.page(); o.page = d.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(d.textContent); Q.set(null, 0); return o; });
  if (JSON.stringify(s3) !== JSON.stringify({ found: "yes", gone: "no", blind: true, half: true, noise: true, play: "130/3,90/0,120/2,140/4,142/4", spike: "120/2,120/2", buy: "2:120/2:101>120 -1:-:102>130 1:90/0:100>90", wait: "108/119/120", cut: "90SL0/110SL1 90SL0/90SL0 10515:150/110SL1 120SL2/120SL2 90SL0/110SL1", verdict: "yes,half", rep: "4,2,0,50,2,2,10000,500,-500,500,1,3", late: 889, six: "true,4,109,true,1", sixPage: "5 false", page: "10 false" })) fails.push("B: three-star rule " + JSON.stringify(s3));
  // 25-Dec-2026: the day-end summary's logo is read without an <img> (the app's background page never loads one, the 15:45 summary hung on it)
  const sumLogo = await p.evaluate(async () => { const I = window.Image; window.Image = function () { return {}; }; try { const m = await Promise.race([mzFno._test.loadImg(new URL("img/moltrix-logo-full-white.png", location.href).href), new Promise(r => setTimeout(() => r("hangs"), 9000))]); return m && m.width; } finally { window.Image = I; } });
  if (sumLogo !== 1000) fails.push("B: day-end summary logo " + sumLogo);
  // 25-Dec-2026: NSE's real field names (answers of 25-Dec-2026): SBIN good, KAYNES not traded with no buyer, CDSL wide, and the bid-ask in the result, by hand
  const qa = await p.evaluate(async () => { const T = mzFno._test, o = {}, q = (p, b, a, v) => { const z = T.quoteOf({ lastPrice: p, buyPrice1: b, sellPrice1: a, totalTradedVolume: v }); return [z.bid, z.ask, z.dead].join("/"); }, c = mzFno._bt.optCost, r2 = v => v == null ? null : Math.round(v * 100) / 100;
    o.q = [q(29.55, 29.6, 30, 1194), q(200, 0, 211, 0), q(55.75, 51.05, 65.55, 43), q(20, 0, 0, 5), q(20, 25, 25.5, 9)]; { const z = T.quoteOf({ lastPrice: 20 }), y = T.quoteOf({ lastPrice: 20, bidprice: 19.9, askPrice: 20.1 }); o.old = [z.bid, z.dead, y.bid, y.ask].join(); }
    const e = x => Object.assign({ lot: 10, entry: 100, ask: 101, sl: 90, t2: 140, tsl: 120, lastP: 107, bid: 105, bk: 1, endAt: "12:00" }, x); o.real = [[{ status: "SL", bid: 88 }, 88], [{ status: "SL", bid: 95 }, 90], [{ status: "T2", bid: 139 }, 140], [{ status: "TRAIL", bid: 118.5 }, 118.5], [{ status: "SQ OFF" }, 105]].map(([x, y]) => r2(T.realOf(e(x))) === r2((y - 101) * 10 - c(101, y, 10))).join(); o.none = [T.realOf(e({ status: "SL", ask: undefined })), T.realOf(e({ status: "SL", bid: undefined })), T.realOf(e({ status: "ACTIVE" }))].join("|");
    const keep = localStorage.getItem("fnoLots"), mon = new Date(Date.now() + 19800000).toISOString().slice(0, 7); localStorage.setItem("fnoLots", JSON.stringify({ mon, l: { ZZZ: 100 }, csv: 2, m: { ZZZ: { "DEC-26": 100, "JAN-27": 80 } } })); o.lot = [await T.lotOf("ZZZ", "29-Dec-2026"), await T.lotOf("ZZZ", "25-Jan-2027"), await T.lotOf("ZZZ", "23-Feb-2027")].join(); keep == null ? localStorage.removeItem("fnoLots") : localStorage.setItem("fnoLots", keep);
    const f = window.fetch, L0 = T.logLoad(); T.logSave([]); window.fetch = async () => { throw new Error("offline"); }; try { await T.sendCalls(); } catch (x) {} o.due = [T.dueNow()]; window.fetch = f; localStorage.removeItem("fnoSendDue"); o.due.push(T.dueNow()); T.logSave(L0); return o; });
  if (JSON.stringify(qa) !== JSON.stringify({ q: ["29.6/30/", "/211/not traded today", "51.05/65.55/", "//no buyer or seller", "25/25.5/last trade is old"], old: ",,19.9,20.1", real: "true,true,true,true,true", none: "||", lot: "100,80,100", due: [true, false] })) fails.push("B: bid-ask " + JSON.stringify(qa));
  // 25-Dec-2026: index backtest (weekly: NIFTY, SENSEX) - the expiry days by hand (Sensex Friday / Tuesday / Thursday, holidays before), a call's end by the 1:1 rule, no volume asked of an index, verdict
  const ixb = await p.evaluate(async () => { const T = mzIxBt._test, E = (await (await fetch("data/fno-index-expiries.json")).json()).m, o = {}, all = []; for (let d = Date.parse("2023-01-02"); d < Date.parse("2026-12-25"); d += 864e5) { const x = new Date(d).toISOString().slice(0, 10), w = new Date(d).getUTCDay(); if (w && w < 6 && !["2024-11-15", "2025-10-02", "2026-12-24"].includes(x)) all.push(x); }
    const e = (s, d) => T.expiries(E, s, all, d).join("/"); o.ex = [e("SENSEX", "2024-11-12"), e("SENSEX", "2025-01-01"), e("SENSEX", "2025-08-27"), e("SENSEX", "2025-09-30"), e("NIFTY", "2026-12-21"), e("NIFTY", "2026-12-28")].join(" ");
    const day0 = Date.parse("2026-01-05T10:00:00+05:30") / 1000, op = { p: 100, sl: 90 }, mk = f => { const B = Array.from({ length: 316 }, (_, i) => ({ t: day0 + i * 60, o: f(i), h: f(i) + 0.2, l: f(i) - 0.2, c: f(i) })); B.lost = []; return B; }, R = B => { const g = T.result(op, B); return [g.p, g.k, g.sl, g.nf].join(":"); };
    o.end = [R(mk(i => i < 5 ? 100 : i < 9 ? 112 : 105)), R(mk(i => i < 5 ? 100 : 85)), R(mk(() => 101)), R(mk(i => i < 5 ? 100 : 112).filter(b => b.t < day0 + 1200 || b.t > day0 + 3600))].join(" ");
    const bars = Array.from({ length: 200 }, (_, i) => { const d = Math.floor(i / 25), t = Date.parse("2026-01-05T09:15:00+05:30") / 1000 + (d + (d > 4 ? 2 : 0)) * 86400 + (i % 25) * 900, c = 25000 + i * 6 + (i % 4) * 9; return { t, o: c - 3, h: c + 5, l: c - 8, c, v: 77 }; }), at = bars[190].t, a = mzFno._bt.at(at, () => mzFno._bt.indexChecks(bars.slice(0, 190), { up: true, dn: false, txt: "" }, 1)); o.vol = [a.chk.find(x => x.k === "vwap").ok, a.chk.find(x => x.k === "rvol").ok, a.go === "now" || a.score < 7 || a.rsi > 80].join();
    const L = (n, d, m) => Array.from({ length: n }, (_, i) => ({ d: d + String(1 + i % 28).padStart(2, "0"), tr: ["x" + i, m + (i % 2 ? 60 : -60), (m + (i % 2 ? 60 : -60)) / 100] })); o.v = [T.judge(L(80, "2024-03-", 50).concat(L(80, "2026-03-", 50))), T.judge(L(80, "2024-03-", 50).concat(L(80, "2026-03-", -10))), T.judge(L(80, "2024-03-", -50).concat(L(80, "2026-03-", 10))), T.judge(L(80, "2024-03-", 50))].join(); o.web = mzIxBt.tile({}); return o; });
  if (JSON.stringify(ixb) !== JSON.stringify({ ex: "2024-11-14/2024-11-22 2025-01-03/2025-01-07 2025-09-04/2025-09-11 2025-10-01/2025-10-09 2026-12-22/2026-12-29 2026-12-29/2027-01-05", end: "105.2:1:0:0 85.2:0:1:0 101:0:0:0 112:1:0:1", vol: ",,true", v: "yes,weak,no,few", web: "" })) fails.push("B: index backtest " + JSON.stringify(ixb));
  // 25-Dec-2026: Index 6 months - only Nifty, only the last 183 days, without NOT FOUND calls; the total by hand
  const ix6 = await p.evaluate(() => { const T = mzIxBt._test, keep = Object.assign({}, T.G), c = mzFno._bt.optCost, r = (d, s, o, x) => Object.assign({ d, h: "10:00", s, k: 25000, y: "CE", x: d, e: 100, sl: 90, o, l: o > 100 ? 1 : 0, z: o < 100 ? 1 : 0, nf: 0, P: [] }, x); Object.keys(T.G).forEach(k => delete T.G[k]);
    T.G["2026-Q2"] = { v: 1, days: ["2026-04-01", "2026-06-24"], sig: 2, why: {}, fit: 1, lot: { NIFTY: 65, SENSEX: 25 }, rows: [r("2026-04-01", "NIFTY", 150), r("2026-06-24", "NIFTY", 110)] }; T.G["2026-Q4"] = { v: 1, days: ["2026-12-23", "2026-12-24"], sig: 3, why: {}, fit: 1, lot: { NIFTY: 65, SENSEX: 25 }, rows: [r("2026-12-23", "SENSEX", 190), r("2026-12-24", "NIFTY", 90), r("2026-12-24", "NIFTY", 180, { h: "11:00", nf: 1 })] };
    const sel = Object.assign({}, T.SEL); Object.assign(T.SEL, { s: "NIFTY", p: "6" }); const Z = T.view("NIFTY", "6"), d = document.createElement("div"); d.innerHTML = mzIxBt.page(); Object.assign(T.SEL, sel); const tot = 650 - c(100, 110, 65) - 650 - c(100, 90, 65), o = [Z.L.length, Z.days.length, Z.nf, Z.short, Math.abs(Z.L.reduce((a, x) => a + x.tr[1], 0) - tot) < 1e-9, /Too few calls/.test(d.textContent), /NaN|undefined|Infinity/.test(d.textContent), d.querySelectorAll("details tbody tr").length].join(); Object.keys(T.G).forEach(k => delete T.G[k]); Object.assign(T.G, keep); return o; });
  if (ix6 !== "2,3,1,false,true,true,false,2") fails.push("B: index 6 months " + ix6);
  // 26-Dec-2026: Bank Nifty / Fin Nifty - weekly till November 2024, the month's option after it and for the month's last expiry (by hand); one page, index and time chosen on it
  const ixs = await p.evaluate(async () => { const T = mzIxBt._test, J = await (await fetch("data/fno-index-expiries.json")).json(), E = Object.assign({ next: J.next }, J.m), all = []; for (let d = Date.parse("2024-01-01"); d < Date.parse("2026-12-24"); d += 864e5) { const w = new Date(d).getUTCDay(); if (w && w < 6) all.push(new Date(d).toISOString().slice(0, 10)); }
    const f = (i, d) => T.series(T.IX2[i], E, all, d).map(([k, L]) => k + ":" + L.join("/")).join(" "), o = [f(0, "2024-11-05"), f(0, "2024-11-13"), f(0, "2024-09-17"), f(1, "2025-01-29"), f(0, "2026-12-24"), f(1, "2027-02-22")];
    const sel = Object.assign({}, T.SEL), h = document.createElement("div"); mzIxBt.pick("dhsel~s~FINNIFTY"); mzIxBt.pick("dhsel~p~5"); mzIxBt.pick("dhsel~s~X"); h.innerHTML = mzIxBt.page(); o.push([T.SEL.s, T.SEL.p, /Fin Nifty · 5 years/.test(h.textContent), h.querySelectorAll('[data-act^="dhsel~"]').length, /NaN|undefined/.test(h.textContent)].join()); mzIxBt.pick("dhsel~s~" + sel.s); mzIxBt.pick("dhsel~p~" + sel.p); return o; });
  { const w = ["I25:2024-11-06/2024-11-13", "M25:2024-11-27/2024-12-24", "M25:2024-09-25/2024-10-30 I25:2024-09-18/2024-09-25", "M27:2025-01-30/2025-02-27", "M25:2026-12-29/2027-01-25", "M27:2027-02-23/2027-03-30", "FINNIFTY,5,true,6,false"]; if (JSON.stringify(ixs) !== JSON.stringify(w)) fails.push("B: Bank / Fin Nifty options " + JSON.stringify(ixs)); }
  // 25-Dec-2026: paper robot, by hand: bought at the ask, SL up at 1:1 and sold at the bid; two at once; the day's limit; too little money for a third; no broker address in the file
  { const src = fs.readFileSync("js/fno-paper.js", "utf8"); if (/https?:|fetch\(|dhanGet|access-token|XMLHttp/.test(src)) fails.push("B: the paper robot must not be able to send anything"); if (!/fno-paper\.js/.test(fs.readFileSync("scr-bg.html", "utf8"))) fails.push("B: paper robot not in the background page"); }
  const ppr = await p.evaluate(() => { const T = mzFno._test, P = mzPaper, X = P._test, K = ["fnoPaper1", "fnoSigLog"], keep = K.map(k => localStorage.getItem(k)), c = mzFno._bt.optCost, d = mzFno._bt.day(Date.now() / 1000), o = [], r2 = v => Math.round(v * 100) / 100, app = window.MoltrixApp; window.MoltrixApp = Object.assign({}, app, { mkGet() {}, mkTake() {}, notify() {} });
    const mk = (k, x) => Object.assign({ key: d + "|opt|NIFTY|" + k + "CE|5", day: d, status: "ACTIVE", at: 1, bk: 1, kind: "opt", src: "scr", nx: true, sym: "NIFTY", lot: 65, exp: "x", strike: k, type: "CE", t: Math.floor(Date.now() / 1000), entry: 100, ask: 101, sl: 90, t1: 120, l1: 110, l2: 120, l3: 130, t2: 140 }, x), go = L => { localStorage.setItem("fnoSigLog", JSON.stringify(L)); P.sync(); return X.load(); };
    const mny = localStorage.getItem("fnoMoney1"), M = (m, s) => localStorage.setItem("fnoMoney1", JSON.stringify({ m, s }));
    try { localStorage.removeItem("fnoPaper1"); M(14000, 50); const A = mk(1), B = mk(2), G = mk(3); go([A]); let S = go([A, B, G]); o.push(S.p.map(p => p.q).join(), S.s.length, /^1 lot needs ₹6,565, only ₹/.test(S.s[0].why)); Object.assign(A, { tk: 1, tsl: 110, bid: 111, seenAt: 5 }); S = go([A, B]); o.push(S.p[0].sl, S.p[1].sl); Object.assign(A, { status: "TRAIL", final: true, endAt: "12:00", bid: 109 }); S = go([A, B]); o.push(S.p[0].x, S.p[0].pl === r2((109 - 101) * 65 - c(101, 109, 65)), S.p[0].why, S.p[1].done || 0);
      S = X.load(); S.c.loss = 600; X.save(S); B.bid = 85; S = go([A, B]); o.push(S.p[1].why, S.p[1].x, S.stop === d); S = go([A, B, mk(4)]); o.push(S.s[S.s.length - 1].why); S.stop = ""; S.stopWhy = ""; S.c.loss = 0; X.save(S); M(100000, 100); S = go([A, B, mk(5)]); o.push(S.p[2].q / 65, S.p[2].n); S = go([A, B, mk(5), mk(6, { ask: undefined })]); o.push(S.s[S.s.length - 1].why);
      const h = document.createElement("div"); h.innerHTML = P.page(); o.push(/NaN|undefined|Infinity/.test(h.textContent), h.querySelectorAll("details").length); } finally { mny == null ? localStorage.removeItem("fnoMoney1") : localStorage.setItem("fnoMoney1", mny); K.forEach((k, i) => keep[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, keep[i])); window.MoltrixApp = app; } return o.join("|"); });
  if (ppr !== "65,65|1|true|110|90|109|true|SL at 1:1|0|Day's loss limit|85|true|Day's loss limit reached|15|15|Ask price NOT FOUND|false|1") fails.push("B: paper robot " + ppr);
  // 26-Dec-2026: 🎯 Nifty strategy: its filter by hand; the same function marks the saved calls of the backtest, only marked ones are in its page
  const nfs = await p.evaluate(() => { const T = mzFno._test, D = Array.from({ length: 11 }, (_, i) => ({ h: 110, l: 10, c: 50 + i })), f = (hi, s) => { const r = T.nxFilter(D, [{ h: hi, l: 0 }], s); return r.y + "" + r.ok; }, o = [f(60, 1), f(59, 1), f(90, -1), T.nxFilter(D.slice(1), [{ h: 9, l: 0 }], 1)];
    const B = []; for (let n = 0, t = Date.parse("2026-12-01T03:45:00Z") / 1000; n < 13; n++, t += 86400) for (let k = 0; k < 25; k++) B.push({ t: t + k * 900, o: 100 + n, h: 105 + n, l: n === 12 && k > 3 ? 90 + n : 95 + n, c: 100 + n }); const x = (h, y) => ({ s: "NIFTY", d: "2026-12-13", h, y }), R = [x("10:00", "CE"), x("10:30", "PE"), x("09:15", "CE"), { s: "NIFTY", d: "2026-12-05", h: "10:00", y: "CE" }]; mzFind._test.markWith({ P: [{ rows: R }] }, B); return o.concat(R.map(r => r.f2)).join("|"); });
  if (nfs !== "11|10|00||1|0||") fails.push("B: Nifty strategy " + nfs);
  // 25-Dec-2026: live luck or proven, by hand: too early, no ask = not counted, 30 days up and down = luck with its pace, 60 good days = proven, 25 good days = not yet, a loss = no
  const prf = await p.evaluate(() => { const T = mzFno._test, day = i => new Date(Date.UTC(2027, 0, 1) + i * 864e5).toISOString().slice(0, 10), e = (i, bid, x) => Object.assign({ day: day(i), entry: 100, ask: 100.5, sl: 90, t2: 140, lot: 100, bk: 1, endAt: "15:15", status: "SQ OFF", lastP: bid + 0.5, bid }, x), mk = (n, f) => Array.from({ length: n }, (_, i) => e(i, f(i))), ok = L => { const P = T.proofOf(L); return P.ok + P.days; };
    const z = T.proofOf([e(0, 104), e(0, 104, { ask: undefined }), e(1, 80, { status: "SL", lastP: 88 })]), c = mzFno._bt.optCost, v1 = (104 - 100.5) * 100 - c(100.5, 104, 100), v2 = (80 - 100.5) * 100 - c(100.5, 80, 100), l = T.proofOf(mk(30, i => i % 2 ? 112 : 92)), d = document.createElement("div"); d.innerHTML = T.proofBox([], 3) + T.proofBox(mk(30, i => i % 2 ? 112 : 92), 4);
    return { a: [z.n, z.nf, z.days, z.sl, z.win, z.ok, Math.abs(z.m - v1 - v2) < 1e-9].join(), v: [ok(mk(30, i => i % 2 ? 112 : 92)), ok(mk(60, i => 104 + i % 3)), ok(mk(25, i => 104 + i % 3)), ok(mk(25, i => 95 + i % 3)), ok([])].join(), need: l.need === Math.max(60, Math.ceil(30 * (2 / l.t) ** 2)) && l.t > 0 && l.t < 2, page: d.querySelectorAll("table").length + " " + /NaN|undefined|Infinity/.test(d.textContent) + " " + /0 of 20 days/.test(d.textContent) + " " + /At this pace/.test(d.textContent) }; });
  if (JSON.stringify(prf) !== JSON.stringify({ a: "2,1,2,50,50,early,true", v: "luck30,yes60,good25,no25,early0", need: true, page: "2 false true true" })) fails.push("B: live proof " + JSON.stringify(prf));
  // 25-Dec-2026: results stay right - a call last read before 15:00 has no result; the Log drops only old raw calls, never ⭐⭐⭐ ones; the trailing SL on real minutes by hand
  const acc = await p.evaluate(() => { const T = mzFno._test, L = mzLive._test, o = {}, at = h => Date.parse("2026-01-05T" + h + ":00+05:30"), e = x => Object.assign({ kind: "opt", src: "scr", sym: "ZZZ", strike: 100, type: "CE", day: "2026-01-05", t: at("10:00") / 1000, entry: 100, sl: 90, t1: 120, t2: 140, l2: 120, l3: 130, ts: true, bk: 1, lot: 10, key: "k", status: "ACTIVE", seen: 5, lastP: 105 }, x), keep = T.logLoad();
    o.stale = [e({ status: "SQ OFF", seenAt: at("12:00") }), e({ status: "SQ OFF", seenAt: at("15:05") }), e({ status: "SQ OFF", seenAt: at("12:00"), endAt: "15:15" })].map(x => [T.stale(x), T.isDone(x), T.netOf(x) == null].map(Number).join("")).join();
    T.logSave([e({ key: "a", seenAt: at("12:00") }), e({ key: "b", seenAt: at("15:10") })]); T.logCloseOptions(); o.close = T.logLoad().map(x => x.status).join(); T.logSave(keep);
    const big = []; for (let i = 0; i < 900; i++) big.push(e({ ts: undefined, key: "r" + i, ck: { a: 1 } }), e({ key: "s" + i, ck: { a: 1 }, final: i % 2 === 0 })); const z = T.logTrim(big, 700); o.trim = [z.filter(x => x.ts).length, z.filter(x => !x.ts).length, z.find(x => !x.ts).key, z.filter(x => x.ts && x.ck).length, z.every((x, i) => !i || +x.key.slice(1) >= +z[i - 1].key.slice(1))].join();
    const m = P => { const M = new Map(); for (let i = 0; i <= 315; i++) { const q = P[i] || P[P.length - 1]; M.set(at("10:00") / 1000 + i * 60, [q[0], q[0], q[1], q[2]]); } return M; }, g = (P, x) => { const r = L.again3(e(x), m(P)); return [r.s, r.p, r.k, r.at, r.dip].join("/"); }, a = [100, 100, 100], w = [a, a, a, a, a, a];
    o.real = [g(w.concat([[121, 101, 121], [125, 119, 122]])), g([a, a, [100, 99.9, 100], [100, 89, 95]]), g(w.concat([[131, 101, 130.5], [141, 131, 140]])), g(w.concat([[106, 100, 106]])), g(w.concat([[85, 80, 85]])), g(w.concat([[131, 101, 128]])), g(w.concat([[121, 101, 121], [125, 119, 122]]), { ts: undefined, hs: true, ref: 100, entry: 104 })]; return o; });
  if (JSON.stringify(acc) !== JSON.stringify({ stale: "101,010,010", close: "NOT WATCHED,SQ OFF", trim: "900,700,r200,450,true", real: ["TRAIL/120/2/10:07/0", "SL/90/0/10:03/1", "1:4/140/3/10:07/0", "15:15/106/0/15:15/0", "SL/85/0/10:06/0", "TRAIL/130/3/10:06/0", "TRAIL/120/2/10:07/"] })) fails.push("B: right results " + JSON.stringify(acc));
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
  if (JSON.stringify(big) !== JSON.stringify({ err: "", ls: null, n: 60000 })) fails.push("B: big backtest result " + JSON.stringify(big));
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
    for (let i = 0; i < 24; i++) L.push({ key: "k" + i, kind: "opt", src: i % 3 ? "scr" : "chain", sym: "S" + i, strike: 100, type: i % 2 ? "CE" : "PE", day: "2026-12-19", t: t + i * 900, entry: 100, sl: 90, t1: 110, t2: 120, bk: 1, pk: i % 4 === 0,
      status: ["SL", "T1", "T2", "SQ OFF"][i % 4], r: [-1, 1, 2, 0.3][i % 4], final: true, score: 6 + (i % 5), dte: i % 9, ck: { vwap: 1, ema: 1, st: 1, rsi: i % 2, macd: i % 3 ? 1 : 0 } });
    mzFno._test.logSave(L.concat({ key: "old", kind: "stock", sym: "OLDSHARE", day: "2026-12-19", t }));
    document.querySelector('#fnoRoot [data-ftab="log"]').click(); await new Promise(r => setTimeout(r, 1500));
    const V = () => (document.getElementById("fnoLogView") || {}).textContent || "", go = k => document.querySelector(`#fnoRoot [data-log="${k}"]`).click();
    const sd = document.createElement("div"); sd.innerHTML = mzFno._test.studyHtml(mzFno._test.logLoad()); const study = sd.textContent; go("star3"); const all = V() + (document.querySelector("#fnoRoot [data-log=all]") ? "Intraday" : ""); go("");
    return { txt: study + all, tile: !!document.querySelector('[data-submkt="intra"]'), mod: !!window.mzIntra }; });
  if (st.tile || st.mod || /OLDSHARE|Intraday/i.test(st.txt)) fails.push("B: Intraday is still there " + JSON.stringify({ tile: st.tile, mod: st.mod }));
  if (!/Study/.test(st.txt) || !/Each check/.test(st.txt) || !/RSI ✗/.test(st.txt) || !/Entry time/.test(st.txt)) fails.push("B: F&O study view " + st.txt.slice(0, 200));
  errs.forEach(e => fails.push("B: " + e));
  console.log(`B app: gamma toggle ${gw}, option chain ${chain ? "PCR " + chain.pcr.toFixed(2) + " · max pain " + chain.mp + " · " + chain.sig : "none"}, screener ${sc.n}/${sc.u}, log ${lg}, widget ${wm ? wm.n + " indices" : "none"} / prod ${wp ? wp.mt + " MT " + wp.heats + " heats" : "none"}, ${errs.length} page errors`);
  await ctx.close();
}
// B2. as it is for the user (26-Dec-2026): F&O has the shares and Nifty 50, no other index; the data file is a right zip
{
  const { p, errs, ctx } = await newPage(NATIVE_MOCK, true);
  await p.evaluate(() => { account = { username: ALLOWED_EMAILS[0], homeAccountId: "test" }; document.body.classList.add("isOwner"); window.canMarket = () => true;
    document.querySelectorAll(".sectionPanel").forEach(x => x.classList.add("hidden")); let el = document.getElementById("section-marketdash"); while (el) { el.classList && el.classList.remove("hidden"); el = el.parentElement; } });
  await p.evaluate(() => { localStorage.setItem("fnoTab", "chain"); document.querySelector('#marketSubNav [data-submkt="fno"]').click(); });
  await p.waitForTimeout(3000);
  const o = await p.evaluate(async () => { const T = mzFno._test, S = T.scr, w = m => new Promise(r => setTimeout(r, m)); let asked = []; const f = MoltrixApp.httpGet; MoltrixApp.httpGet = (i, u) => { asked.push(u); return f.call(MoltrixApp, i, u); }; 
    let mzRisk = ""; const cards = [...document.querySelectorAll("#fnoCards [data-fsym]")].map(x => x.dataset.fsym).join(), inp = document.getElementById("fnoStk").classList.contains("hidden"); document.querySelector('#fnoRoot [data-ftab="scr"]').click(); await w(7000);
    const heads = [...document.querySelectorAll("#fnoScrView .sHead")].map(x => x.textContent).join("|"), sh = asked.filter(u => /[A-Z&-]+\.NS/.test(u)).length, r = [cards, inp, S.at > 0, S.busy, S.err, S.list.length > 0, (S.idx || []).map(x => x.q.symbol).join(), S.list.some(x => x.a), /SHARES/.test(heads)]; document.querySelector('#fnoRoot [data-ftab="log"]').click(); await w(800);
    r.push([...document.querySelectorAll("#fnoRoot .fLogTile")].map(x => x.dataset.log).join());
    // 29-Dec-2026 (user): 💰 My money only inside the paper robot and the two backtests, not on the Log's first page
    const mm = [document.querySelectorAll("#fnoRoot #fnoMoney").length]; for (const k of ["paper", "ix", "sb"]) { document.querySelector(`#fnoRoot .fLogTile[data-log="${k}"]`).click(); await w(300); mm.push(document.querySelectorAll("#fnoRoot #fnoMoney").length); document.querySelector("#fnoRoot .fLogBack").click(); await w(300); }
    const h = document.createElement("div"); h.innerHTML = mzIxBt.page(); r.push(h.querySelectorAll('[data-act^="dhsel~s"]').length, /Sensex|Bank Nifty|Fin Nifty/.test(h.textContent), h.querySelectorAll('[data-act="dhsend"]').length);
    // the Nifty call of the app (b2): the SL is never moved, all booked at 1:2; paper robot the same
    { const K = ["fnoPaper1", "fnoSigLog"], keep = K.map(k => localStorage.getItem(k)), day = mzFno._bt.day(Date.now() / 1000), e = { key: day + "|opt|NIFTY|100CE|5", day, kind: "opt", src: "scr", nx: true, bk: 1, sym: "NIFTY", strike: 100, type: "CE", exp: "x", t: Math.floor(Date.now() / 1000), entry: 100, ask: 100.5, sl: 87.5, b2: 1, t1: 125, t2: 125, lot: 65, status: "ACTIVE", seen: 1 }, px = v => { T.logWatchOptions("NIFTY", { exp: "x", rows: [{ k: 100, ce: { lastPrice: v } }] }); mzPaper.sync(); const x = T.logLoad()[0], q = mzPaper._test.load().p[0]; return x.status + "/" + (x.tsl || x.sl) + "/" + q.sl + (q.done ? "/" + q.why : ""); };
      localStorage.removeItem("fnoPaper1"); T.logSave([e]); mzPaper.sync(); r.push(px(111), px(99), px(124), px(126)); T.logSave([e]); localStorage.removeItem("fnoPaper1"); mzPaper.sync(); r.push(px(111), px(87)); K.forEach((k, i) => keep[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, keep[i])); }
    // the stocks strategy: ten checks and Nifty 0.5 % with the call, booked at 1:2; no Nifty value = no call
    { const B = u => Array.from({ length: 16 }, (_, i) => ({ h: 100 + u, l: 100, c: 100 })), s = (p, u) => T.nxSl(p, T.usual15(B(u))); r.push([s(100, 20), s(100, 2), s(100, 60), s(100, 40), T.nxSl(100, T.usual15(B(9).slice(0, 14))), T.usual15([{ h: 50, l: 50, c: 50 }].concat(B(10).slice(0, 14)))].map(String).join("/")); }
    { const I = mzIxBt._test, k = Object.assign({}, I.SEL), o = [I.SEL.p]; mzIxBt.pick("dhsel~p~5"); o.push(I.SEL.p); mzIxBt.pick("dhsel~p~6"); o.push(I.SEL.p); mzIxBt.pick("dhsel~p~1"); const d = document.createElement("div"); d.innerHTML = mzIxBt.page() + mzIxBt.page("S") + mzPaper.page(); o.push(I.SEL.p, /1 year/.test(d.textContent), /5 years<|· 5 years/.test(d.innerHTML), I.back("1"), I.back("6"), I.back("5")); mzIxBt.pick("dhsel~p~" + k.p); r.push(o.join("/")); }
    { const st = (sc, side, nm) => { const x = T.stockOf({ a: { score: sc }, q: { side }, opt: { p: 10, sl: 9 } }, nm); return (x.ok ? 1 : 0) + "" + x.t2; }; r.push([st(10, 1, 0.5), st(10, 1, 0.49), st(9, 1, 2), st(10, -1, -0.7), st(10, -1, 0.7), st(10, 1, null)].join()); }
    // 💰 my money, by hand: lots with the buying charges; two calls at once share it; a loss makes the next one smaller, a profit does not make it bigger; the paper robot buys the share's call with it
    { const M = mzFno._bt.MNY, c = (d, h, e, o, m) => ({ d, h, e, o, lot: 100, m }), n = L => M.sim(L, 50000, 100).join(""), k0 = ["fnoMoney1", "fnoPaper1", "fnoSigLog"].map(k => localStorage.getItem(k)); r.push([M.lots(50000, 100, 100), M.lots(50100, 100, 100), M.lots(9999, 100, 100), n([c("2026-01-01", "10:00", 100, 100, 700), c("2026-01-01", "11:00", 100, 100, 915), c("2026-01-01", "12:00", 100, 100, 915), c("2026-01-02", "10:00", 100, 50, 700), c("2026-01-02", "12:00", 100, 100, 915)])].join());
      const day = mzFno._bt.day(Date.now() / 1000), e = { key: "zz|3", day, kind: "opt", src: "scr", ts: true, b2: 1, bk: 1, sym: "SBIN", strike: 800, type: "CE", exp: "x", t: Math.floor(Date.now() / 1000), entry: 10, ask: 10, sl: 9, t1: 12, t2: 12, lot: 750, nr: 2, status: "ACTIVE", seen: 1 }; localStorage.removeItem("fnoPaper1"); M.set({ m: 50000, s: 50 }); T.logSave([e]); mzPaper.sync(); const q = () => mzPaper._test.load().p[0]; const a = q() ? [q().s, q().n, q().q] : ["none"]; T.logWatchOptions("SBIN", { exp: "x", rows: [{ k: 800, ce: { lastPrice: 12.1 } }] }); mzPaper.sync(); r.push(a.concat(q() && q().why, q() && q().nr, [1, 2, 3, 11, 22, 0].map(T.nrText).join("/"), M.line(e)).join()); ["fnoMoney1", "fnoPaper1", "fnoSigLog"].forEach((k, i) => k0[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, k0[i])); }
    // 27-Dec-2026: the risk of one call in % of the money; the lots follow from the call's own SL, all charges in it; the paper robot buys them; a fixed part switches it off
    { const M = mzFno._bt.MNY, K = ["fnoMoney1", "fnoPaper1", "fnoSigLog"], k0 = K.map(k => localStorage.getItem(k)), q = [], ls = (e, sl) => M.lots(M.free(200000, 100, 0, 0), e, 65, sl, M.risk(M.get(), 0)); M.set({ m: 200000, s: 25, r: 5 }); q.push(M.get().s, M.get().s0, ls(100, 85), ls(100, 95), ls(100, 100), M.risk(M.get(), -50000), M.risk(M.get(), 50000));
      const n = ls(100, 85); q.push(M.loss(100, 85, n * 65) <= 10000, M.loss(100, 85, (n + 1) * 65) > 10000, M.pay(100, ls(100, 95) * 65) <= 200000);
      const day = mzFno._bt.day(Date.now() / 1000), e = (k, sl, lot) => ({ key: k, day, kind: "opt", src: "scr", ts: true, b2: 1, bk: 1, sym: k, strike: 800, type: "CE", exp: "x", t: Math.floor(Date.now() / 1000), entry: 100, ask: 100, sl, t1: 130, t2: 130, lot, nr: 1, status: "ACTIVE", seen: 1 }), L = [e("AAA", 85, 65), e("BBB", 85, 900)]; localStorage.removeItem("fnoPaper1"); T.logSave(L); mzPaper.sync(); const B = mzPaper._test.load(); q.push(B.p.map(x => x.s + x.n).join(), B.s.map(x => x.why).join(), M.line(L[0]), M.line(L[1]));
      const d = document.createElement("div"); d.innerHTML = M.box(); q.push(/₹10,000.*₹1,90,394.*₹97,406.*₹65,443/.test(d.textContent)); M.act("mns~50"); q.push(M.get().r, M.get().s); K.forEach((k, i) => k0[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, k0[i])); mzRisk = q.join(";"); }
    const z = await mzSend._test.zip("a.json", '{"a":"₹ é"}'); return { r: r.join(";"), z: Array.from(z), k: mzRisk, mm: mm.join() }; });
  if (o.mm !== "0,1,1,1") fails.push("My money card: " + o.mm);
  if (o.r !== "NIFTY;false;true;false;;true;;true;true;star3,nx,paper,ix,sb,oi,lab;0;false;0;ACTIVE/87.5/87.5;ACTIVE/87.5/87.5;ACTIVE/87.5/87.5;T2/87.5/87.5/1:2, all booked;ACTIVE/87.5/87.5;SL/87.5/87.5/SL;92.5/95/85/85/null/13.571428571428571;1/1/6/1/true/false/365/183/0;112,012,012,112,012,012;4,5,0,40442;SBIN,3,2250,1:2, all booked,2,🥇 1st call of the day/🥈 2nd call of the day/3rd call of the day/11th call of the day/22nd call of the day/,💰 3 lots · ₹22,500 · SL −₹2,346") fails.push("B2: only Nifty " + o.r);
  if (o.k !== "100;25;10;29;0;7500;10000;true;true;true;AAA10;1 lot's SL would lose ₹13,735, the risk of a call is ₹10,000;💰 10 lots · ₹65,000 · SL −₹9,933;💰 1 lot can lose ₹13,735, your risk is ₹10,000: no trade;true;0;50") fails.push("B2: risk in one call " + o.k);
  { const z = Buffer.from(o.z), n = z.readUInt16LE(26), c = z.readUInt32LE(18), t = zlib.inflateRawSync(z.subarray(30 + n, 30 + n + c)).toString("utf8"); if (t !== '{"a":"₹ é"}' || z.readUInt32LE(z.length - 22) !== 0x06054b50 || z.readUInt32LE(z.length - 6) !== 30 + n + c) fails.push("B2: data file"); }
  errs.forEach(e => fails.push("B2: " + e)); await ctx.close();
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
    await p.evaluate(() => document.querySelector('#fnoRoot [data-ftab="log"]').click()); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#fnoRoot [data-log="star3"]').click());
    const fl = await p.evaluate(() => (document.getElementById("fnoLogView") || {}).textContent || "");
    if (!/From the phone/.test(f.note) || f.cards < 1 || f.chainTab || !/Reload/.test(f.btn || "")) fails.push("D: website F&O " + JSON.stringify(f));
    if (!/calls · trailing SL till 1:4/.test(fl) || /🗑/.test(fl)) fails.push("D: website F&O log " + fl.slice(0, 120));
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
    // 31-Dec-2026: a known weight gives the density
    const val = id => document.getElementById(id).value, W = {}, last = () => JSON.parse(localStorage.getItem("stockLotList")).slice(-1)[0], keep = () => localStorage.getItem("stockLotDens");
    set("slShape", "5"); set("slDens", "1.8"); const k0 = keep(); [["L", 5], ["W", 4], ["H", 2.5]].forEach(([k, x]) => set("slF_" + k, x)); W.off = val("slWt") === "" && /90\.000 MT/.test(document.getElementById("slResult").textContent);
    set("slWt", "100"); W.dens = val("slDens") === "2" && /Density = Weight \/ V= 100\.000 \/ 50\.000= 2 T\/M³/.test(document.getElementById("slResult").textContent) && /100\.000 MT/.test(document.getElementById("slResult").textContent); W.notKept = keep() === k0;
    set("slWt", "101.37"); document.getElementById("slAdd").click(); const x = last(); W.list = x.W === 101.37 && Math.abs(x.d - 2.0274) < 1e-9 && x.wk === 1; set("slF_H", "5"); W.again = val("slDens") === "1.0137"; set("slF_H", ""); W.none = val("slDens") === "" && document.getElementById("slAdd").disabled; set("slF_H", "2.5");
    set("slMat", "1"); W.mat = val("slDens") === "2.0274"; set("slWt", ""); W.back = val("slDens") === "2.26" && /113\.000 MT/.test(document.getElementById("slResult").textContent); set("slWt", "50"); set("slDens", "1.5"); W.typed = val("slWt") === "" && /75\.000 MT/.test(document.getElementById("slResult").textContent);
    set("slWt", "50"); document.getElementById("slClear").click(); W.clear = val("slWt") === "" && val("slDens") === "1.5"; set("slWt", "0"); W.zero = val("slDens") === "1.5"; set("slWt", "");
    // several lots: one page, a small known weight not rounded
    { const o = showPdfPreview; let pages = 0, s = ""; showPdfPreview = d => { pages = d.getNumberOfPages(); s = d.output(); }; [["L", .3], ["W", .3], ["H", .3]].forEach(([k, x]) => set("slF_" + k, x)); set("slWt", "0.05205"); document.getElementById("slAdd").click(); document.getElementById("slPdf").click(); W.four = pages === 2; { const all = localStorage.getItem("stockLotList"); localStorage.setItem("stockLotList", JSON.stringify(JSON.parse(all).filter(q => q.shape !== "6"))); document.getElementById("slPdf").click(); localStorage.setItem("stockLotList", all); } { const keepL = localStorage.getItem("stockLotList"), M = { 1: { A: 24, B: 12, a: 16, b: 5, h: 3.2 }, 2: { A: 18, B: 8, a: 11, h: 3 }, 3: { D: 12, C: null, h: 4 }, 4: { D1: 14, D2: 6, C1: null, C2: null, h: 3.5 }, 5: { L: 12, W: 5, H: 2.5 }, 6: { s: 2, rows: [[1, 1.4, 1.8, 1.2]] }, 7: { A: 11.63, B: 11.12, a: 11.63, b: 6.4, h: 2.3 } }, want = { 1: ["A = 24 m", "B = 12 m", "a = 16 m", "b = 5 m", "h = 3.2 m"], 2: ["a = 11 m"], 3: ["D = 12 m", "h = 4 m"], 4: ["D1 = 14 m", "D2 = 6 m"], 5: ["L = 12 m", "W = 5 m", "H = 2.5 m"], 6: ["h3 1.8", "s = 2 m"], 7: ["Wall", "a = 11.63 m", "b = 6.4 m", "h = 2.3 m"] }, s0 = s, p0 = pages; W.shapes = Object.keys(M).every(k => { const r = mzStockLot.calc(k, M[k]); localStorage.setItem("stockLotList", JSON.stringify([{ lot: "1", mat: "X", date: "2027-01-01", shape: k, meas: M[k], d: 2, V: r.V, W: r.V * 2, wk: 0, lines: r.lines, full: r.full }])); document.getElementById("slPdf").click(); return pages === 1 && want[k].every(z => s.includes("(" + z + ")")); }); localStorage.setItem("stockLotList", keepL); s = s0; pages = p0; } showPdfPreview = o; W.onePage = pages === 1; W.box = (s.match(/\(30 cm\)/g) || []).length === 3; { const c0 = { ...COMPANY }, c = document.createElement("canvas"), at = []; c.width = 80; c.height = 20; c.getContext("2d").fillRect(0, 0, 80, 20); const u = c.toDataURL("image/png"); Object.assign(COMPANY, { logo: u, lw: 80, lh: 20, gp: u, gpw: 80, gph: 20 }); const D = { addImage: (i, t, x) => at.push(Math.round(x)) }; coDrawIn(D, "gp", 42, 28, 130, 32); coDrawIn(D, "logo", 423, 28, 120, 32, true); W.logos = !reportLogoOn() || (at[0] === 42 && at[1] === 423) && !!document.getElementById("coGpBtn"); Object.assign(COMPANY, c0); } W.small = /0\.05205/.test(document.getElementById("slList").textContent) && /0\.05205/.test(document.getElementById("slResult").textContent) && val("slDens") === "1.9278"; }
    document.getElementById("slPdf").click(); await new Promise(r => setTimeout(r, 2000));
    return { v, ok, res, list, W, svg: !!document.querySelector("#slDiagram svg") };
  });
  if (!r.ok) fails.push("E: lot formulas " + JSON.stringify(r.v));
  if (!/226\.090 m³/.test(r.res) || !/404\.700 MT/.test(r.res) || !/\[2\.1\/6 × \(13×11\.22 \+ 9×8\.17/.test(r.res)) fails.push("E: lot screen " + r.res.slice(0, 300));
  if (Object.values(r.W).some(x => !x)) fails.push("E: known weight " + JSON.stringify(r.W));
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
  // 27-Dec-2026: saving to OneDrive tries again after "no internet" and 409, not after 401
  { const z = await p.evaluate(async () => { const f0 = window.fetch, W = mzMkt.PUT_WAIT, w0 = W.slice(), o = []; W.splice(0, 3, 1, 1, 1); for (const A of [["x", 409, 200], [401, 200], [409, 409, 409, 409, 200], ["x", "x", "x", "x"]]) { let n = 0; window.fetch = async () => { const a = A[n++]; if (a === "x") throw new TypeError("Failed to fetch"); return { ok: a === 200, status: a }; }; let e = "ok"; try { await mzMkt.drivePut("https://graph.microsoft.com/t", "t", "{}"); } catch (x) { e = x.message; } o.push(n + " " + e); } window.fetch = f0; W.splice(0, 3, ...w0); return o.join(); });
    if (z !== "3 ok,1 OneDrive HTTP 401,4 OneDrive HTTP 409,4 Failed to fetch") fails.push("H: saving again to OneDrive: " + z); }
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
