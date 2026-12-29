/* ===================== F&O (Market → F&O) =====================
   Option chain + OI / PCR / max pain, BUY CE / PE checklist, expiry-day gamma alert and option-selling setup for
   NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY and F&O stocks. The data comes from NSE on the phone itself (the Moltrix
   Android app opens NSE's own page in the background and asks its option-chain API; Yahoo gives the price candles),
   because NSE blocks cloud servers. Rules are mechanical and written in FNO_CFG. Not investment advice.
   Missing data stays missing (shown as NOT FOUND), never guessed.
   Screener: option calls only (BUY CE / BUY PE on F&O stocks and the 4 indices) with its own Log.
   22-Dec-2026: the Intraday share screeners (India / USA), their Log, ⭐ Intraday Pick and Moltrix Pulse were removed. ===== */
(function fnoModule() {
  const FNO_CFG = {
    TZ: "Asia/Kolkata",
    NSE_BASES: ["https://www.nseindia.in", "https://www.nseindia.com"],   // NSE moved to .in in Nov 2026; .com as spare
    INDICES: [
      { s: "NIFTY", y: "^NSEI" }, { s: "BANKNIFTY", y: "^NSEBANK" },
      { s: "FINNIFTY", y: "NIFTY_FIN_SERVICE.NS" }, { s: "MIDCPNIFTY", y: "NIFTY_MID_SELECT.NS" }
    ],
    POLL_SEL_S: 60, POLL_ALL_S: 180,              // seconds: chosen symbol / the index cards
    MARKET: ["09:15", "15:30"],
    SIG_WINDOW: ["09:30", "14:30"],               // new BUY CE / PE only in this time
    PCR_BULL: 1.0, PCR_BEAR: 0.8,                 // BUY CE needs PCR ≥ 1.0, BUY PE needs PCR ≤ 0.8
    ROOM_PCT: 0.3,                                // at least 0.3 % room to the biggest OI wall in the trade's direction
    NEAR_STEPS: 2,                                // ATM ± 2 strikes for the change-in-OI check
    SL_PCT: 25, T1_PCT: 25, T2_PCT: 50,           // premium stop-loss / targets (T1 = 1R, T2 = 2R)
    GAMMA_FROM: "11:00", GAMMA_WIN_MIN: 15, GAMMA_JUMP_PCT: 50, GAMMA_MIN_PREM: 2,
    SELL_VIX_MAX: 16, SELL_PCR: [0.8, 1.25], SELL_MIN_STEPS: 2, SELL_MAX_DTE: 7, SELL_HEDGE_STEPS: 3,
    CHAIN_ROWS: 8                                 // strikes shown each side of ATM
  };
  const $ = id => document.getElementById(id);
  // 25-Dec-2026 (user): 3.5 stars are drawn as three stars and a half one. No emoji is a half star: on the page it is a masked ⭐ (.hStar), in plain text (notification, bot) ⭐⭐⭐½
  const HS_ICON = '⭐⭐⭐<em class="hStar" role="img" aria-label="½">⭐</em>', hsName = t => `<em class="hsN">${HS_ICON}${t}</em>`;   // hsName: icon and words as one piece (the heads are flex boxes)
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const NF = "NOT FOUND";
  const mzErrAdd = (src, msg) => { try { if (window.mzErr) window.mzErr(src, msg); } catch (e) {} };
  const native = () => !!(window.MoltrixApp && typeof MoltrixApp.mkGet === "function" && typeof MoltrixApp.mkTake === "function");
  const nativeOld = () => !!(window.MoltrixApp && !native());

  // ---------- website relay (03-Dec-2026) ----------
  // NSE blocks cloud servers and browsers, so only the phone app can scan. After every scan (in the app or the 🔔 Background
  // scan) the phone saves the Screener's last results + its Log to the signed-in user's OneDrive (app folder, scr_relay.json);
  // the website (no MoltrixApp) shows them read-only: Screener + Log, no Option chain.
  const RELAY_URL = "https://graph.microsoft.com/v1.0/me/drive/special/approot:/scr_relay.json:/content";
  const RELAY_KEY = "scrRelayPacks", RELAY_EVERY = 120000;
  const relay = { data: null, at: 0, busy: false, err: "", timer: 0 };
  const relayMode = () => !window.MoltrixApp;
  let bgMsal = null;
  async function relayToken() {
    if (typeof msalInstance !== "undefined" && msalInstance) {   // the Moltrix page (phone app or website) - silent only, never a sign-in page
      if (typeof msalReady !== "undefined") { try { await msalReady; } catch (e) {} }
      const a = (typeof account !== "undefined" && account) || msalInstance.getAllAccounts()[0];
      if (!a) throw new Error("not signed in");
      try { return (await msalInstance.acquireTokenSilent({ scopes: typeof graphScopes !== "undefined" ? graphScopes : ["Files.ReadWrite", "User.Read"], account: a })).accessToken; }
      catch (e) { throw new Error("Microsoft sign-in needs renewing - reopen Moltrix"); }
    }
    // scr-bg.html (background scan): the app's own Microsoft sign-in, kept in this app's storage
    if (!window.msal) throw new Error("Microsoft sign-in library not loaded");
    if (!bgMsal) {
      bgMsal = new msal.PublicClientApplication({ auth: { clientId: "0602bf34-628d-4364-97a9-ae6f0f2327ce", authority: "https://login.microsoftonline.com/common", redirectUri: location.origin + "/" },
        cache: { cacheLocation: "localStorage" } });
      await bgMsal.initialize();
    }
    const accs = bgMsal.getAllAccounts(); let id = ""; try { id = localStorage.getItem("lastSignedInAccountId") || ""; } catch (e) {}
    const a = accs.find(x => x.homeAccountId === id) || accs[0];
    if (!a) throw new Error("not signed in to Moltrix on this phone");
    return (await bgMsal.acquireTokenSilent({ scopes: ["Files.ReadWrite", "User.Read"], account: a })).accessToken;
  }
  const relayPack = S => ({ at: S.at, nx: S.nx || null, universe: S.universe, src: S.src || "", total: S.total, err: S.err || "", nifty: S.nifty || null,
    list: S.list.filter(x => x.a && (x.a.go || x.a.signal === "WATCH")).map(x => ({ q: x.q, a: x.a, opt: x.opt || null, pick: x.pick || null, isPick: !!x.isPick, three: x.three || null, isThree: !!x.isThree })),
    idx: (S.idx || []).map(x => ({ q: x.q, a: x.a, opt: x.opt || null, pick: x.pick || null, isPick: !!x.isPick, exp: x.exp || "", err: x.err || "" })) });
  // 27-Dec-2026: saving to OneDrive waits and tries again (no internet for a moment, OneDrive busy, the app and the background scan saving at the same time = 409)
  const PUT_WAIT = [2000, 6000, 15000];
  async function drivePut(url, tok, body) {
    for (let i = 0; ; i++) {
      let r = null, e = null; try { r = await fetch(url, { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body }); } catch (x) { e = x; }
      if (r && r.ok) return; const again = !r || [408, 409, 412, 423, 429].includes(r.status) || r.status >= 500;
      if (!again || i >= PUT_WAIT.length) throw e || new Error("OneDrive HTTP " + r.status);
      await new Promise(q => setTimeout(q, PUT_WAIT[i]));
    }
  }
  async function relayPush() {
    if (!native()) return;
    let P = {}; try { P = JSON.parse(localStorage.getItem(RELAY_KEY) || "{}") || {}; } catch (e) { P = {}; }
    delete P.intra; delete P.us;   // Intraday removed (22-Dec-2026)
    { const S = SC.fno; if (S.at && S.at >= ((P.fno && P.fno.at) || 0)) P.fno = relayPack(S); }
    try { localStorage.setItem(RELAY_KEY, JSON.stringify(P)); } catch (e) {}
    // 25-Dec-2026 (user): ⭐ calls are not shown or sent any more (ag is always false); they stay in the Log as the first step of ⭐⭐⭐ and for the 📊 Study; ⭐⭐ calls (ds) are not made any more (same day, user: with the trailing SL they are not needed), old ones stay in the Log
    // ag = ⭐ Pick call, ag2 = ⭐⭐ call (23-Dec-2026): Moltrix Edge posts only those
    const withAg = L => L.map(e => Object.assign({}, e, { ag: false, ag2: false, ag3: !!e.ts, ag4: hsOn(e), ag5: !!e.nx }, e.bk ? { t1: tgt(e), t2: tgt(e), bk: undefined, bx: tgtR(e) } : null, e.b2 ? { l2: e.t2, l3: e.t2 } : null, e.nr && e.exp ? { exp: e.exp + " · " + nrText(e.nr) } : null));      // the number of the day stands behind the expiry: the bot only prints that text, so its script stays as it is
      // the one price to book at; bx = 2 / 3 (1:2 / 1:3), read by Moltrix Calls version 13 (version 12 took bk as 1:2 only)
    let sum = null; try { sum = JSON.parse(localStorage.getItem("callSumMeta") || "null"); } catch (e) {}
    let holidays = null; try { holidays = await nseHolidays(); } catch (e) {}
    const body = JSON.stringify({ v: 1, t: Date.now(), packs: P, logs: { fno: withAg(logLoad()) }, sum, holidays });
    const tok = await relayToken();
    await drivePut(RELAY_URL, tok, body);
  }
  // 18-Dec-2026: NSE trading holidays (NSE's own list, read on the phone once a week) - sent with the scan file, so the Moltrix
  // Orbit bot skips its daily Fundamentals message on market holidays. null = NOT FOUND (then only weekends are skipped).
  const HMON = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const hdISO = v => { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(v || "").trim()); return m && HMON[m[2].toLowerCase()] ? `${m[3]}-${HMON[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}` : null; };
  async function nseHolidays() {
    let C = null; try { C = JSON.parse(localStorage.getItem("nseHolidays") || "null"); } catch (e) {}
    if (C && C.list && Date.now() - C.at < 7 * 86400000) return C.list;
    if (!native()) return C ? C.list : null;
    const j = await nse("/api/holiday-master?type=trading");
    const out = new Set(), walk = (o, d) => {   // every "tradingDate" in NSE's answer (CM = equity market first)
      if (!o || typeof o !== "object" || d > 6) return;
      if (Array.isArray(o)) { o.forEach(x => walk(x, d + 1)); return; }
      for (const k in o) { if (/^tradingdate$/i.test(k)) { const v = hdISO(o[k]); if (v) out.add(v); } else walk(o[k], d + 1); }
    };
    walk(j && (j.CM || j), 0);
    if (!out.size) return C ? C.list : null;
    const list = [...out].sort();
    try { localStorage.setItem("nseHolidays", JSON.stringify({ at: Date.now(), list })); } catch (e) {}
    return list;
  }
  // 25-Dec-2026: a new or changed call that could not be sent (no internet for a moment) was only sent with the next change or scan - after 14:45 there is none.
  // Now it is remembered and tried again every minute by the live watch.
  const DUE = "fnoSendDue", dueNow = () => { try { return (localStorage.getItem(DUE) || "").startsWith(istDate()); } catch (e) { return false; } };
  async function sendCalls() { const id = istDate() + "|" + Math.random(); try { localStorage.setItem(DUE, id); } catch (e) {} await relayPush(); await botPing(); try { if (localStorage.getItem(DUE) === id) localStorage.removeItem(DUE); } catch (e) {} }
  let relayQ = 0;
  function relayQueue() {
    if (!native()) return;
    clearTimeout(relayQ);
    relayQ = setTimeout(() => relayPush().catch(e => mzErrAdd("Screener → website", String(e && e.message || e))), 2000);
  }
  async function relayLoad(force) {
    if (!relayMode()) return;
    clearTimeout(relay.timer);
    const again = () => { relay.timer = setTimeout(() => { if (state.open) relayLoad(true); }, RELAY_EVERY); };
    if (relay.busy) return;
    if (!force && relay.at && Date.now() - relay.at < RELAY_EVERY) { relayApply(); again(); return; }
    relay.busy = true; relay.err = ""; relayApply();
    try {
      const tok = await relayToken();
      const r = await fetch(RELAY_URL, { headers: { Authorization: "Bearer " + tok }, cache: "no-store" });
      if (r.status === 404) { relay.data = null; relay.err = "📱 Nothing from the phone yet"; }
      else if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
      else { relay.data = await r.json(); ((relay.data && relay.data.logs && relay.data.logs.fno) || []).forEach(e => { if (e.nr && e.exp) e.exp = String(e.exp).split(" · ")[0]; }); }      // the number of the day is shown on its own here
      relay.at = Date.now();
    } catch (e) { relay.err = "⚠️ " + String(e && e.message || e); }
    relay.busy = false; relayApply(); again();
  }
  function relayApply() {   // the phone's last results into the screeners, then draw what is open
    const P = (relay.data && relay.data.packs) || {};
    Object.assign(SC.fno, { at: 0, universe: 0, src: "", total: 0, err: "", nifty: null, nx: null, list: [], idx: [] }, P.fno || {}, { busy: false });
    if (state.open) renderAll();
  }
  function relayNote() {
    if (relay.busy) return "📱 Loading the phone's results…";
    if (relay.err && !relay.data) return relay.err;
    const t = relay.data && relay.data.t;
    return (t ? `📱 From the phone · saved ${istDate(new Date(t)) === istDate() ? "" : istDate(new Date(t)).split("-").reverse().join("-") + " "}${istHM(new Date(t))} IST` : "📱") + (relay.err ? " · " + relay.err : "");
  }

  // ---------- requests through the Android app ----------
  const pend = new Map(); let seq = 0;
  window.mzMkDone = id => {
    const cb = pend.get(id); if (!cb) return; pend.delete(id);
    let r; try { r = JSON.parse(MoltrixApp.mkTake(id) || "{}"); } catch (e) { r = { s: 0, t: String(e) }; }
    cb(r);
  };
  const callT = (ms, fn, ...a) => new Promise(res => {
    const id = "mk" + (++seq) + "_" + Date.now().toString(36);
    pend.set(id, res);
    try { MoltrixApp[fn](id, ...a); } catch (e) { pend.delete(id); res({ s: 0, t: String(e) }); return; }
    setTimeout(() => { if (pend.has(id)) { pend.delete(id); res({ s: 0, t: "timeout" }); } }, ms);
  });
  const call = (fn, ...a) => callT(32000, fn, ...a);
  window.mzNativeCall = call;   // also used by Moltrix Sheet (GOOGLEFINANCE, IMPORT…)
  const json = r => { try { return r && r.s === 200 ? JSON.parse(r.t) : null; } catch (e) { return null; } };
  let nseBase = (() => { try { return localStorage.getItem("fnoNseBase") || FNO_CFG.NSE_BASES[0]; } catch (e) { return FNO_CFG.NSE_BASES[0]; } })();
  // 27-Dec-2026 (user): Dhan first (js/dhan.js), what it cannot give or does not answer comes from NSE / Yahoo as before; the backtests' replay (clock) asks nobody else
  const nse = path => window.mzDhan && !clock ? mzDhan.route(path, nseOld) : nseOld(path.replace("&view=1", ""));
  async function yahoo(sym, interval, range) { const B = window.mzDhan && !clock ? await mzDhan.yahoo(sym, interval, range) : null; return B || yahooOld(sym, interval, range); }
  async function nseOld(path) {
    const bases = [nseBase, ...FNO_CFG.NSE_BASES.filter(b => b !== nseBase)];
    let last = null;
    for (const b of bases) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await call("mkGet", b + "/option-chain", path);
        const j = json(r);
        if (j) { if (b !== nseBase) { nseBase = b; try { localStorage.setItem("fnoNseBase", b); } catch (e) {} } return j; }
        last = r;
        if (!(r && (r.s === 401 || r.s === 403))) break;      // 401/403: the app opened NSE again - ask once more
        await new Promise(x => setTimeout(x, 2500));
      }
    }
    throw new Error("NSE: " + (last ? (last.s ? "HTTP " + last.s : last.t || "no answer") : "no answer"));
  }
  // the same NSE call, for a text answer (CSV reports); ok(t) says whether the text is the real file
  async function nseText(path, ok) {
    const bases = [nseBase, ...FNO_CFG.NSE_BASES.filter(b => b !== nseBase)];
    let last = null;
    for (const b of bases) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await call("mkGet", b + "/option-chain", path);
        if (r && r.s === 200 && typeof r.t === "string" && (!ok || ok(r.t))) return r.t;
        last = r;
        if (!(r && (r.s === 401 || r.s === 403))) break;
        await new Promise(x => setTimeout(x, 2500));
      }
    }
    throw new Error("NSE: " + (last ? (last.s ? "HTTP " + last.s : last.t || "no answer") : "no answer"));
  }
  async function yahooOld(sym, interval, range) {
    const r = await call("httpGet", "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(sym) + "?interval=" + (interval || "5m") + "&range=" + (range || "5d"));
    const j = json(r), res = j && j.chart && j.chart.result && j.chart.result[0];
    if (!res || !res.timestamp) return null;
    const q = (res.indicators && res.indicators.quote && res.indicators.quote[0]) || {};
    const bars = res.timestamp.map((t, i) => ({ t, o: q.open && q.open[i], h: q.high && q.high[i], l: q.low && q.low[i], c: q.close && q.close[i], v: q.volume && q.volume[i] }))
      .filter(b => b.c != null && b.h != null && b.l != null);
    return bars.length ? bars : null;
  }

  // ---------- time (IST) ----------
  const istParts = d => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: FNO_CFG.TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
    .formatToParts(d || new Date()).map(p => [p.type, p.value]));
  const istHM = d => { const p = istParts(d); return `${p.hour === "24" ? "00" : p.hour}:${p.minute}`; };
  const istDate = d => { const p = istParts(d); return `${p.year}-${p.month}-${p.day}`; };
  const marketOpen = () => { const p = istParts(); if (p.weekday === "Sat" || p.weekday === "Sun") return false; const hm = istHM(); return hm >= FNO_CFG.MARKET[0] && hm <= FNO_CFG.MARKET[1]; };
  const MON = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
  const expISO = e => {
    const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(e || "").trim()); if (!m) return "";
    const mm = MON[m[2][0].toUpperCase() + m[2].slice(1).toLowerCase()];
    return mm ? `${m[3]}-${mm}-${m[1].padStart(2, "0")}` : "";
  };
  const dte = e => { const iso = expISO(e); if (!iso) return null; return Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(istDate() + "T00:00:00Z")) / 86400000); };

  // ---------- maths ----------
  const num = v => (v === null || v === undefined || v === "" || v === "-" || !isFinite(+v)) ? null : +v;
  // ---------- option Greeks (18-Dec-2026) ----------
  // Black-Scholes on NSE's own IV of that strike, no dividend, expiry at 15:30 IST of the expiry date.
  // RISK_FREE = RBI policy repo rate 6.00 % (MPC decision of 04-Dec-2026) - change it here when the RBI changes the rate.
  const RISK_FREE = 0.06;
  const nPdf = x => 0.3989422804014327 * Math.exp(-x * x / 2);
  const nCdf = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), p = nPdf(x) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x >= 0 ? 1 - p : p; };
  function greeks(type, S, K, exp, ivPct) {
    const iso = expISO(exp); if (!iso || !(S > 0) || !(K > 0) || !(ivPct > 0)) return null;
    const T = (Date.parse(iso + "T10:00:00Z") - nowMs()) / (365 * 86400000);   // 15:30 IST = 10:00 UTC
    if (!(T > 0)) return null;
    const v = ivPct / 100, sq = Math.sqrt(T), d1 = (Math.log(S / K) + (RISK_FREE + v * v / 2) * T) / (v * sq), d2 = d1 - v * sq, disc = K * Math.exp(-RISK_FREE * T), ce = type === "CE";
    return { delta: ce ? nCdf(d1) : nCdf(d1) - 1, gamma: nPdf(d1) / (S * v * sq), vega: S * nPdf(d1) * sq / 100,
      theta: (-S * nPdf(d1) * v / (2 * sq) + (ce ? -RISK_FREE * disc * nCdf(d2) : RISK_FREE * disc * nCdf(-d2))) / 365 };   // ₹ per calendar day
  }
  const tick = v => Math.round(v * 20) / 20;
  const ema = (arr, n) => { const k = 2 / (n + 1); let e = null; return arr.map(x => (e = e === null ? x : x * k + e * (1 - k))); };
  function parseChain(j, wantExp) {
    const rec = (j && (j.records || j)) || {};
    let data = Array.isArray(rec.data) ? rec.data : (j && j.filtered && Array.isArray(j.filtered.data) ? j.filtered.data : []);
    if (wantExp) { const f = data.filter(d => (d.expiryDate || (d.CE || d.PE || {}).expiryDate) === wantExp); if (f.length) data = f; }
    const rows = data.map(d => ({ k: num(d.strikePrice), ce: d.CE || null, pe: d.PE || null })).filter(r => r.k !== null).sort((a, b) => a.k - b.k);
    let spot = num(rec.underlyingValue);
    if (spot === null) for (const r of rows) { const v = num((r.ce && r.ce.underlyingValue) || (r.pe && r.pe.underlyingValue)); if (v !== null) { spot = v; break; } }
    const exp = wantExp || (rows[0] && ((rows[0].ce || rows[0].pe || {}).expiryDate)) || "";
    return { rows, spot, ts: rec.timestamp || "", exp };
  }
  const oi = o => (o && num(o.openInterest)) || 0, doi = o => (o && num(o.changeinOpenInterest)) || 0, ltp = o => o ? num(o.lastPrice) : null;
  // 25-Dec-2026: NSE's option-chain-v3 calls the best bid / ask buyPrice1 / sellPrice1 (the older names were read till now, so the bid-ask check never ran).
  // bid, ask = null when there is none; dead = why the last price cannot be traded: nobody traded the option today (the price is of an earlier day), no
  // buyer or seller, or the last trade is far (3 %) outside today's bid and ask. No quote fields at all in NSE's answer = not judged ("").
  function quoteOf(leg) {
    if (!leg) return { bid: null, ask: null, dead: "" };
    const f = (...k) => { for (const x of k) { const v = num(leg[x]); if (v !== null) return v; } return null; }, b = f("buyPrice1", "bidprice", "bidPrice"), a = f("sellPrice1", "askPrice", "askprice"), p = ltp(leg), vol = num(leg.totalTradedVolume), ok = b > 0 && a >= b;
    return { bid: b > 0 ? b : null, ask: a > 0 ? a : null, dead: b === null && a === null ? "" : vol === 0 ? "not traded today" : !ok ? "no buyer or seller" : p < b * 0.97 || p > a * 1.03 ? "last trade is old" : "" };
  }
  function analyse(ch) {
    const R = ch.rows; if (!R.length || ch.spot === null) return null;
    const diffs = []; for (let i = 1; i < R.length; i++) diffs.push(R[i].k - R[i - 1].k);
    diffs.sort((a, b) => a - b); const step = diffs.length ? diffs[Math.floor(diffs.length / 2)] : null;
    let atmI = 0; R.forEach((r, i) => { if (Math.abs(r.k - ch.spot) < Math.abs(R[atmI].k - ch.spot)) atmI = i; });
    const ceOI = R.reduce((s, r) => s + oi(r.ce), 0), peOI = R.reduce((s, r) => s + oi(r.pe), 0);
    const ceD = R.reduce((s, r) => s + doi(r.ce), 0), peD = R.reduce((s, r) => s + doi(r.pe), 0);
    let mp = null, mpPain = Infinity;
    for (const S of R) { let p = 0; for (const r of R) p += oi(r.ce) * Math.max(0, S.k - r.k) + oi(r.pe) * Math.max(0, r.k - S.k); if (p < mpPain) { mpPain = p; mp = S.k; } }
    const maxBy = f => R.reduce((b, r) => (f(r) > f(b) ? r : b), R[0]);
    // resistance = biggest CE OI ABOVE the price, support = biggest PE OI BELOW it (a wall the price has already crossed is not one)
    const up = R.filter(r => r.k > ch.spot), dn = R.filter(r => r.k < ch.spot);
    const maxIn = (L, f) => L.length ? L.reduce((b, r) => (f(r) > f(b) ? r : b), L[0]) : null;
    const res = maxIn(up, r => oi(r.ce)) || maxBy(r => oi(r.ce)), sup = maxIn(dn, r => oi(r.pe)) || maxBy(r => oi(r.pe));
    const near = R.slice(Math.max(0, atmI - FNO_CFG.NEAR_STEPS), atmI + FNO_CFG.NEAR_STEPS + 1);
    return { step, atmI, atm: R[atmI].k, ceOI, peOI, ceD, peD, pcr: ceOI ? peOI / ceOI : null, pcrD: ceD > 0 && peD > 0 ? peD / ceD : null, maxPain: mp,
      res: oi(res.ce) ? res.k : null, sup: oi(sup.pe) ? sup.k : null, nearCeD: near.reduce((s, r) => s + doi(r.ce), 0), nearPeD: near.reduce((s, r) => s + doi(r.pe), 0) };
  }
  function trendOf(bars, isIndex) {
    if (!bars || bars.length < 25) return null;
    const c = bars.map(b => b.c), L = c.length - 1, e9 = ema(c, 9)[L], e21 = ema(c, 21)[L];
    const day = istDate(new Date(bars[L].t * 1000)), today = bars.filter(b => istDate(new Date(b.t * 1000)) === day);
    let vwap = null;
    if (!isIndex) { let pv = 0, vv = 0; today.forEach(b => { if (b.v) { pv += (b.h + b.l + b.c) / 3 * b.v; vv += b.v; } }); vwap = vv ? pv / vv : null; }
    const mom = L >= 3 ? c[L] - c[L - 3] : null;
    return { last: c[L], e9, e21, vwap, mom, at: istHM(new Date((bars[L].t + 300) * 1000)), day };
  }
  function signal(ch, a, tr) {
    const hm = istHM(), inWin = marketOpen() && hm >= FNO_CFG.SIG_WINDOW[0] && hm <= FNO_CFG.SIG_WINDOW[1];
    const mk = side => {
      const up = side === 1, chk = [];
      const add = (name, ok, txt) => chk.push({ name, ok, txt });
      add("Trend (5-min EMA 9 / 21)", tr ? (up ? tr.last > tr.e21 && tr.e9 > tr.e21 : tr.last < tr.e21 && tr.e9 < tr.e21) : null,
        tr ? `${tr.last.toFixed(2)} · EMA9 ${tr.e9.toFixed(1)} / EMA21 ${tr.e21.toFixed(1)}` : NF);
      if (tr && tr.vwap !== null) add("VWAP", up ? tr.last > tr.vwap : tr.last < tr.vwap, "VWAP " + tr.vwap.toFixed(2));
      else add("Last 15 min", tr && tr.mom !== null ? (up ? tr.mom > 0 : tr.mom < 0) : null, tr && tr.mom !== null ? (tr.mom >= 0 ? "+" : "") + tr.mom.toFixed(2) : NF);
      add(`PCR ${up ? "≥ " + FNO_CFG.PCR_BULL : "≤ " + FNO_CFG.PCR_BEAR}`, a.pcr === null ? null : up ? a.pcr >= FNO_CFG.PCR_BULL : a.pcr <= FNO_CFG.PCR_BEAR, a.pcr === null ? NF : a.pcr.toFixed(2));
      add(`ATM ± ${FNO_CFG.NEAR_STEPS}: ${up ? "put" : "call"} writing more`, up ? a.nearPeD > a.nearCeD : a.nearCeD > a.nearPeD, `ΔOI CE ${fmtN(a.nearCeD)} · PE ${fmtN(a.nearPeD)}`);
      const wall = up ? a.res : a.sup, room = wall === null ? null : (up ? (wall - ch.spot) : (ch.spot - wall)) / ch.spot * 100;
      add(`Room to ${up ? "resistance" : "support"} ≥ ${FNO_CFG.ROOM_PCT} %`, room === null ? null : room >= FNO_CFG.ROOM_PCT, wall === null ? NF : `${wall} (${room.toFixed(2)} %)`);
      add(`Time ${FNO_CFG.SIG_WINDOW[0]}–${FNO_CFG.SIG_WINDOW[1]}`, inWin, hm);
      const pass = chk.filter(x => x.ok === true).length;
      return { side, chk, pass, all: chk.every(x => x.ok === true) };
    };
    const ce = mk(1), pe = mk(-1);
    const best = ce.pass >= pe.pass ? ce : pe;
    const row = ch.rows[a.atmI], leg = best.side === 1 ? row.ce : row.pe, p = ltp(leg);
    const out = { ce, pe, best, strike: row.k, type: best.side === 1 ? "CE" : "PE", prem: p };
    out.signal = best.all ? (best.side === 1 ? "BUY CE" : "BUY PE") : best.pass >= best.chk.length - 2 ? (best.side === 1 ? "WATCH (CE)" : "WATCH (PE)") : "NO TRADE";
    if (best.all && p) Object.assign(out, { sl: tick(p * (1 - FNO_CFG.SL_PCT / 100)), t1: tick(p * (1 + FNO_CFG.T1_PCT / 100)), t2: tick(p * (1 + FNO_CFG.T2_PCT / 100)) });
    return out;
  }
  function sellSetup(ch, a, vix) {
    const R = ch.rows, st = a.step || 0;
    const above = R.filter(r => r.k > ch.spot && oi(r.ce)), below = R.filter(r => r.k < ch.spot && oi(r.pe));
    if (!above.length || !below.length) return null;
    const sc = above.reduce((b, r) => (oi(r.ce) > oi(b.ce) ? r : b), above[0]), sp = below.reduce((b, r) => (oi(r.pe) > oi(b.pe) ? r : b), below[0]);
    const find = k => R.find(r => r.k === k);
    const hc = find(sc.k + FNO_CFG.SELL_HEDGE_STEPS * st), hp = find(sp.k - FNO_CFG.SELL_HEDGE_STEPS * st);
    const cP = ltp(sc.ce), pP = ltp(sp.pe), hcP = hc ? ltp(hc.ce) : null, hpP = hp ? ltp(hp.pe) : null;
    const credit = cP !== null && pP !== null ? cP + pP : null;
    const condor = credit !== null && hcP !== null && hpP !== null ? credit - hcP - hpP : null;
    const d = dte(ch.exp), chk = [];
    const add = (name, ok, txt) => chk.push({ name, ok, txt });
    add(`India VIX ≤ ${FNO_CFG.SELL_VIX_MAX}`, vix === null ? null : vix <= FNO_CFG.SELL_VIX_MAX, vix === null ? NF : vix.toFixed(2));
    add(`PCR ${FNO_CFG.SELL_PCR[0]}–${FNO_CFG.SELL_PCR[1]}`, a.pcr === null ? null : a.pcr >= FNO_CFG.SELL_PCR[0] && a.pcr <= FNO_CFG.SELL_PCR[1], a.pcr === null ? NF : a.pcr.toFixed(2));
    add(`Short strikes ≥ ${FNO_CFG.SELL_MIN_STEPS} strikes away`, st ? sc.k - ch.spot >= FNO_CFG.SELL_MIN_STEPS * st && ch.spot - sp.k >= FNO_CFG.SELL_MIN_STEPS * st : null, `${sp.k} PE · ${sc.k} CE`);
    add(`Days to expiry ≤ ${FNO_CFG.SELL_MAX_DTE}`, d === null ? null : d <= FNO_CFG.SELL_MAX_DTE, d === null ? NF : String(d));
    return { sc: sc.k, sp: sp.k, cP, pP, credit, hc: hc ? hc.k : null, hp: hp ? hp.k : null, hcP, hpP, condor,
      beUp: credit !== null ? sc.k + credit : null, beDn: credit !== null ? sp.k - credit : null,
      maxLoss: condor !== null && st ? FNO_CFG.SELL_HEDGE_STEPS * st - condor : null, chk, ok: chk.every(x => x.ok === true) };
  }
  // expiry-day gamma: premiums of ATM ± 2 kept for 15 minutes (only while this screen is open)
  const gHist = new Map();   // symbol|exp -> [{t, p:{"25600CE": 12.3, ...}}]
  const gSent = new Map();
  function gamma(sym, ch, a) {
    const isExp = expISO(ch.exp) === istDate();
    if (!isExp) return { isExp, next: ch.exp };
    const key = sym + "|" + ch.exp, now = Date.now(), H = gHist.get(key) || [];
    const p = {}; ch.rows.slice(Math.max(0, a.atmI - 2), a.atmI + 3).forEach(r => { const c = ltp(r.ce), q = ltp(r.pe); if (c !== null) p[r.k + " CE"] = c; if (q !== null) p[r.k + " PE"] = q; });
    H.push({ t: now, p }); while (H.length && now - H[0].t > FNO_CFG.GAMMA_WIN_MIN * 60000) H.shift(); gHist.set(key, H);
    const hits = [];
    if (istHM() >= FNO_CFG.GAMMA_FROM && marketOpen()) for (const k in p) {
      const lows = H.map(h => h.p[k]).filter(v => v != null), lo = Math.min(...lows);
      if (lows.length >= 2 && p[k] >= FNO_CFG.GAMMA_MIN_PREM && lo > 0 && (p[k] / lo - 1) * 100 >= FNO_CFG.GAMMA_JUMP_PCT) hits.push({ k, from: lo, now: p[k], pct: (p[k] / lo - 1) * 100 });
    }
    hits.forEach(h => {
      const id = key + "|" + h.k; if (now - (gSent.get(id) || 0) < FNO_CFG.GAMMA_WIN_MIN * 60000) return; gSent.set(id, now);
      try { if (window.MoltrixApp && MoltrixApp.notify) MoltrixApp.notify(`⚡ ${sym} ${h.k} +${h.pct.toFixed(0)} %`, `${h.from.toFixed(2)} → ${h.now.toFixed(2)} in ≤ ${FNO_CFG.GAMMA_WIN_MIN} min (expiry today)`); } catch (e) {}
    });
    return { isExp, hits, samples: H.length, from: FNO_CFG.GAMMA_FROM };
  }

  // ---------- data per symbol ----------
  const state = { sel: "NIFTY", exp: {}, data: {}, vix: null, vixAt: 0, busy: false, timer: 0, allAt: 0, open: false, err: "",
    tab: (() => { try { const t = localStorage.getItem("fnoTab"); return t === "scr" || t === "log" ? t : "chain"; } catch (e) { return "chain"; } })() };
  // 26-Dec-2026 (user): F&O = the shares and Nifty 50; every other index is gone (no scan, no calls, no cards). Their code stays (window.__allShares switches them on for the tests)
  const ONE = !window.__allShares, IDXS = () => ONE ? FNO_CFG.INDICES.filter(x => x.s === "NIFTY") : FNO_CFG.INDICES;
  const isIndex = s => FNO_CFG.INDICES.some(x => x.s === s);
  const ySym = s => (FNO_CFG.INDICES.find(x => x.s === s) || {}).y || (s + ".NS");
  async function load(sym, withTrend) {
    const type = isIndex(sym) ? "Indices" : "Equity";
    // 29-Dec-2026 (user: make this page fast): the expiry dates are kept (7 days at most, read new behind it once a day), the candles are read beside the chain and the page is
    // drawn as soon as the chain is there. Signal and Log wait for the candles as before
    const today = istDate(), ask = async () => { const ci = await nse("/api/option-chain-contract-info?symbol=" + encodeURIComponent(sym)), L = (ci && ci.expiryDates) || []; if (L.length) expKeep(sym, L); return L; };
    const kept = expKept(sym); let exps = (state.data[sym] && !state.data[sym].old && state.data[sym].exps) || (kept && kept.l) || null;
    if (exps && !exps.some(e => expISO(e) >= today)) exps = null; if (!exps) { exps = await ask(); if (!exps.length) throw new Error(sym + ": no expiry dates from NSE"); } else if (kept && kept.d !== today && expAsk[sym] !== today) { expAsk[sym] = today; ask().then(L => { const d = state.data[sym]; if (d && L.length) { d.exps = L.filter(e => !expISO(e) || expISO(e) >= istDate()); if (state.sel === sym) renderAll(); } }).catch(() => {}); }
    exps = exps.filter(e => !expISO(e) || expISO(e) >= today); const T = withTrend ? yahoo(ySym(sym)).then(b => trendOf(b, isIndex(sym))).catch(() => null) : null;
    const exp = state.exp[sym] && exps.includes(state.exp[sym]) ? state.exp[sym] : exps[0];
    const j = await nse(`/api/option-chain-v3?type=${type}&symbol=${encodeURIComponent(sym)}&expiry=${encodeURIComponent(exp)}&view=1`);
    const ch = parseChain(j, exp), a = analyse(ch);
    if (!a) throw new Error(sym + ": empty option chain"); ch.src = j.src || "NSE";
    const d = { sym, exps, exp, ch, a, at: Date.now(), tr: (state.data[sym] || {}).tr || null };
    if (T) { let in_ = 0; T.then(() => { in_ = 1; }); await Promise.resolve(); if (!in_) { d.sig = signal(ch, a, d.tr); d.g = (state.data[sym] || {}).g; state.data[sym] = d; if (state.sel === sym) { state.got = 1; renderAll(); } } d.tr = await T; }
    d.sig = signal(ch, a, d.tr);
    logWatchOptions(sym, ch);
    // 29-Dec-2026 (user): the chain page gives no BUY CE / BUY PE any more (an old 6-point checklist, not the tested strategy: no expiry rule, SL up to 25 %) and puts nothing in the Log
    if (!ONE && d.sig.sl && /^BUY (CE|PE)$/.test(d.sig.signal)) logAdd({ kind: "opt", src: "chain", sym, exp, strike: d.sig.strike, type: d.sig.type, t: Math.floor(Date.now() / 1000), entry: d.sig.prem, sl: d.sig.sl, t1: d.sig.t1, t2: d.sig.t2,
      score: d.sig.best.pass, of: d.sig.best.chk.length, ck: ckOf(d.sig.best.chk), pcr: d.a.pcr, dte: dte(exp) });
    state.data[sym] = d; chainKeep(d);
    return d;
  }
  const EXPS = "fnoExps1", CHK = "fnoChain1", expAsk = {};
  function expKept(sym) { try { const x = (JSON.parse(localStorage.getItem(EXPS) || "{}") || {})[sym], n = x ? (Date.parse(istDate()) - Date.parse(x.d)) / 864e5 : 99; return x && n >= 0 && n <= 7 && x.l.length ? x : null; } catch (e) { return null; } }
  function expKeep(sym, l) { try { const o = JSON.parse(localStorage.getItem(EXPS) || "{}") || {}; o[sym] = { d: istDate(), l }; const k = Object.keys(o); if (k.length > 60) k.sort((a, b) => o[a].d < o[b].d ? -1 : 1).slice(0, k.length - 60).forEach(x => { delete o[x]; }); localStorage.setItem(EXPS, JSON.stringify(o)); } catch (e) {} }
  // the last chain of the page (Nifty and the last share looked at), shown at once with its own time while the new one is read; never used for a call, the Log or a price check
  function chainKeep(d) { try { const o = JSON.parse(localStorage.getItem(CHK) || "{}") || {}, L = ["strikePrice", "lastPrice", "openInterest", "changeinOpenInterest", "impliedVolatility"], leg = x => x ? Object.fromEntries(L.map(k => [k, x[k]])) : null; o[isIndex(d.sym) ? "i" : "s"] = { sym: d.sym, exps: d.exps, exp: d.exp, at: d.at, tr: d.tr, vix: state.vix, ch: { spot: d.ch.spot, ts: d.ch.ts, exp: d.ch.exp, src: d.ch.src, rows: d.ch.rows.map(r => ({ k: r.k, ce: leg(r.ce), pe: leg(r.pe) })) } }; localStorage.setItem(CHK, JSON.stringify(o)); } catch (e) {} }
  function chainLast(sym) { if (state.data[sym] || relayMode()) return; try { const x = (JSON.parse(localStorage.getItem(CHK) || "{}") || {})[isIndex(sym) ? "i" : "s"]; if (!x || x.sym !== sym || !(x.at <= Date.now()) || Date.now() - x.at > 4 * 864e5 || !(expISO(x.exp) >= istDate())) return; const a = analyse(x.ch); if (!a) return; state.data[sym] = { sym, exps: x.exps, exp: x.exp, ch: x.ch, a, at: x.at, tr: x.tr, sig: signal(x.ch, a, x.tr), old: 1 }; if (state.vix === null && x.vix != null) state.vix = x.vix; } catch (e) {} }
  async function loadVix() {
    if (Date.now() - state.vixAt < 5 * 60000 && state.vix !== null) return;
    try { const j = await nse("/api/allIndices"); const v = (j && j.data || []).find(x => /INDIA VIX/i.test(x.index || x.indexSymbol || "")); state.vix = v ? num(v.last) : null; state.vixAt = Date.now(); } catch (e) {}
  }
  async function refresh(all) {
    if (state.busy || !native()) return;
    state.busy = true; state.err = ""; state.got = 0; state.t0 = Date.now(); chainLast(state.sel); renderAll(); const tk = setInterval(() => { if (state.busy) renderStatus(chainStat()); }, 1000);
    try {
      const V = loadVix().then(() => { if (state.got && state.tab === "chain") renderAll(); });
      try { const d = await load(state.sel, true); state.got = 1; d.g = gamma(state.sel, d.ch, d.a); } catch (e) { state.err = e.message || String(e); mzErrAdd("F&O " + state.sel, state.err); }
      renderAll();
      if (all || Date.now() - state.allAt > FNO_CFG.POLL_ALL_S * 1000) {
        for (const x of IDXS()) if (x.s !== state.sel) { try { await load(x.s, true); } catch (e) {} renderCards(); }
        state.allAt = Date.now();
      }
      await V;
    } finally { clearInterval(tk); state.busy = false; renderAll(); schedule(); widgetPush(); }
  }
  const chainStat = () => { const d = state.data[state.sel], hm = d ? `${d.old && istDate(new Date(d.at)) !== istDate() ? istDate(new Date(d.at)).split("-").reverse().join("-") + " " : ""}${istHM(new Date(d.at))}` : ""; return state.got && d ? `${d.sym} · ${d.ch.ts || hm}` : `${d ? `Last: ${hm} · ` : ""}Loading… ${Math.max(0, Math.round((Date.now() - state.t0) / 1000))} s`; };
  function schedule() {
    clearTimeout(state.timer);
    if (!state.open || !marketOpen() || state.tab !== "chain") return;
    state.timer = setTimeout(() => {
      const r = $("fnoRoot");
      if (!r || r.offsetParent === null) { state.open = false; return; }   // F&O screen left (another tab / section)
      if (document.visibilityState === "visible") refresh(false); else schedule();
    }, FNO_CFG.POLL_SEL_S * 1000);
  }

  // ---------- screen ----------
  const fmtN = v => { if (v === null || v === undefined || !isFinite(v)) return NF; const a = Math.abs(v); return (v < 0 ? "−" : "") + (a >= 1e7 ? (a / 1e7).toFixed(2) + " Cr" : a >= 1e5 ? (a / 1e5).toFixed(2) + " L" : a >= 1e3 ? (a / 1e3).toFixed(1) + " K" : String(Math.round(a))); };
  const f2 = v => v === null || v === undefined || !isFinite(v) ? NF : (+v).toFixed(2);
  const mark = ok => ok === true ? '<b class="fOk">✓</b>' : ok === false ? '<b class="fNo">✗</b>' : '<b class="fNa">?</b>';
  const sigCls = s => /^BUY CE/.test(s) ? "fBuy" : /^BUY PE/.test(s) ? "fSell" : /WATCH/.test(s) ? "fWatch" : "fNone";
  function ensureRoot() {
    let r = $("fnoRoot"); if (r) return r;
    const wrap = document.querySelector("#marketSubContent .mdWrap"); if (!wrap) return null;
    r = document.createElement("div"); r.id = "fnoRoot"; r.className = "fnoRoot hidden";
    wrap.parentNode.insertBefore(r, wrap.nextSibling);
    r.addEventListener("click", e => {
      const tab = e.target.closest("[data-ftab]");
      const lt = e.target.closest("[data-log]");
      if (lt) { LV.page = lt.dataset.log; renderLog(); if (r.getBoundingClientRect().top < 0) r.scrollIntoView({ block: "start" }); return; }
      if (tab) { state.tab = tab.dataset.ftab; LV.page = ""; try { localStorage.setItem("fnoTab", state.tab); } catch (x) {} renderAll();
        if (relayMode()) { relayLoad(false); return; }
        clearTimeout(SC.fno.timer);
        if (state.tab === "scr") scrOpen(SC.fno);
        else if (state.tab === "log") logUpdate(); else refresh(false); return; }
      if (actClick(e)) return;
      if (e.target.closest("#gwTgl")) { gwToggle(); return; }
      const row = !relayMode() && e.target.closest("[data-scrsym]");
      if (row) { state.sel = row.dataset.scrsym; state.tab = "chain"; renderAll(); refresh(false); window.scrollTo({ top: 0, behavior: "instant" }); return; }
      const chip = e.target.closest("[data-fsym]"); if (chip) { state.sel = chip.dataset.fsym; renderAll(); refresh(false); return; }
      if (e.target.id === "fnoStkGo") { const v = ($("fnoStk").value || "").trim().toUpperCase().replace(/[^A-Z0-9&-]/g, ""); if (v) { state.sel = v; renderAll(); refresh(false); } }
    });
    r.addEventListener("change", e => { if (e.target.id === "fnoExp") { state.exp[state.sel] = e.target.value; refresh(false); } });
    r.addEventListener("keydown", e => { if (e.target.id === "fnoStk" && e.key === "Enter") { e.preventDefault(); $("fnoStkGo").click(); } });
    return r;
  }
  function renderStatus(t) { const s = $("fnoStatus"); if (s) s.textContent = t; }
  // Nifty's card and the widget: today's open call of the strategy, else no call
  const idxSig = d => { if (!ONE) return d.sig.signal; const e = logLoad().filter(e => e.nx && e.day === istDate() && !e.final).pop(); return e ? "BUY " + e.type : "NO CALL"; };
  function renderCards() {
    const box = $("fnoCards"); if (!box) return;
    box.innerHTML = IDXS().map(x => {
      const d = state.data[x.s];
      return `<button type="button" class="fCard${state.sel === x.s ? " on" : ""}" data-fsym="${x.s}"${d && d.old ? ' style="opacity:.6"' : ""}><b>${x.s}</b>
        <span class="fSpot">${d ? d.ch.spot.toFixed(2) : "…"}</span>
        <span>PCR ${d && d.a.pcr !== null ? d.a.pcr.toFixed(2) : "…"}</span>
        <span class="fExp">${d ? "Exp " + esc(d.exp.replace(/-\d{4}$/, "")) + (dte(d.exp) !== null ? " · " + (dte(d.exp) === 0 ? "today" : dte(d.exp) + "d") : "") : ""}</span>
        <i class="${d ? sigCls(idxSig(d)) : "fNone"}">${d ? esc(idxSig(d)) : "…"}</i></button>`;
    }).join("");
  }
  function renderAll() {
    const r = ensureRoot(); if (!r) return;
    if (nativeOld()) { r.innerHTML = `<div class="fnoMsg">📲 Update the Moltrix app: ☰ → Download Android App</div>`; return; }
    if (relayMode()) {   // website: the phone's Screener + Log (the Option chain needs the phone)
      if (state.tab === "chain") state.tab = "scr";
      if (r.dataset.built !== "relay") {
        r.dataset.built = "relay";
        r.innerHTML = `<div class="fTabs"><button type="button" data-ftab="scr">🔎 Screener</button><button type="button" data-ftab="log">📒 Log</button></div>
          <div class="fnoMsg relayNote" data-k="relay"></div><div id="fnoScrView" class="hidden"></div><div id="fnoLogView" class="hidden"></div>`;
        SC.fno.view = $("fnoScrView"); LV.view = $("fnoLogView");
      }
      r.querySelector('[data-k="relay"]').textContent = relayNote();
      r.querySelectorAll("[data-ftab]").forEach(b => b.classList.toggle("on", b.dataset.ftab === state.tab));
      $("fnoScrView").classList.toggle("hidden", state.tab !== "scr");
      $("fnoLogView").classList.toggle("hidden", state.tab !== "log");
      if (state.tab === "scr") renderScr(SC.fno); else renderLog();
      return;
    }
    if (!r.dataset.built) {
      r.dataset.built = "1";
      r.innerHTML = `<div class="fTabs"><button type="button" data-ftab="chain">📋 Option chain</button><button type="button" data-ftab="scr">🔎 Screener</button><button type="button" data-ftab="log">📒 Log</button></div>
        <div id="fnoLogView" class="hidden"></div>
        <div id="fnoScrView" class="hidden"></div><div id="fnoChainView"><div class="fCards" id="fnoCards"></div>
        <div class="fBar"><input id="fnoStk" class="fStk" placeholder="F&amp;O stock e.g. RELIANCE" autocomplete="off" spellcheck="false"><button type="button" id="fnoStkGo">Go</button>
          <select id="fnoExp" aria-label="Expiry"></select></div>
        <div class="fStatus"><span id="fnoStatus"></span><span class="mzInfoNote fRules" data-info-for=".fStatus">${esc(rulesText())}</span></div>
        <div id="fnoBody"></div></div>`;
      if (window.mzInfoAttach) window.mzInfoAttach(r);
      SC.fno.view = $("fnoScrView"); LV.view = $("fnoLogView");
    }
    r.querySelectorAll("[data-ftab]").forEach(b => b.classList.toggle("on", b.dataset.ftab === state.tab));
    $("fnoChainView").classList.toggle("hidden", state.tab !== "chain");
    $("fnoScrView").classList.toggle("hidden", state.tab !== "scr");
    $("fnoLogView").classList.toggle("hidden", state.tab !== "log");
    if (state.tab === "scr") { renderScr(SC.fno); return; }
    if (state.tab === "log") { renderLog(); return; }
    renderCards();
    const d = state.data[state.sel], body = $("fnoBody");
    const sel = $("fnoExp");
    if (d) { sel.innerHTML = d.exps.map(e => `<option${e === d.exp ? " selected" : ""}>${esc(e)}</option>`).join(""); sel.classList.remove("hidden"); } else sel.classList.add("hidden");
    const age = d ? Math.round((Date.now() - d.at) / 60000) : null;
    body.style.opacity = d && d.old ? ".6" : ""; renderStatus(state.busy ? chainStat() : state.err ? "⚠️ " + state.err : d ? `${d.sym} · ${d.ch.ts || istHM(new Date(d.at))}${age ? age > 720 ? " · " + istDate(new Date(d.at)).split("-").reverse().join("-") : ` · ${age} min ago` : ""}${marketOpen() ? "" : " · market closed"}` : "");
    if (!d) { body.innerHTML = state.busy ? '<div class="fnoMsg">Loading NSE data…</div>' : ""; return; }
    const a = d.a, s = d.sig, ch = d.ch;
    const chkList = c => c.chk.map(x => `<li>${mark(x.ok)} ${esc(x.name)} <small>${esc(x.txt)}</small></li>`).join("");
    const g = d.g || {}, ss = sellSetup(ch, a, state.vix);
    const lo = Math.max(0, a.atmI - FNO_CFG.CHAIN_ROWS), hi = Math.min(ch.rows.length, a.atmI + FNO_CFG.CHAIN_ROWS + 1), rows = ch.rows.slice(lo, hi);
    const maxCe = Math.max(1, ...rows.map(r => oi(r.ce))), maxPe = Math.max(1, ...rows.map(r => oi(r.pe)));
    body.innerHTML = `
      <div class="fGrid">
        <div class="fTile"><small>Spot</small><b>${f2(ch.spot)}</b></div>
        <div class="fTile"><small>PCR (OI)</small><b>${a.pcr === null ? NF : a.pcr.toFixed(2)}</b></div>
        <div class="fTile"><small>Max pain</small><b>${a.maxPain ?? NF}</b></div>
        <div class="fTile"><small>Support (PE OI)</small><b>${a.sup ?? NF}</b></div>
        <div class="fTile"><small>Resistance (CE OI)</small><b>${a.res ?? NF}</b></div>
        <div class="fTile"><small>India VIX</small><b>${state.vix === null ? NF : state.vix.toFixed(2)}</b></div>
      </div>
      ${ONE ? "" : `<div class="fBox"><div class="fHead">🎯 Signal <i class="${sigCls(s.signal)}">${esc(s.signal)}</i></div>
        ${s.sl ? `<div class="fLv"><span>${esc(s.strike + " " + s.type)}</span><span>Entry ${f2(s.prem)}</span><span class="fNo">SL ${f2(s.sl)}${slPct(s.prem, s.sl)}</span><span class="fOk">Book at ${f2(s.t2)} (1:2)</span></div>` : ""}
        <div class="fTwo"><div><div class="fSub">BUY CE ${s.ce.pass}/${s.ce.chk.length}</div><ul class="fChk">${chkList(s.ce)}</ul></div>
        <div><div class="fSub">BUY PE ${s.pe.pass}/${s.pe.chk.length}</div><ul class="fChk">${chkList(s.pe)}</ul></div></div></div>`}
      <div class="fBox"><div class="fHead">⚡ Expiry-day gamma ${g.isExp ? `<i class="${g.hits && g.hits.length ? "fSell" : "fNone"}">${g.hits && g.hits.length ? "ALERT" : "watching"}</i>` : ""}</div>
        ${g.isExp ? (g.hits && g.hits.length ? `<ul class="fChk">${g.hits.map(h => `<li><b class="fSell">${esc(h.k)}</b> ${f2(h.from)} → ${f2(h.now)} <small>+${h.pct.toFixed(0)} %</small></li>`).join("")}</ul>`
          : `<small>ATM ± 2 · from ${esc(g.from)} · ${g.samples || 0} readings</small>`) : `<small>Expiry ${esc(ch.exp)}${dte(ch.exp) !== null ? ` · ${dte(ch.exp)} day(s) left` : ""}</small>`}
        ${gwHtml()}</div>
      ${ONE && isIndex(d.sym) ? "" : `<div class="fBox"><div class="fHead">🛡️ Option selling ${ss ? `<i class="${ss.ok ? "fBuy" : "fNone"}">${ss.ok ? "SETUP OK" : "NOT NOW"}</i>` : ""}</div>
        ${ss ? `<div class="fLv"><span>Sell ${ss.sp} PE ${f2(ss.pP)}</span><span>Sell ${ss.sc} CE ${f2(ss.cP)}</span><span>Credit ${f2(ss.credit)}</span></div>
          <div class="fLv"><span>Break-even ${f2(ss.beDn)} – ${f2(ss.beUp)}</span></div>
          ${ss.hc !== null && ss.hp !== null ? `<div class="fLv"><span>Hedge: buy ${ss.hp} PE ${f2(ss.hpP)} · ${ss.hc} CE ${f2(ss.hcP)}</span><span>Net ${f2(ss.condor)}</span><span class="fNo">Max loss ${f2(ss.maxLoss)}</span></div>` : ""}
          <ul class="fChk">${ss.chk.map(x => `<li>${mark(x.ok)} ${esc(x.name)} <small>${esc(x.txt)}</small></li>`).join("")}</ul><small>per unit · × lot size</small>` : `<small>${NF}</small>`}</div>`}
      <div class="fBox fChainBox"><div class="fHead">📋 Option chain${chBtn(state.sel)} <small>${esc(ch.exp)} · ΔOI CE ${fmtN(a.ceD)} · PE ${fmtN(a.peD)}</small></div>
        <div class="fChainWrap"><table class="fChain"><thead><tr><th>OI</th><th>ΔOI</th><th>IV</th><th>LTP</th><th class="fK">Strike</th><th>LTP</th><th>IV</th><th>ΔOI</th><th>OI</th></tr></thead><tbody>
        ${rows.map(r => { const atm = r.k === a.atm, itmC = r.k < ch.spot, itmP = r.k > ch.spot;
          const bar = (v, m, cls) => `<span class="fOiBar ${cls}" style="width:${Math.round(v / m * 100)}%"></span>`;
          return `<tr class="${atm ? "fAtm" : ""}"><td class="${itmC ? "fItm" : ""}">${bar(oi(r.ce), maxCe, "c")}<span>${fmtN(oi(r.ce))}</span></td><td class="${itmC ? "fItm" : ""} ${doi(r.ce) < 0 ? "fNo" : ""}">${fmtN(doi(r.ce))}</td>
            <td class="${itmC ? "fItm" : ""}">${r.ce && num(r.ce.impliedVolatility) ? (+r.ce.impliedVolatility).toFixed(1) : "-"}</td><td class="${itmC ? "fItm" : ""}">${r.ce ? f2(ltp(r.ce)) : "-"}</td>
            <td class="fK">${r.k}${r.k === a.res ? " 🔴" : ""}${r.k === a.sup ? " 🟢" : ""}${r.k === a.maxPain ? " ◎" : ""}</td>
            <td class="${itmP ? "fItm" : ""}">${r.pe ? f2(ltp(r.pe)) : "-"}</td><td class="${itmP ? "fItm" : ""}">${r.pe && num(r.pe.impliedVolatility) ? (+r.pe.impliedVolatility).toFixed(1) : "-"}</td>
            <td class="${itmP ? "fItm" : ""} ${doi(r.pe) < 0 ? "fNo" : ""}">${fmtN(doi(r.pe))}</td><td class="${itmP ? "fItm" : ""}">${bar(oi(r.pe), maxPe, "p")}<span>${fmtN(oi(r.pe))}</span></td></tr>`; }).join("")}
        </tbody></table></div><small>🔴 biggest CE OI above the price · 🟢 biggest PE OI below it · ◎ max pain</small></div>`;
  }
  // background gamma watch (Android app v4: GammaService) - all 4 indices, each only on its own expiry day
  const gwOk = () => !!(window.MoltrixApp && typeof MoltrixApp.gammaWatch === "function");
  function gwHtml() {
    if (!gwOk()) return "";
    let on = false, st = ""; try { on = MoltrixApp.gammaWatchOn(); st = MoltrixApp.gammaWatchStatus() || ""; } catch (e) {}
    return `<div class="gwRow"><button type="button" id="gwTgl" class="scrGo ${on ? "on" : ""}">🔔 Background watch: ${on ? "ON" : "OFF"}</button>${on && st ? `<small>${esc(st)}</small>` : ""}</div>`;
  }
  function gwToggle() {
    let on = false; try { on = MoltrixApp.gammaWatchOn(); } catch (e) {}
    const cfg = { syms: IDXS().map(x => x.s), base: nseBase, from: FNO_CFG.GAMMA_FROM, jump: FNO_CFG.GAMMA_JUMP_PCT, win: FNO_CFG.GAMMA_WIN_MIN, minPrem: FNO_CFG.GAMMA_MIN_PREM };
    try { MoltrixApp.gammaWatch(!on, JSON.stringify(cfg)); } catch (e) {}
    setTimeout(renderAll, 300);
  }
  function rulesText() {
    const c = FNO_CFG;
    return (ONE ? "No calls on this page: they come only from the 🔎 Screener (⭐⭐⭐ Stocks, 🎯 Nifty). " : `BUY CE: 5-min EMA9 > EMA21 and price above EMA21; price above VWAP (stocks) or up in the last 15 min (indices); PCR ≥ ${c.PCR_BULL}; ATM ± ${c.NEAR_STEPS} put writing more than call writing; ≥ ${c.ROOM_PCT} % room to the biggest CE OI strike; ${c.SIG_WINDOW[0]}–${c.SIG_WINDOW[1]}. BUY PE: the mirror (PCR ≤ ${c.PCR_BEAR}). ATM option; SL −${c.SL_PCT} %, book at +${c.T2_PCT} % of the premium. `) +
      `Gamma alert: expiry day after ${c.GAMMA_FROM}, an ATM ± 2 premium up ≥ ${c.GAMMA_JUMP_PCT} % within ${c.GAMMA_WIN_MIN} min (on this screen; with 🔔 Background watch ON the app also watches all 4 indices on their own expiry day, 11:00–15:30, with the screen off - a notification shows while it runs). ` +
      `Option selling: sell the biggest-OI CE above / PE below the price, hedge ${c.SELL_HEDGE_STEPS} strikes further; VIX ≤ ${c.SELL_VIX_MAX}, PCR ${c.SELL_PCR[0]}–${c.SELL_PCR[1]}, ≤ ${c.SELL_MAX_DTE} days to expiry. ` +
      `Data: NSE (on this phone) and Yahoo 5-min candles; delay NOT FOUND. Rules are a checklist, not a prediction; not investment advice.`;
  }



  // ================= SIGNAL LOG: every call and what really happened after it =================
  // fnoSigLog: option calls only - Option chain BUY CE / PE and F&O Screener BUY CE / PE.
  // Options: NSE gives no premium candles here, so the premium is checked each time its chain is read (F&O screen, Screener
  // scan, ⟳ Update results, background scan).
  const LOG_KEY = "fnoSigLog", LOG_RAW = 700, LOG_STAR = 4000;
  const MK = {
    in: { id: "in", tz: "Asia/Kolkata", open: "09:15", close: "15:30", win: ["09:30", "14:45"], sfx: ".NS", tick: 0.05, bias: "^NSEI", biasName: "Nifty" }
  };
  const tzP = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
    .formatToParts(d || new Date()).map(p => [p.type, p.value]));
  // 23-Dec-2026: the screener's clock - now, or a past moment while the backtest (js/fno-bt.js) replays that day
  let clock = 0; const nowMs = () => clock || Date.now();
  const mHM = (m, d) => { const p = tzP(d || new Date(nowMs()), m.tz); return `${p.hour === "24" ? "00" : p.hour}:${p.minute}`; };
  const mDate = (m, d) => { const p = tzP(d || new Date(nowMs()), m.tz); return `${p.year}-${p.month}-${p.day}`; };
  const mOpen = m => { const p = tzP(new Date(nowMs()), m.tz); if (p.weekday === "Sat" || p.weekday === "Sun") return false; const hm = mHM(m); return hm >= m.open && hm <= m.close; };
  // a candle's day / time (India has one fixed offset, +05:30: no slow date formatting for every candle)
  const ist = t => new Date((t + 19800) * 1000).toISOString();
  const mDay = (m, t) => ist(t).slice(0, 10), mSlot = (m, t) => ist(t).slice(11, 16);
  const mTick = (m, v) => Math.round(v * (1 / m.tick)) / (1 / m.tick);
  const logLoad = () => { if (relayMode() && relay.data) return (relay.data.logs && relay.data.logs.fno) || []; try { return JSON.parse(localStorage.getItem(LOG_KEY) || "[]").filter(e => e.kind === "opt"); } catch (e) { return []; } };
  // 25-Dec-2026: the Log kept the last 1000 entries of every kind - about 11 days, then ⭐⭐⭐ calls would have been lost and "All" wrong. Now only the oldest raw
  // calls go (never today's); ⭐⭐⭐ / ⭐⭐⭐½ calls stay (4000 = more than a year), without the check marks once they are finished. Phone storage full = fewer raw calls.
  const slim = e => { if (!e.final || !("ck" in e || "pc" in e)) return e; const o = Object.assign({}, e); ["ck", "pc", "lv", "dl", "gm", "th", "of"].forEach(k => delete o[k]); return o; };
  function logTrim(L, raw) {
    const star = e => !!(e.ts || e.hs || e.nx), today = mDate(MK.in, new Date()); let r = L.filter(e => !star(e)).length - raw, s = L.filter(star).length - LOG_STAR;
    return L.filter(e => star(e) ? !(s > 0 && s--) : !(r > 0 && e.day < today && r--)).map(e => star(e) ? slim(e) : e);
  }
  const logSave = L => { for (const raw of [LOG_RAW, 250, 0]) { try { localStorage.setItem(LOG_KEY, JSON.stringify(logTrim(L, raw))); return; } catch (e) { if (!raw) mzErrAdd("F&O Log not saved", String(e && e.message || e)); } } };
  (function fnoFresh18Dec() {   // 18-Dec-2026 (the user's choice): F&O log - calls before 18-Dec-2026 (old rules, mostly SL) removed once
    try { if (localStorage.getItem("fnoLogFresh") === "2026-12-18") return; logSave(logLoad().filter(e => e.day >= "2026-12-18")); localStorage.setItem("fnoLogFresh", "2026-12-18"); } catch (e) {}
  })();
  const ckOf = chk => Object.fromEntries((chk || []).map(x => [x.k || x.name, x.ok === true ? 1 : x.ok === false ? 0 : null]));   // what each check said, for the 📊 Study
  // the time + RSI rule of the ⭐ Pick (from the study of the 03–09 Dec logs); the separate "A-grade" mark was removed on 23-Dec-2026
  const AG = { FNO_FROM: "10:00", FNO_TO: "14:00" };
  const timeRsi = (S, x) => { const hm = istHM(new Date(S.at || Date.now())); return !!(x && x.a && x.a.go === "now") && hm >= AG.FNO_FROM && hm < AG.FNO_TO && ckOf(x.a.chk).rsi === 1; };
  function logAdd(e) {
    if (!e.entry || !e.sl || e.entry === e.sl) return;
    const L = logLoad(), day = istDate(new Date(e.t * 1000)), key = `${day}|opt|${e.sym}|${e.strike}${e.type}${e.src === "chain" ? "|chain" : ""}${e.ds ? "|2" : e.ts ? "|3" : e.hs ? "|4" : e.nx ? "|5" : ""}`;
    if (L.some(x => x.key === key)) return;          // one call per option strike per day (a ⭐⭐ call is kept beside its ⭐ call, with its own targets)
    L.push(Object.assign({ key, day, status: "ACTIVE", at: Date.now(), bk: 1 }, e));
    logSave(L);
  }
  const dayOver = day => { const m = MK.in, d = mDate(m); return day < d || (day === d && mHM(m) >= m.close); };
  const OPT_SQ = "15:15";
  // 23-Dec-2026 (user, after the backtest): one clear exit for every call (bk: 1) - ⭐ and other calls: everything booked at 1:2, ⭐⭐
  // at 1:3 (both are the call's T2; ⭐⭐ was 1:2 for an hour, the user changed it the same evening); the SL stays where it is until then. Before (no bk) a call that touched T1 and fell to SL was counted as T1, and one that
  // went on as T2 - nobody can have both. T1 of a ⭐ call is only remembered (t1hit, for the study), no message.
  // 25-Dec-2026 (user): ⭐⭐⭐ calls (ts) trail their SL: at 1:2 it goes up to 1:2, at 1:3 to 1:3 (tk = 2 / 3, tsl = its price; ending there =
  // "TRAIL"), everything is booked at 1:4, the last target
  // 25-Dec-2026 evening (user, after the 5-year test: better in 2022-24, 2025 and 2026): already at 1:1 the SL goes up to 1:1 (tk = 1). Such calls carry l1, the
  // price of 1:1; a call without l1 trails from 1:2 on (⭐⭐⭐½ calls: not tested with it)
  const CLOSED = /^(SL|T1|T2|TRAIL|SQ OFF)$/;
  // 25-Dec-2026 (user): 3.5⭐ calls (hs): a ⭐⭐⭐ call is watched for 5 minutes (status WAITING, ref = its price). A reading a tick below ref = DIPPED, left
  // alone; none = bought at the price then (entry), with the SL and the 1:2 / 1:3 / 1:4 prices of the ⭐⭐⭐ call. Read too seldom, too late or already at
  // 1:2 = NOT BOUGHT. Only what was bought is a call (hsOn): shown, sent and counted.
  const HS = { WAIT: 300, LATE: 480, MIN: 3 }, hsOn = e => !!e.hs && !/^(WAITING|DIPPED|NOT BOUGHT|NOT WATCHED)$/.test(e.status || "");
  // 25-Dec-2026: a call nobody read after 15:00 has no 15:15 price - its last premium can be hours old. Till then it was counted as squared off at that price;
  // such calls are now NOT WATCHED and in no result (stale = one that was closed that way before)
  const LAST_OK = "15:00", lastOk = e => !!e.seenAt && istDate(new Date(e.seenAt)) === e.day && istHM(new Date(e.seenAt)) >= LAST_OK;
  const stale = e => e.status === "SQ OFF" && !e.endAt && !!e.seenAt && !lastOk(e), isDone = e => CLOSED.test(e.status || "") && !stale(e);
  const tgt = e => e.t2, tgtR = e => e.b2 ? 2 : e.ts || e.hs || e.nx ? 4 : e.ds ? 3 : 2;
  const rOf = (e, n) => e.ds ? n + 1 : n;   // profit in R at T1 (n = 1) / T2 (n = 2)
  // ---------- 📡 seconds for the INDEX calls (26-Dec-2026, user): Dhan's live feed of the Android app (js/fno-paper.js reads it), the rule itself is not changed ----------
  const secApi = () => !clock && window.mzPaper && mzPaper.live && mzPaper.live.now ? mzPaper.live : null;
  // one open INDEX call through the seconds since the last look: true = they decided, NSE's reading is not used. The SL goes up at the end of the minute, as in the tested rule
  function secLog(e) {
    const V = secApi(); if (!V || !e.nx || !(e.l2 || e.b2) || !e.exp || e.day !== istDate()) return false; const w = e.sw || {}, p = { day: e.day, exp: e.exp, k: e.strike, y: e.type, sl: e.tsl || e.sl, tk: e.tk, t: e.t, ls: w.ls, pk: w.pk, pm: w.pm, bid: e.bid, last: e.lastP, at: e.seenAt, o: [] };
    const ok = V.walk(p, e.t2, e.b2 ? [] : [e.l1 || null, e.l2, e.l3], "T2"); if (!p.sec) return false; if (!p.done && !(p.last > 0)) return false; e.sw = { ls: p.ls, pk: p.pk, pm: p.pm }; e.sec = 1; e.lastP = p.last; e.seenAt = p.at; e.bid = p.bid; if ((p.tk || 0) > (e.tk || 0)) Object.assign(e, { tk: p.tk, tsl: p.sl, status: "ACTIVE · 1:" + p.tk });
    if (p.done) { const [st, r] = p.why === "SL" ? ["SL", -1] : p.why === "T2" ? ["T2", tgtR(e)] : p.why === "15:15" ? ["SQ OFF", Math.round((p.last - e.entry) / (e.entry - e.sl) * 100) / 100] : ["TRAIL", p.tk]; Object.assign(e, { status: st, r, final: true, endAt: istHM(new Date(p.tx * 1000)) }); return true; }
    if (!ok) { const s = Math.floor(Date.now() / 1000) - Date.parse(e.day + "T00:00:00+05:30") / 1000; e.sw = { ls: s }; } return ok;
  }
  // while an INDEX call is open: every 5 seconds in the app's background page (only what the phone already has is read, nothing is loaded)
  let secT = null, secSeen = 0; function secWatch() {
    secSeen = Date.now(); if (secT || !secApi()) return; secT = setInterval(async () => {
      if (Date.now() - secSeen > 600000 || !marketOpen()) { clearInterval(secT); secT = null; return; } if (watchBusy) return; const L = logLoad(), N = L.filter(e => e.nx && !e.final && e.day === istDate()); let mv = false; N.forEach(e => { const was = e.status; secLog(e); if (e.status !== was) mv = true; });
      try { if (mv) logSave(L); if (N.length) paper(); } catch (x) { mzErrAdd("Seconds watch", String(x && x.message || x)); }
      if (mv && !watchBusy) { watchBusy = true; try { await sendCalls(); } catch (x) { mzErrAdd("Seconds watch → bots", String(x && x.message || x)); } finally { watchBusy = false; } } }, 5000);
  }
  // Nifty's 15-minute candles with the last finished one and the running one made from Dhan's seconds: Yahoo's may still be missing its last minutes right after the end of a candle
  const NC = "nxCmp"; function secBars(B) {
    const V = secApi(); if (!V || !B || !B.length || !marketOpen()) return B; const d = istDate(), d0 = Date.parse(d + "T00:00:00+05:30") / 1000, s = Math.floor(Date.now() / 1000) - d0, O = 33300, cur = O + Math.floor((s - O) / 900) * 900; if (s < O || s >= 55800) return B;
    const mk = (a, full) => { const W = V.secs({ day: d, exp: "", k: 0, y: "" }, a); if (!W || (full ? W.to < a + 899 : s - W.to > 10)) return null; const R = W.R.filter(r => r[0] < a + 900); return R.length ? { t: d0 + a, o: R[0][1], h: Math.max(...R.map(r => r[2])), l: Math.min(...R.map(r => r[3])), c: R[R.length - 1][1], v: 0, sec: 1 } : null; };
    const fin = cur > O ? mk(cur - 900, true) : null, run = mk(cur, false); if (cur > O && !fin) return B; let out = B.filter(b => b.t < d0 + (fin ? cur - 900 : cur)); if (fin) { const y = B.filter(b => b.t >= fin.t && b.t < fin.t + 900), z = y.length ? y[y.length - 1] : null; out.push(fin);
      try { const C = JSON.parse(localStorage.getItem(NC) || "[]"); if (!C.some(x => x.t === fin.t)) { C.push({ t: fin.t, at: s - cur, y: z ? [z.o, z.h, z.l, z.c] : null, d: [fin.o, fin.h, fin.l, fin.c] }); localStorage.setItem(NC, JSON.stringify(C.slice(-300))); } } catch (e) {} }
    return out.concat(run ? [run] : B.filter(b => b.t >= d0 + cur));
  }
  function logWatchOptions(sym, ch) {
    const L = logLoad(); let changed = false;
    L.filter(e => e.kind === "opt" && !e.final && e.sym === sym).forEach(e => {
      if (e.day !== istDate() || (e.exp && ch.exp && e.exp !== ch.exp)) return;    // same strike of another expiry is another option
      if (e.nx && marketOpen() && secLog(e)) { e.seen = (e.seen || 0) + 1; changed = true; return; }
      const row = ch.rows.find(r => r.k === e.strike), lp = row ? ltp(e.type === "CE" ? row.ce : row.pe) : null;
      if (lp === null || !marketOpen()) return;
      const qt = quoteOf(e.type === "CE" ? row.ce : row.pe); e.bid = qt.bid || undefined;      // at the end this is what a buyer paid at that moment
      e.seen = (e.seen || 0) + 1; e.lastP = lp; e.seenAt = Date.now(); changed = true;
      const end = (status, x) => Object.assign(e, { status, r: x, final: true, endAt: istHM() });
      if (e.hs && e.status === "WAITING") {
        const s = Date.now() / 1000 - e.t0; if (s < 20) return;
        if (lp <= e.ref - 0.05 + 1e-9) Object.assign(e, { status: "DIPPED", final: true, endAt: istHM() });
        else if (s < HS.WAIT) e.wn = (e.wn || 0) + 1;
        else if (s > HS.LATE || (e.wn || 0) < HS.MIN || lp >= e.l2) Object.assign(e, { status: "NOT BOUGHT", final: true, endAt: istHM() });
        else Object.assign(e, { status: "ACTIVE", entry: lp, ask: qt.ask || undefined, t: Math.floor(Date.now() / 1000), seen: 1 });
        return;
      }
      if (e.ts || e.hs || e.nx) {      // levels from the ⭐⭐⭐ call's price (ref); the R of a ⭐⭐⭐½ call from what was paid
        const o = e.ref || e.entry, R = o - e.sl, k = Math.min(3, Math.floor((lp - o) / R + 1e-9)), rr = (x, n) => e.hs ? Math.round((x - e.entry) / (e.entry - e.sl) * 100) / 100 : n;
        if (lp <= (e.tsl || e.sl)) { if (e.tk) end("TRAIL", rr(e.tsl, e.tk)); else end("SL", -1); }
        else if (lp >= tgt(e)) end("T2", rr(tgt(e), tgtR(e)));      // b2 (26-Dec-2026, user) = the Nifty calls: all booked at 1:2, the SL is never moved
        else { if (!e.b2 && k >= (e.l1 ? 1 : 2) && k > (e.tk || 0)) Object.assign(e, { tk: k, tsl: tick(o + k * R), status: "ACTIVE · 1:" + k }); if (e.tsl && lp <= e.tsl) end("TRAIL", rr(e.tsl, e.tk)); /* exactly on the new SL = out at it, as in the backtest */ else if (istHM() >= OPT_SQ) end("SQ OFF", Math.round((lp - e.entry) / (e.entry - e.sl) * 100) / 100); }
        return;
      }
      if (e.bk) {
        if (lp <= e.sl) end("SL", -1);
        else if (lp >= tgt(e)) { e.t1hit = true; end("T2", tgtR(e)); }
        else { if (lp >= e.t1) e.t1hit = true; if (istHM() >= OPT_SQ) end("SQ OFF", Math.round((lp - e.entry) / (e.entry - e.sl) * 100) / 100); }
        return;
      }
      if (lp <= e.sl) { Object.assign(e, e.t1hit ? { status: "T1", r: rOf(e, 1) } : { status: "SL", r: -1 }, { final: true, endAt: istHM() }); }
      else if (lp >= e.t2) Object.assign(e, { status: "T2", r: rOf(e, 2), final: true, endAt: istHM() });
      else if (lp >= e.t1) { e.t1hit = true; e.status = "ACTIVE · T1"; }
      // 21-Dec-2026 (user): option calls are squared off at 15:15 (was only after the market), at this minute's premium -
      // the live watch then sends the square-off to Moltrix Edge at once; T1 already hit → closed as T1
      if (!e.final && istHM() >= OPT_SQ) Object.assign(e, e.t1hit ? { status: "T1", r: rOf(e, 1) } : { status: "SQ OFF", r: Math.round((lp - e.entry) / (e.entry - e.sl) * 100) / 100 }, { final: true, endAt: istHM() });
    });
    if (changed) logSave(L);
    if (sym === NX.S || ONE) paper();
  }
  // 🤖 Paper robot (js/fno-paper.js): looks at the Log after every reading of the Nifty chain and after every new INDEX call
  const paper = () => { try { if (window.mzPaper) mzPaper.sync(); } catch (e) { mzErrAdd("Paper robot", String(e && e.message || e)); } };
  // a phone notification for every new 3.5⭐ call, once
  function hsTell() {
    const L = logLoad(), N = L.filter(e => hsOn(e) && !e.told && e.day === istDate()); if (!N.length) return 0; N.forEach(e => { e.told = 1; }); logSave(L);
    try { if (window.MoltrixApp && MoltrixApp.notify) MoltrixApp.notify(N.length === 1 ? `📋 BUY ${N[0].sym} ${N[0].strike} ${N[0].type} (⭐⭐⭐½)` : `📋 ${N.length} new ⭐⭐⭐½ calls`, N.slice(0, 6).map(e => `${e.sym} ${e.strike} ${e.type} · ${f2(e.entry)} · SL ${f2(e.sl)}${slPct(e.entry, e.sl)} · ${f2(e.l2)} / ${f2(e.l3)} / ${f2(e.t2)}`).join("\n")); } catch (x) {}
    return N.length;
  }
  // the 5 minutes: the page that made the ⭐⭐⭐ call reads these premiums itself every minute (the app's live watch may start only after the whole scan)
  let hsT = null; const hsOpen = () => logLoad().filter(e => e.hs && e.status === "WAITING" && e.day === istDate() && Date.now() / 1000 - e.t0 <= HS.LATE);
  function hsWatch(ms) {
    if (hsT || !native() || !hsOpen().length) return;
    hsT = setTimeout(async () => { try { if (marketOpen()) { const P = new Map(); hsOpen().forEach(e => P.set(e.sym + "\n" + e.exp, e)); for (const e of P.values()) { try { await chainOnly(e.sym, e.exp); } catch (x) {} } if (hsTell()) await sendCalls(); } } catch (x) { mzErrAdd("⭐⭐⭐½ watch", String(x && x.message || x)); } hsT = null; if (marketOpen()) hsWatch(); }, ms || 55000);
  }
  function logCloseOptions() {   // after the day: options never seen again are not counted
    const L = logLoad(); let changed = false;
    L.filter(e => e.kind === "opt" && !e.final && dayOver(e.day)).forEach(e => {
      changed = true; e.final = true;
      if (e.hs && e.status === "WAITING") e.status = "NOT BOUGHT";
      else if (e.t1hit && !e.bk) Object.assign(e, { status: "T1", r: rOf(e, 1) });
      else if (e.seen > 1 && e.lastP != null && lastOk(e)) Object.assign(e, { status: "SQ OFF", r: Math.round((e.lastP - e.entry) / (e.entry - e.sl) * 100) / 100 });
      else Object.assign(e, { status: "NOT WATCHED", r: null });
    });
    if (changed) logSave(L); paper();
  }
  // the option chain only (no change to the F&O screen's choice); open log entries of that option are checked on it
  async function chainOnly(sym, exp) {
    const j = await nse(`/api/option-chain-v3?type=${isIndex(sym) ? "Indices" : "Equity"}&symbol=${encodeURIComponent(sym)}&expiry=${encodeURIComponent(exp)}`);
    const ch = parseChain(j, exp); logWatchOptions(sym, ch); return ch;
  }
  // today's open option calls: read their chains again. 09-Dec-2026: ALL of them (was only the first 12 - on busy days the later
  // calls were never read again and ended NOT WATCHED); the ones read longest ago go first, and it stops after 4 minutes so the
  // background scan (8-minute limit) still finishes - the rest go first in the next scan.
  const REFRESH_MAX_MS = 4 * 60000;
  async function logRefreshOptions() {
    if (!marketOpen()) return;
    const today = istDate(), by = new Map(), t0 = Date.now();
    logLoad().filter(e => e.kind === "opt" && !e.final && e.day === today && e.exp).forEach(e => {
      const k = e.sym + "\n" + e.exp, at = e.seenAt || 0;
      if (!by.has(k) || at < by.get(k).at) by.set(k, { sym: e.sym, exp: e.exp, at });
    });
    const pairs = [...by.values()].sort((a, b) => a.at - b.at);
    for (const p of pairs) {
      if (Date.now() - t0 > REFRESH_MAX_MS) break;
      try { await chainOnly(p.sym, p.exp); } catch (e) {}
    }
  }
  const LV = { view: null, busy: false, page: "" };
  async function logUpdate() {
    const X = LV; renderLog();
    if (X.busy || !native()) return;
    X.busy = true; renderLog();
    try { await logRefreshOptions(); logCloseOptions(); } finally { X.busy = false; renderLog(); relayQueue(); }
    if (istHM() >= SUM.AT) sumRun(1).catch(e => mzErrAdd("Day-end summary", String(e && e.message || e)));   // + ping: summary to the bots at once
  }
  // ---------- 25-Dec-2026 (user): the result after charges on 1 lot, and by large / mid / small cap ----------
  // how far the SL is below the premium, in % of the premium
  const slPct = (p, sl) => p > 0 && sl > 0 ? ` (−${((p - sl) / p * 100).toFixed(1)} %)` : "";
  // Zerodha's option charges of Dec-2026 (buy + sell of one lot): brokerage 20 an order, STT 0.15 % of the sale, NSE 0.03553 % both ways,
  // SEBI 10 a crore, stamp 0.003 % of the purchase, GST 18 % on brokerage + NSE + SEBI. The backtests (js/fno-bt.js) use this same function.
  const optCost = (e, x, lot) => { const b = e * lot, v = Math.max(0, x) * lot, tx = (b + v) * 0.0003553, se = (b + v) * 1e-6; return 40 + tx + se + (40 + tx + se) * 0.18 + v * 0.0015 + b * 0.00003; };
  // ---------- 💰 my money (26-Dec-2026, user): he writes an amount, every call then gets as many lots as it can buy - in the live lists, the backtests and the paper robot ----------
  // s = how much of it may go into one call (100 / 50 / 25 %). Profits are put aside (never more than the amount is used); after losses only what is left of it is used
  // 27-Dec-2026 (user): or he writes the risk, r = % of the money that one call may lose at its SL, all charges in it; how much money goes into the call then follows from its own SL
  // (r = 0: off, the fixed part s counts). A gap below the SL can still lose more
  const MNY = { K: "fnoMoney1", t: null, tr: null, msg: "",
    get() { let x = null; try { x = JSON.parse(localStorage.getItem(MNY.K) || "null"); } catch (e) {} if (!x || !(x.m >= 1000)) { let p = null; try { p = JSON.parse(localStorage.getItem("fnoPaper1") || "null"); } catch (e) {} x = { m: p && p.c && p.c.money >= 1000 ? p.c.money : 50000, s: 100 }; } const s0 = [25, 50, 100].includes(x.s) ? x.s : 100, r = x.r >= 0.1 && x.r <= 50 ? x.r : 0; return { m: x.m, s: r ? 100 : s0, s0, r }; },
    set(o) { try { localStorage.setItem(MNY.K, JSON.stringify((x => Object.assign({ m: x.m, s: x.s0, r: x.r }, o))(MNY.get()))); } catch (e) {} },
    pay: (e, q) => e * q + optCost(e, 0, q) - 23.6,      // premium and the charges of the buying side only (the other ₹20 + GST belongs to the sale)
    loss: (e, sl, q) => (e - sl) * q + optCost(e, sl, q),      // what an SL costs, after all charges
    risk: (M, total) => M.r > 0 ? Math.max(0, Math.min(M.m, M.m + total)) * M.r / 100 : null,      // ₹ one call may lose; null = no such setting
    lots(free, e, lot, sl, rk) { if (!(free > 0 && e > 0 && lot > 0)) return 0; let n = Math.floor(free / (e * lot)); while (n > 0 && MNY.pay(e, n * lot) > free + 1e-9) n--; if (rk == null) return n; if (!(sl > 0 && sl < e)) return 0; n = Math.min(n, Math.floor(rk / ((e - sl) * lot))); while (n > 0 && MNY.loss(e, sl, n * lot) > rk + 1e-9) n--; return n; },
    // free money for one more call: total = result so far, open = money in open positions
    free(m, s, total, open) { const b = Math.max(0, Math.min(m, m + total)); return Math.max(0, Math.min(b - open, b * s / 100)); },
    // L in order of time: { d, h, e, sl, o, lot, m = minute of the sale } → lots of every call
    sim(L, M, s, r) { let tot = 0, op = []; return L.map(x => { const t = +x.h.slice(0, 2) * 60 + +x.h.slice(3, 5); op = op.filter(p => { if (p.d < x.d || p.m <= t) { tot += p.pl; return false; } return true; }); const n = MNY.lots(MNY.free(M, s, tot, op.reduce((a, p) => a + p.pay, 0)), x.e, x.lot, x.sl, MNY.risk({ m: M, r }, tot)); if (n) { const q = n * x.lot; op.push({ d: x.d, m: x.m, pay: MNY.pay(x.e, q), pl: (x.o - x.e) * q - optCost(x.e, x.o, q) }); } return n; }); },
    // the line under a live call
    line(e) { if (!e.b2 || !(e.lot > 0)) return ""; const M = MNY.get(), p = e.ask > 0 ? e.ask : e.entry, rk = MNY.risk(M, 0), n = MNY.lots(MNY.free(M.m, M.s, 0, 0), p, e.lot, e.sl, rk), r = v => "₹" + Math.round(v).toLocaleString("en-IN"); return n ? `💰 ${n} lot${n > 1 ? "s" : ""} · ${r(p * n * e.lot)} · SL −${r((p - e.sl) * n * e.lot + optCost(p, e.sl, n * e.lot))}` : rk != null && MNY.lots(M.m, p, e.lot) ? `💰 1 lot can lose ${r(MNY.loss(p, e.sl, e.lot))}, your risk is ${r(rk)}: no trade` : `💰 1 lot needs ${r(p * e.lot)}`; },
    // the money of one call that follows from the risk, for some SLs
    auto() { const M = MNY.get(), m = MNY.t != null && Number(MNY.t) >= 1000 ? Number(MNY.t) : M.m, r = MNY.tr != null ? Number(MNY.tr) : M.r, R = v => "₹" + Math.round(v).toLocaleString("en-IN"); if (!(r >= 0.1 && r <= 50)) return ""; const rk = m * r / 100, most = p => { let a = 0, b = m; for (let i = 0; i < 40; i++) { const x = (a + b) / 2; if (MNY.loss(100, 100 - p, x / 100) <= rk) a = x; else b = x; } return a >= m * 0.999 ? m : a; };
      const row = (n, v, c) => `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:5px 0;border-top:1px dashed rgba(148,163,184,.2)"><span>${n}</span><b class="${c || ""}">${v}</b></div>`;
      return row("Most to lose in one call", R(rk), "fNo") + [[5, "smallest, Nifty"], [10, "smallest, stocks"], [15, "biggest"]].map(([p, n]) => row(`Money in it, SL ${p} % (${n})`, R(most(p)))).join(""); },
    box() { const M = MNY.get(), b = (a, t, on) => `<button type="button" data-act="${a}" class="scrGo ${on ? "on" : ""}" style="${on === false ? "background:transparent!important;border:1px solid rgba(148,163,184,.45)!important;color:inherit!important" : ""}">${t}</button>`;
      return `<div class="fBox"><div class="fHead">💰 My money <small>${"₹" + M.m.toLocaleString("en-IN")}</small></div><div class="fBar"><input id="fnoMoney" type="number" inputmode="numeric" aria-label="Money in ₹" value="${MNY.t != null ? esc(MNY.t) : M.m}" style="flex:1;min-width:0;margin:0;padding:9px 10px;border-radius:8px;border:1px solid #475569;background:#0b1220;color:#fff;font-size:15px">${b("mnset", "Set")}</div><div class="fBar" style="align-items:center"><small style="flex:1">${M.r ? "✅ " : ""}Risk in one call, % of the money</small><input id="fnoRisk" type="number" inputmode="decimal" step="0.1" aria-label="Risk in one call, %" placeholder="e.g. 5" value="${MNY.tr != null ? esc(MNY.tr) : M.r || ""}" style="width:84px;margin:0;padding:9px 10px;border-radius:8px;border:1px solid #475569;background:#0b1220;color:#fff;font-size:15px;text-align:right">${b("mnrisk", "Set")}</div><div id="fnoAuto">${MNY.auto()}</div><div class="fBar" style="flex-wrap:wrap"><small style="align-self:center">${M.r ? "Or a fixed part:" : "In one call:"}</small>${[100, 50, 25].map(v => b("mns~" + v, v + " %", !M.r && M.s === v)).join("")}</div>${MNY.msg ? `<div class="fWarn">${esc(MNY.msg)}</div>` : ""}</div>`; },
    act(a) { MNY.msg = ""; if (a === "mnset") { const x = document.getElementById("fnoMoney"), v = x ? Math.round(Number(x.value)) : NaN; if (!(v >= 1000 && v <= 1e8)) MNY.msg = "From ₹1,000 to ₹10,00,00,000"; else { MNY.set({ m: v }); MNY.t = null; } } else if (a === "mnrisk") { const x = document.getElementById("fnoRisk"), v = x ? Math.round(Number(x.value) * 100) / 100 : NaN; if (!(v >= 0.1 && v <= 50)) MNY.msg = "Risk from 0.1 to 50 %"; else { MNY.set({ r: v }); MNY.tr = null; } } else { const v = +a.split("~")[1]; if ([25, 50, 100].includes(v)) { MNY.set({ s: v, r: 0 }); MNY.tr = null; } } try { if (window.mzPaper) mzPaper.sync(); } catch (e) {} renderLog(); } };
  document.addEventListener("input", e => { const i = e.target && e.target.id; if (i === "fnoMoney") MNY.t = e.target.value; else if (i === "fnoRisk") MNY.tr = e.target.value; else return; const x = document.getElementById("fnoAuto"); if (x) x.innerHTML = MNY.auto(); });
  const exitOf = e => e.status === "T2" ? e.t2 : e.status === "T1" ? e.t1 : e.status === "SL" ? e.sl : e.status === "TRAIL" ? e.tsl : e.status === "SQ OFF" && !stale(e) ? e.lastP : null;
  const netOf = e => { const x = exitOf(e); return x != null && e.lot > 0 && e.entry > 0 ? (x - e.entry) * e.lot - optCost(e.entry, x, e.lot) : null; };
  // 25-Dec-2026: the same with the bid-ask in it: bought at the ask, sold at the bid of the reading that ended the call (an SL never better than its own price);
  // the last target is a waiting sell order, so its own price. null = NSE's bid / ask is not known (every call before 28-Dec-2026)
  const realOf = e => { const x = exitOf(e); if (x == null || !(e.lot > 0) || !(e.ask > 0)) return null; const y = e.status === "T2" ? x : !(e.bid > 0) ? null : e.status === "SQ OFF" ? e.bid : Math.min(x, e.bid); return y == null ? null : (y - e.ask) * e.lot - optCost(e.ask, y, e.lot); };
  // cap: AMFI's half-yearly list (data/fno-cap.json), the newest one that is not later than the day; null = not known
  let CAPS = null, capTry = null;
  const capLoad = () => CAPS ? Promise.resolve(true) : capTry || (capTry = fetch("data/fno-cap.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).then(j => { if (j && j.h) CAPS = j.h; return !!CAPS; }).catch(() => false).then(ok => { if (!ok) setTimeout(() => { capTry = null; }, 60000); return ok; }));
  const CAPN = [["L", "Large cap"], ["M", "Mid cap"], ["S", "Small cap"], ["I", "Index"], ["", "Cap " + NF]];
  function capOf(e) { if (e.idx) return "I"; if (!CAPS) return ""; const d = e.day || istDate(new Date(e.t * 1000)), h = d.slice(0, 4) + (d.slice(5, 7) <= "06" ? "-H1" : "-H2"), k = Object.keys(CAPS).sort().filter(x => x <= h).pop(); return (k && CAPS[k][e.sym]) || ""; }
  const rs0 = v => (v < 0 ? "−₹" : v > 0 ? "+₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN");
  function netStats(L, f) { const D = L.filter(isDone), V = D.map(f || netOf).filter(v => v != null), tot = V.reduce((a, v) => a + v, 0); return { n: V.length, nf: D.length - V.length, win: V.filter(v => v > 0).length, tot }; }
  function netBox(K, today, wk, ix) {      // ix = the Nifty calls: no caps, no old rule
    const row = (n, L, f) => { const s = netStats(L, f), c = s.tot > 0 ? "fOk" : s.tot < 0 ? "fNo" : ""; return `<tr><td>${n}</td><td>${s.n}</td>${s.n ? `<td>${Math.round(s.win / s.n * 100)} %</td><td class="${c}">${rs0(s.tot / s.n)}</td><td class="${c}">${rs0(s.tot)}</td>` : "<td>-</td><td>-</td><td>-</td>"}</tr>`; };
    const tab = R => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Closed</th><th>Profit</th><th>₹ / call</th><th>₹ total</th></tr></thead><tbody>${R.join("")}</tbody></table></div>`;
    const caps = L => CAPN.map(([k, n]) => [n, L.filter(e => capOf(e) === k)]).filter(([n, L], i) => i < 3 || netStats(L).n).map(([n, L]) => row(n, L)), nw = K.filter(e => e.bk || e.bx), nf = netStats(K).nf, un = K.filter(e => e.status === "NOT WATCHED" || stale(e)).length;
    return `<div class="fBox"><div class="fHead">After charges <small>1 lot</small></div>${tab([row("Today", K.filter(e => e.day === today)), row("7 days", K.filter(e => e.day >= wk)), ...(ix ? [] : [row("New rule", nw)]), row("All", K)])}${K.some(e => realOf(e) != null) ? `<div class="fSub">Bought at the ask, sold at the bid</div>${tab([row("Today", K.filter(e => e.day === today), realOf), row("7 days", K.filter(e => e.day >= wk), realOf), row("All", K, realOf)])}` : ""}${(S => S.length ? `<small>Bid–ask at the call: middle ${S[S.length >> 1].toFixed(1)} %, widest ${S[S.length - 1].toFixed(1)} % (${S.length} calls)</small>` : "")(K.map(e => e.spr).filter(v => v != null).sort((a, b) => a - b))}
      ${ix || K.length && K.every(e => e.idx) ? "" : `<div class="fSub">New rule · by cap</div>${tab(caps(nw))}<div class="fSub">All · by cap</div>${tab(caps(K))}`}
      <small>After brokerage, STT and all other charges; the first table is without the bid–ask.${ix ? "" : ' "All" also holds the calls before 24-Dec-2026, which were counted too well (T1 touched = profit).'}${nf ? ` NOT FOUND: ${nf} calls without a lot size or a selling price.` : ""}${un ? ` Not read till 15:00, so in no result: ${un}.` : ""}</small></div>`;
  }
  // ---------- is the live result proven? (25-Dec-2026, user) ---------- bought at the ask, sold at the bid, after charges (realOf); calls without a bid / ask are
  // not counted. t as in the ⭐⭐⭐ Backtest: how far the average R a call is from zero, with the days as the unit (calls of one day move together). Under
  // MIN days no verdict; ✅ only from OK days on, because looking every day makes a lucky 2 likely. bt = the backtest: SL hit and in profit of 2025-26, and the
  // profit in % of the money bought (24-Jun to 23-Dec-2026) = the most that the bid-ask may cost.
  const PROOF = { MIN: 20, OK: 60, bt: { 3: ONE ? [44, 47, 2.28] : [40, 50, 0.9], 4: [32, 46, 1.07], 5: [50, 48, 4.75] } };      // 5 = 🎯 Nifty strategy, 28-Dec-2021 to 24-Dec-2026, 258 calls
  function proofOf(L) {
    const D = L.filter(isDone), V = D.map(e => [e, realOf(e)]).filter(x => x[1] != null), n = V.length, by = new Map(); let m = 0, r = 0, buy = 0, lost = 0;
    V.forEach(([e, v]) => { const q = v / ((e.entry - e.sl) * e.lot), g = by.get(e.day) || [0, 0]; g[0]++; g[1] += q; by.set(e.day, g); m += v; r += q; buy += e.entry * e.lot; lost += netOf(e) - v; });
    let z = 0; by.forEach(g => { z += (g[1] - g[0] * r / n) ** 2; }); const days = by.size, t = days > 1 && z > 0 ? r / Math.sqrt(z) : 0, need = t > 0 ? Math.max(PROOF.OK, Math.ceil(days * (2 / t) ** 2)) : null;
    return { n, nf: D.length - n, days, m, t, need, sl: n ? V.filter(x => x[0].status === "SL").length / n * 100 : 0, win: n ? V.filter(x => x[1] > 0).length / n * 100 : 0, lost: buy ? lost / buy * 100 : 0,
      ok: days < PROOF.MIN ? "early" : m <= 0 || t <= 0 ? "no" : t < 2 ? "luck" : days < PROOF.OK ? "good" : "yes" };
  }
  function proofBox(L, k) {
    const P = proofOf(L), B = PROOF.bt[k], p1 = v => v.toFixed(1) + " %", row = (a, b, c) => `<tr><td style="white-space:normal">${a}</td><td>${b}</td><td>${c}</td></tr>`, x = v => P.n ? v : "-";
    const V = { early: `⏳ Too early to judge: ${P.days} of ${PROOF.MIN} days`, no: "❌ No profit so far", luck: "⚠️ In profit, but it can be luck", good: `⚠️ Good so far, but fewer than ${PROOF.OK} days`, yes: "✅ In profit, and hardly by luck" };
    return `<div class="fBox"><div class="fHead">Live: luck or proven? <small>ask / bid, after charges</small></div><div class="${P.ok === "yes" ? "fSub" : "fWarn"}">${V[P.ok]}</div>
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Live</th><th>Backtest</th></tr></thead><tbody>${row("Days with calls", P.days, "-")}${row("Calls", P.n, "-")}${row("SL hit", x(p1(P.sl)), typeof B[0] === "string" ? B[0] : B[0] + " %")}${row("In profit", x(p1(P.win)), B[1] + " %")}${row("Lost to the bid–ask, % of the money bought", x(P.lost.toFixed(2) + " %"), "room " + B[2].toFixed(2) + " %")}${row("₹ / call", P.n ? `<span class="${P.m > 0 ? "fOk" : P.m < 0 ? "fNo" : ""}">${rs0(P.m / P.n)}</span>` : "-", "-")}${row("t (✅ from 2 on)", P.days > 1 ? P.t.toFixed(1) : "-", "-")}${P.ok === "luck" ? row("At this pace ✅ after about", P.need > 1000 ? "> 1,000 days" : P.need + " days", "-") : ""}</tbody></table></div>
      <small>A verdict comes after ${PROOF.MIN} days, ✅ after ${PROOF.OK} at the earliest.${P.nf ? ` NOT FOUND: the bid–ask of ${P.nf} closed call(s), not counted here.` : ""} ${k === 5 || ONE ? "Backtest: 5 years, without the bid–ask; room = its profit in % of the money bought" : "Backtest: 2025-26, without the bid–ask; room = its profit from 24-Jun to 23-Dec-2026"}, so the bid–ask must stay below it.</small></div>`;
  }
  const stRule = () => ruleBox("Stocks · monthly option", [["Score", "10 of 10 checks"], ["Nifty today", "0.5 % or more with the call"], ["Share's index", "not against the call"], ["SL", "auto 10–15 %, by the share's 15-min candles"], ["SL after the call", "not moved"], ["Sold", "1:2, SL or 15:15"], ["Calls a day", `only the first ${ST.DAY}`]]);
  const ruleBox = (t, R) => `<div class="fBox"><div class="fHead">🎯 The rule <small>${t}</small></div>${R.map(([a, b]) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:12px"><span>${a}</span><b style="text-align:right">${b}</b></div>`).join("")}</div>`;
  const nxRule = () => ruleBox("Nifty 50 · weekly option", [["Candles", "Dhan (else Yahoo); last one missing = no call"], ["When", "10:00–14:00, first 5 min of a candle"], ["Direction", "7 of 8 checks, EMA, Supertrend, RSI"], ["Yesterday", "closed with the call"], ["Today's range", "60 % or more of a usual day"], ["SL", "auto 5–15 %, by Nifty's 15-min candles"], ["SL after the call", "not moved"], ["Sold", "1:2, SL or 15:15"]]);
  // what became of every ⭐⭐⭐ call that was watched for the 5 minutes
  function hsBox(L) {
    const W = L.filter(e => e.hs), n = f => W.filter(f).length, row = (a, b) => `<div class="btR" style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:12px"><span>${a}</span><b>${b}</b></div>`; if (!W.length) return "";
    return `<div class="fBox"><div class="fHead">The 5 minutes <small>⭐⭐⭐ calls watched</small></div>${row("Bought", n(hsOn))}${row("Fell below the call's price", n(e => e.status === "DIPPED"))}${row("Waiting now", n(e => e.status === "WAITING" && e.day === istDate()))}${row("Not followed closely enough, or already at 1:2", n(e => /^NOT /.test(e.status) || e.status === "WAITING" && e.day !== istDate()))}</div>`;
  }
  function stats(list) {
    const done = list.filter(isDone);
    const n = done.length, c = st => done.filter(e => e.status === st).length;
    const t1 = c("T1") + c("T2") + c("TRAIL"), r = done.reduce((s, e) => s + (e.r || 0), 0);
    return { n, signals: list.length, t1: n ? t1 / n * 100 : null, t2: n ? c("T2") / n * 100 : null, sl: n ? c("SL") / n * 100 : null, sq: n ? c("SQ OFF") / n * 100 : null,
      avgR: n ? r / n : null, exp: list.filter(e => e.status === "EXPIRED").length };
  }
  const LOG_PARTS = [["📋 Option chain · BUY CE / PE", e => e.src !== "scr"], ["🔎 Screener · BUY CE / PE", e => e.src === "scr" && !e.ds && !e.ts && !e.hs && !e.nx], ["⭐ calls · book at 1:2", e => !!e.pk && !e.ds], ["⭐⭐ calls · book at 1:3", e => !!e.ds], ["⭐⭐⭐ calls · trailing SL till 1:4", e => !!e.ts], [hsName(" calls · bought after 5 minutes"), hsOn], ["📊 INDEX calls · Nifty 50 weekly · trailing SL till 1:4", e => !!e.nx]];
  function renderLog() {
    const v = LV.view; if (!v || v.classList.contains("hidden")) return;
    if (!CAPS && !capTry) capLoad().then(ok => { if (ok) renderLog(); });
    const L = logLoad().slice().reverse(), today = istDate(), wk = istDate(new Date(Date.now() - 6 * 86400000));
    const pct = x => x === null ? "-" : x.toFixed(0) + " %";
    const row = (name, list) => { const s = stats(list); return `<tr><td>${name}</td><td>${s.signals}</td><td>${s.n}</td><td class="fOk">${pct(s.t1)}</td><td class="fNo">${pct(s.sl)}</td><td>${pct(s.sq)}</td><td>${s.avgR === null ? "-" : (s.avgR >= 0 ? "+" : "") + s.avgR.toFixed(2)}</td></tr>`; };
    const part = ([title, f]) => {
      const K = L.filter(f);
      return `<div class="fBox"><div class="fHead">${title}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Closed</th><th>Target</th><th>SL</th><th>15:15</th><th>Avg R</th></tr></thead><tbody>
        ${row("Today", K.filter(e => e.day === today))}${row("7 days", K.filter(e => e.day >= wk))}${row("All", K)}${row("New rule", K.filter(e => e.bk || e.bx))}</tbody></table></div></div>`;
    };
    const cls = st => /T2|T1|TRAIL/.test(st) ? "fBuy" : st === "SL" ? "fSell" : /ACTIVE|PENDING/.test(st) ? "fWatch" : "fNone";
    const item = e => `<div class="lRow"><b>${esc(e.sym)} ${esc(e.strike)} ${esc(e.type)}${e.nx ? NX_BADGE : e.hs ? HS_BADGE : e.ts ? TS_BADGE : e.ds ? DS_BADGE : ""}</b><small>${esc(e.day.slice(5).split("-").reverse().join("-"))} ${esc(istHM(new Date(e.t * 1000)))}${/^[LMS]$/.test(capOf(e)) ? " · " + { L: "Large", M: "Mid", S: "Small" }[capOf(e)] : ""}</small>${(v => v == null ? "" : `<small class="${v > 0 ? "fOk" : "fNo"}" style="margin-left:auto;font-weight:700">${rs0(v)}</small>`)(netOf(e))}
      <span>${f2(e.entry)} · <span class="fNo">${f2(e.sl)}${slPct(e.entry, e.sl)}</span> · <span class="fOk">${e.b2 ? f2(e.t2) : e.ts || e.hs || e.nx ? (e.l1 ? [e.l1] : []).concat([e.l2, e.l3, e.t2]).map(f2).join(" / ") : e.bk || e.bx ? f2(tgt(e)) : f2(e.t1) + " / " + f2(e.t2)}</span>${(e.ts || e.hs || e.nx) && e.tsl ? ` · SL → ${f2(e.tsl)}` : ""}</span>
      ${e.nr ? `<small>${nrText(e.nr)}</small>` : ""}${ONE && MNY.line(e) ? `<small>${MNY.line(e)}</small>` : ""}
      <i class="${cls(e.status)}">${esc((e.bk || e.bx) && /^T[12]$/.test(e.status) ? "TARGET" : stale(e) ? "NOT WATCHED" : e.status)}${e.r != null && isDone(e) ? ` ${e.r >= 0 ? "+" : ""}${e.r}R` : ""}</i></div>`;
    const rm = relayMode(), lb = rm ? relay.busy : LV.busy, bt = window.mzFnoBt, bd = rm ? relay.data || {} : null;
    // 23-Dec-2026 (user): the Log is a page of tiles, each opens its own part (all in one page was too long): key: [name, line on the tile, what it opens]
    const days = K => { const m = new Map(); K.slice(0, 200).forEach(e => { if (!m.has(e.day)) m.set(e.day, []); m.get(e.day).push(e); });
      return `<div class="fBox"><div class="fHead">Calls</div>${[...m].map(([d, x], i) => `<details class="fDay" ${i ? "" : "open"}><summary>${esc(d.split("-").reverse().join("-"))} · ${x.length}</summary>${x.map(item).join("")}</details>`).join("") || "<small>-</small>"}</div>`; };
    const tile = K => { const t = K.filter(e => e.day === today); return `<span>${t.length} today</span><small>${K.length} in all</small>`; };
    const pages = {}; [["star3", 4, ONE ? "⭐⭐⭐ Stocks strategy" : "⭐⭐⭐ Calls"], ["star35", 5, hsName(" Calls")], ["nx", 6, "🎯 Nifty strategy"]].filter(x => !ONE || x[0] !== "star35").forEach(([k, i, name]) => { const K = L.filter(LOG_PARTS[i][1]); pages[k] = [name, tile(K), () => (i === 6 ? nxRule() : ONE && i === 4 ? stRule() : "") + proofBox(K, i === 6 ? 5 : i === 5 ? 4 : 3) + (i === 6 || ONE ? "" : part(LOG_PARTS[i])) + (i === 5 ? hsBox(L) : "") + (i > 1 ? netBox(K, today, wk, i === 6) : "") + days(K)]; });
    { const pt = !rm && window.mzPaper && mzPaper.tile(); if (pt) { pages.paper = ["🤖 Paper robot", pt, () => (ONE ? MNY.box() : "") + mzPaper.page()]; } }
    // 26-Dec-2026 (user): tiles not needed any more are gone (Study, Dhan 6 months, Live or backtest?, Make 1:2 pay, Why SL, ⭐⭐⭐ Backtest): not needed any more. Their code and the data on the phone stay
    if (bt) { const ixb = window.mzIxBt && mzIxBt.tile(rm); if (ixb) { pages.ix = [ONE ? "📊 Nifty backtest" : "📊 Index backtest", ixb, () => (ONE ? MNY.box() : "") + mzIxBt.page()]; if (ONE && window.mzStBt) pages.sb = ["📊 Stocks backtest", mzStBt.tile(), () => MNY.box() + mzIxBt.page("S")]; if (ONE && window.mzAll) pages.al = ["🔬 All shares", mzAll.tile(), () => mzAll.page()]; if (ONE && window.mzEarly) pages.er = ["🕤 Before 10", mzEarly.tile(), () => mzEarly.page()]; if (ONE && window.mzMexp) pages.mx = ["📅 Expiry day", mzMexp.tile(), () => mzMexp.page()]; } }
    v.innerHTML = `<div class="fBar"><button type="button" data-act="logupd" class="scrGo" ${lb ? "disabled" : ""}>${lb ? "…" : rm ? "⟳ Reload" : "⟳ Update results"}</button>
        <span class="fStatus scrStat"><span>${L.filter(e => e.ts || e.nx || hsOn(e)).length} calls</span><span class="mzInfoNote fRules" data-info-for="#${v.id} .scrStat">${esc(logRules())}</span></span>
        ${rm ? "" : `<button type="button" data-act="logclr" class="scrGo" title="Clear">🗑</button>`}</div>
      ${!rm && native() && !pages[LV.page] ? (ONE ? MNY.box() : "") + (window.mzDhan ? mzDhan.box() : "") + sumBox() : ""}
      ${pages[LV.page] ? `<div class="fBar"><button type="button" data-log="" class="scrGo fLogBack">← Log</button><b class="fLogT">${pages[LV.page][0]}</b></div>${pages[LV.page][2]()}` : `<div class="fLogG">${Object.entries(pages).map(([k, x]) => `<button type="button" class="fLogTile" data-log="${k}"><b>${x[0]}</b>${x[1]}</button>`).join("")}</div>`}`;
    if (window.mzInfoAttach) window.mzInfoAttach(v);
  }
  // ---------- 📊 Study: which checks, scores, times and sides really worked (closed calls only) ----------
  const STUDY_MIN = 20;   // fewer closed calls than this in a row = too few to judge
  const CK_NAME = { vwap: "VWAP", ema: "EMA 9/21", st: "Supertrend", rsi: "RSI", macd: "MACD", orb: "Opening range", piv: "Pivot", rvol: "Volume", d20: "Daily EMA 20", nifty: "Nifty" };
  const SLOTS = [["10:30", "09:30–10:30"], ["12:00", "10:30–12:00"], ["13:30", "12:00–13:30"], ["99", "13:30–14:45"]];
  const slotOf = e => { const hm = istHM(new Date(e.t * 1000)); return (SLOTS.find(x => hm < x[0]) || SLOTS[3])[1]; };
  function studyHtml(L) {
    const all0 = L.filter(isDone), closed = all0.filter(e => e.bk || e.bx), done = closed.filter(e => !e.ds && !e.ts && !e.hs && !e.nx);   // a ⭐⭐ call is the same option as its ⭐ call: only in its own table. 25-Dec-2026: only calls with one clear exit (bk) - before 24-Dec a call that touched 1:1 and fell to SL counted as profit
    const head = `<div class="fHead">📊 Study <small>${done.length} closed call(s)</small></div>`;
    if (!done.length) return `<div class="fBox">${head}<small>No closed call since 24-Dec-2026 yet - the study fills as calls close (⟳ Update results).</small></div>`;
    const pct = x => x === null ? "-" : x.toFixed(0) + " %";
    const row = (name, list) => { const s = stats(list), few = s.n < STUDY_MIN, z = netStats(list), m = z.n ? z.tot / z.n : null;
      return `<tr${few ? ' style="opacity:.55"' : ""}><td style="white-space:normal">${esc(name).replace("⭐⭐⭐½", HS_ICON)}</td><td>${s.n}</td><td class="fOk">${pct(s.t1)}</td><td class="fNo">${pct(s.sl)}</td><td>${s.avgR === null ? "-" : (s.avgR >= 0 ? "+" : "") + s.avgR.toFixed(2)}</td><td class="${m > 0 ? "fOk" : m < 0 ? "fNo" : ""}">${m === null ? "-" : rs0(m)}</td></tr>`; };
    const table = (title, rows) => rows.length ? `<div class="fSub">${title}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Closed</th><th>Target</th><th>SL</th><th>Avg R</th><th>₹ / call</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>` : "";
    const groups = (key) => { const m = new Map(); done.forEach(e => { const k = key(e); if (k === undefined || k === null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(e); }); return [...m.entries()]; };
    const out = [];
    out.push(table("All", [row("All closed calls", done)]));
    // 18-Dec-2026: ⭐ Pick and the option's Greeks at the call (Screener calls from 18-Dec-2026 - older calls have no Greeks)
    const pkL = done.filter(e => e.src === "scr" && e.day >= PICK.FROM_DAY);
    if (pkL.length) {
      out.push(table("All checks passed (1:2)", [row("Yes", pkL.filter(e => e.pk)), row("No", pkL.filter(e => !e.pk))]));
      // 23-Dec-2026: ⭐⭐ against the ⭐ calls of the same days - does taking out the low-volatility shares help, and do the farther targets pay?
      const dsL = closed.filter(e => e.ds), pkS = pkL.filter(e => e.pk && !e.idx && e.hv > 0 && e.hvm > 0);
      if (dsL.length) out.push(table("⭐⭐ (rules of 23-Dec-2026)", [row("⭐⭐", dsL), row("the same calls · 1:2", pkS.filter(e => e.hv >= e.hvm)), row("low volatility, left out", pkS.filter(e => e.hv < e.hvm))]));
      { const tsL = closed.filter(e => e.ts), hsL = closed.filter(hsOn), hk = new Set(hsL.map(e => e.key.slice(0, -2))), ks = new Set(tsL.map(e => e.key.slice(0, -2))); if (tsL.length) out.push(table("⭐⭐⭐ (rules of 25-Dec-2026)", [row("⭐⭐⭐ · trailing SL", tsL), row("⭐⭐⭐½ · after 5 min", hsL), row("… the same calls as ⭐⭐⭐", tsL.filter(e => hk.has(e.key.slice(0, -2)))), row("⭐⭐⭐ that fell below", tsL.filter(e => L.some(x => x.hs && x.status === "DIPPED" && x.key === e.key.slice(0, -1) + "4"))), row("the same calls · 1:2", pkL.filter(e => ks.has(e.key))), row("the calls left out · 1:2", pkL.filter(e => e.pk && !e.idx && e.day >= tsL.reduce((m, x) => x.day < m ? x.day : m, "9") && !ks.has(e.key)))])); }
      const pg = key => { const m = new Map(); pkL.forEach(e => { const k = key(e); if (k == null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(e); }); return [...m.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1); };
      out.push(table("Theta at the call (% of premium a day)", pg(e => e.thp == null ? null : e.thp < 2 ? "a < 2 %" : e.thp < 3.5 ? "b 2–3.5 %" : e.thp < 5 ? "c 3.5–5 %" : "d ≥ 5 %").map(([k, l]) => row(k.slice(2), l))));
      out.push(table("IV / HV 20 at the call", pg(e => e.iv == null || !e.hv ? null : e.iv / e.hv < 0.9 ? "a < 0.9×" : e.iv / e.hv < 1.1 ? "b 0.9–1.1×" : e.iv / e.hv < 1.3 ? "c 1.1–1.3×" : "d ≥ 1.3×").map(([k, l]) => row(k.slice(2), l))));
      out.push(table("Delta at the call", pg(e => e.dl == null ? null : Math.abs(e.dl) < 0.45 ? "a < 0.45" : Math.abs(e.dl) < 0.55 ? "b 0.45–0.55" : "c ≥ 0.55").map(([k, l]) => row(k.slice(2), l))));
      out.push(table("SL from", pg(e => e.lv === "greeks" ? "Greeks (share's SL)" : "fixed %").map(([k, l]) => row(k, l))));
    }
    out.push(table("Where from", groups(e => e.src === "scr" ? (e.idx ? "Screener · index" : "Screener · share") : "Option chain").map(([k, l]) => row(k, l))));
    out.push(table("Side", groups(e => "BUY " + e.type).map(([k, l]) => row(k, l))));
    out.push(table("Score", groups(e => e.score == null ? null : e.score + "/" + (e.of || 10)).sort((a, b) => parseInt(b[0]) - parseInt(a[0])).map(([k, l]) => row(k, l))));
    out.push(table("Entry time", groups(slotOf).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, l]) => row(k, l))));
    // every check: calls where it was ✓ against calls where it was ✗ (the 3 musts are always ✓ in a Screener call)
    const keys = [...new Set([].concat(...done.map(e => Object.keys(e.ck || {}))))];
    const ckRows = []; keys.forEach(k => { const y = done.filter(e => e.ck && e.ck[k] === 1), n = done.filter(e => e.ck && e.ck[k] === 0);
      if (!n.length) return; const nm = CK_NAME[k] || k; ckRows.push(row(nm + " ✓", y), row(nm + " ✗", n)); });
    out.push(table("Each check (✓ / ✗ at the call)", ckRows));
    out.push(table("Days to expiry", groups(e => e.dte == null ? null : e.dte <= 2 ? "0–2" : e.dte <= 7 ? "3–7" : e.dte <= 15 ? "8–15" : "> 15").map(([k, l]) => row(k, l))));
    return `<div class="fBox">${head}${out.join("")}<small>Greyed rows: fewer than ${STUDY_MIN} closed calls - too few to judge. Target = ended at a target or on the raised SL. Avg R = average profit / risk, before charges; ₹ / call = 1 lot after charges, not the bid–ask. Left out: ${all0.length - closed.length} calls before 24-Dec-2026 (counted too well then) and calls not read till 15:00.</small></div>`;
  }
  function logRules() {
    const end = `One exit for every call: everything booked at 1:2, the SL stays till then; 🎯 Nifty calls: SL 5–15 % by the market, not moved, all booked at 1:2; 15:15 square-off. Calls before 24-Dec-2026 were counted the old way (T1 or T2, whichever came last) - "New rule" leaves them out. R = profit / risk. R is before brokerage and tax; the ₹ figures are after all charges on 1 lot. Saved on this device (included in Backup & Restore).`;
    return (ONE ? "Option calls only: every call of the F&O Screener is saved once per day per strike. " : `Option calls only: every Option chain BUY CE / PE and every F&O Screener BUY CE / PE is saved once per day per strike. `) +
      `NSE gives no premium candles here, so the premium is checked each time its option chain is read (this F&O screen, a Screener scan, ⟳ Update results, the background scan); SL / T1 / T2 are judged on those readings only. Calls not seen again are NOT WATCHED and not counted. Each scan reads again every open call of the day, the ones read longest ago first. ⭐⭐⭐ calls are kept beside the Screener call with their own target and result. ` + end;
  }
  const logClear = () => { if (confirm("Clear the whole F&O log on this device?")) { logSave([]); renderLog(); } };

  // ================= live watch of the ⭐ calls (18-Dec-2026) =================
  // While a ⭐ call of today is PENDING / ACTIVE, the Android app keeps its background page open and calls bgWatch() every minute:
  // their option chain (premium) is read again. On any change the calls go to OneDrive and
  // the Moltrix Calls script is pinged, so Moltrix Edge posts T1 / T2 / SL / square-off within about a minute.
  const WATCH_UNTIL = "15:31";
  // 28-Dec-2026: only calls that are shown and sent (⭐⭐⭐ stocks, 🎯 Nifty). The first step's options (pk, not shown since 25-Dec-2026) were counted too: "2 call(s) open" with no call made
  const watched = e => (ONE ? e.ts || e.nx : e.pk || e.ds || e.ts || e.hs || e.nx) && !e.final && /^(PENDING|ACTIVE|WAITING)/.test(e.status || "");
  function watchList() {
    if (!marketOpen() || istHM() >= WATCH_UNTIL) return [];
    const d = istDate();
    return logLoad().filter(e => e.day === d && watched(e));
  }
  let watchBusy = false;
  async function bgWatch() {
    secWatch();
    const before = new Map(watchList().map(e => [e.key, e.status]));
    if (!before.size && dueNow() && !watchBusy) { watchBusy = true; try { await sendCalls(); } catch (x) {} finally { watchBusy = false; } return { left: dueNow() && istHM() < WATCH_UNTIL ? 1 : 0, moved: 0 }; }
    if (!before.size || watchBusy) return { left: before.size, moved: 0 };
    watchBusy = true;
    try {
      const pairs = new Map();
      logLoad().filter(e => before.has(e.key) && e.exp).forEach(e => pairs.set(e.sym + "\n" + e.exp, e));
      for (const e of pairs.values()) { try { await chainOnly(e.sym, e.exp); } catch (x) {} }   // logWatchOptions updates the Log
      hsTell();
      const moved = logLoad().filter(e => before.has(e.key) && e.status !== before.get(e.key));
      if (moved.length || dueNow()) { try { await sendCalls(); } catch (x) { mzErrAdd("Live watch → bots", String(x && x.message || x)); } }
      return { left: Math.max(watchList().length, dueNow() ? 1 : 0), moved: moved.length, at: istHM() };
    } finally { watchBusy = false; }
  }
  // the Moltrix Calls script's web app address + key: the script saves them in the OneDrive app folder (calls_ping.json)
  async function botPing() {
    if (!native()) return;
    let P = null; try { P = JSON.parse(localStorage.getItem("callsPing2") || "null"); } catch (e) {}
    if (!P || !P.url || !P.key || !/\/exec$/.test(P.url) || Date.now() - (P.at || 0) > 3600000) {   // only the web app's /exec address works
      const tok = await relayToken();
      const r = await fetch("https://graph.microsoft.com/v1.0/me/drive/special/approot:/calls_ping.json:/content", { headers: { Authorization: "Bearer " + tok } });
      if (!r.ok) return;   // the script has not saved it yet - the bots still read the file every 5 minutes
      P = Object.assign(await r.json(), { at: Date.now() });
      try { localStorage.setItem("callsPing2", JSON.stringify(P)); } catch (e) {}
      if (!/\/exec$/.test(P.url || "")) return;
    }
    await fetch(P.url + "?ping=" + encodeURIComponent(P.key), { method: "POST", mode: "no-cors", body: "ping" });
  }

  // ================= day-end summary for Moltrix Edge (18-Dec-2026) =================
  // After the market (from SUM.AT, the Android app wakes at 15:45): the day's ⭐ calls (the ones the bot posted) with entry, SL,
  // T1 / T2 and the result from the Log. 1 lot, amount (price × lot, full value - not margin) and profit / loss on 1 lot. From the call's result in the Log
  // (T2 / T1 / SL level, square-off price) - from 25-Dec-2026 the P / L is after all charges (total before charges below it), with the day by cap and the SL also in %. Drawn as a JPG on the phone, saved in the
  // OneDrive app folder (callsum_fno.jpg); the Moltrix Calls script sends it to the bot. Once a day.
  const SUM = { AT: "15:40", KEY: "callSumDone", META: "callSumMeta", WAIT: [20000, 60000] };
  // 23-Dec-2026: two summaries - ⭐ calls (callsum_fno.jpg) and ⭐⭐ calls (callsum_fno2.jpg)
  // 25-Dec-2026: two = 3: the ⭐⭐⭐ calls (callsum_fno3.jpg)
  const inSum = (e, two) => two === 5 ? !!e.nx : two === 4 ? hsOn(e) : two === 3 ? !!e.ts : two ? !!e.ds : !!e.pk && !e.ds;
  function sumRows(day, two) {
    return logLoad().filter(e => e.day === day && inSum(e, two)).sort((a, b) => a.t - b.t).map(e => {
      const lot = e.lot > 0 ? e.lot : null, st = e.status;
      const exit = exitOf(e);
      const traded = st !== "EXPIRED";
      return { e, lot, exit, traded, amt: traded && lot ? e.entry * lot : null,
        pl: !traded ? 0 : lot && exit != null ? (exit - e.entry) * lot : null,
        pct: !traded ? 0 : exit != null && e.entry ? (exit - e.entry) / e.entry * 100 : null };
    });
  }
  const inr = v => v == null || !isFinite(v) ? NF : (+v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // 18-Dec-2026: the full Moltrix logo (icon + wordmark + Durgesh lying on it) in the header - img/moltrix-logo-full-white.png (made from the .svg)
  // (index.html's mzLogoSym as a file, since an <img> / canvas cannot use the page's SVG symbols; the background scan page has none)
  // 25-Dec-2026: read as a file (PNG made from that SVG), not with an <img>: the app's background page does not load pictures, an <img> there never answers -
  // so the 15:45 summary never got finished and was only made when Moltrix was opened. Without the file (or after 8 seconds) the summary goes without the logo.
  const LOGO_FILE = "img/moltrix-logo-full-white.png";
  const loadImg = src => Promise.race([
    fetch(src).then(r => r.ok ? r.blob() : null).then(b => b ? createImageBitmap(b) : null).catch(() => null), new Promise(res => setTimeout(() => res(null), 8000))]);
  async function sumJpg(day, rows, two) {
    const logo = await loadImg(new URL(LOGO_FILE, location.href).href);
    const W = 1080, PAD = 28, RH = 84, TOP = 300, FOOT = 392, H = TOP + 56 + RH * rows.length + FOOT;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), F = "Roboto, 'Noto Sans', Arial, sans-serif";
    const txt = (t, x, y, sz, col, wt, al) => { g.font = (wt || "400") + " " + sz + "px " + F; g.fillStyle = col; g.textAlign = al || "left"; g.fillText(String(t), x, y); };
    g.fillStyle = "#0e1a2b"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#16263d"; g.fillRect(0, 0, W, 260);
    g.fillStyle = "#ff7a1a"; g.fillRect(0, 256, W, 4);
    const dd = day.split("-").reverse().join("-");
    if (logo) { const lw = 500, lh = lw * 335 / 747.1; g.drawImage(logo, PAD - 6, 128 - lh / 2, lw, lh); }
    txt(two === 5 ? "Moltrix Index" : "Moltrix Edge", W - PAD, 92, 44, "#ffffff", "700", "right");
    const nw = rows.some(x => x.e.bk);
    const sub = (two === 5 ? "🎯 Nifty strategy" : two === 4 ? " · 5 min" : two === 3 ? "⭐⭐⭐ Triple star" : two ? "⭐⭐ Double star" : "⭐ Single star") + (ONE && (two === 5 || two === 3) ? " · Target 1:2" : two >= 3 ? " · Trailing SL till 1:4" : nw ? two ? " · Target 1:3" : " · Target 1:2" : two ? " · T1 1:2" : " · T1 1:1");
    txt(sub, W - PAD, 138, 28, "#ff9a4d", "700", "right");
    if (two === 4) {      // ⭐⭐⭐ and a half star, drawn left of the text: its right half pale
      const sw = g.measureText("⭐").width, x = W - PAD - g.measureText(sub).width - sw;
      txt("⭐⭐⭐", x, 138, 28, "#ff9a4d", "700", "right");
      [[x, 1], [x + sw / 2, 0.25]].forEach(([l, al]) => { g.save(); g.beginPath(); g.rect(l, 100, sw / 2, 50); g.clip(); g.globalAlpha = al; txt("⭐", x, 138, 28, "#ff9a4d", "700"); g.restore(); });
    }
    txt("Day-end summary", W - PAD, 186, 26, "#b9c7dc", "400", "right");
    txt(dd + " · 1 lot each", W - PAD, 224, 26, "#b9c7dc", "400", "right");
    // columns: x = right edge for numbers (left for the first two)
    const C = [{ h: "#", x: PAD, al: "left" }, { h: "Option", x: PAD + 44, al: "left" }, { h: "Buy", x: 470, al: "right" },
      { h: "SL", x: 575, al: "right" }, { h: nw ? "Target" : "T1 / T2", x: 690, al: "right" }, { h: "Lot", x: 770, al: "right" }, { h: "Amount", x: 905, al: "right" }, { h: "Net P / L", x: W - PAD, al: "right" }];
    g.fillStyle = "#1d3150"; g.fillRect(0, TOP - 20, W, 56);
    C.forEach(k => txt(k.h, k.x, TOP + 17, 24, "#9fb3cf", "700", k.al));
    let y = TOP + 56, tAmt = 0, tPl = 0, tNet = 0, tChg = 0, byCap = {}, win = 0, loss = 0, none = 0, unk = 0;
    rows.forEach((r, i) => {
      const e = r.e;
      if (i % 2) { g.fillStyle = "#132238"; g.fillRect(0, y, W, RH); }
      const y1 = y + 36, y2 = y + 68;
      txt(i + 1, C[0].x, y1, 26, "#7f93b0");
      txt(`${e.sym} ${e.strike} ${e.type}`, C[1].x, y1, 27, "#ffffff", "700");
      txt(`exp ${e.exp || NF} · ${istHM(new Date(e.t * 1000))}`, C[1].x, y2, 21, "#8fd19e");
      txt(inr(e.entry), C[2].x, y1, 25, "#ffffff", "400", "right");
      txt(inr(e.sl), C[3].x, y1, 25, "#ff8a8a", "400", "right"); if (e.entry > 0 && e.sl > 0) txt(`−${((e.entry - e.sl) / e.entry * 100).toFixed(1)} %`, C[3].x, y2, 21, "#ff8a8a", "400", "right");
      if (e.bk) txt(inr(tgt(e)), C[4].x, y1, 25, "#8fd19e", "400", "right"); else txt(inr(e.t1), C[4].x, y1, 23, "#8fd19e", "400", "right"); if (!e.bk) txt(inr(e.t2), C[4].x, y2, 21, "#8fd19e", "400", "right");
      const nf = (x, col) => { txt("NOT", x, y1 - 4, 18, col || "#b9c7dc", "700", "right"); txt("FOUND", x, y1 + 18, 18, col || "#b9c7dc", "700", "right"); };   // narrow columns
      const res = e.status === "TRAIL" ? `SL at 1:${e.tk}` : e.bk && /^T[12]$/.test(e.status) ? "Target hit" : { T2: "T2 hit", T1: "T1 hit", SL: "SL hit", "SQ OFF": "Square-off", EXPIRED: "No entry", "NOT WATCHED": "Not watched" }[e.status] || String(e.status || NF);
      const last = C[C.length - 1].x, chg = r.traded && r.pl != null && r.lot && r.exit != null ? optCost(e.entry, r.exit, r.lot) : 0, v = r.pl == null ? null : r.pl - chg;
      if (r.lot) txt(r.lot, C[5].x, y1, 25, "#ffffff", "400", "right"); else nf(C[5].x);
      if (r.amt != null) txt(inr(r.amt), C[6].x, y1, 25, "#ffffff", "400", "right"); else if (r.traded) nf(C[6].x); else txt("-", C[6].x, y1, 25, "#ffffff", "400", "right");
      const plc = v == null ? "#b9c7dc" : v > 0 ? "#4cd37b" : v < 0 ? "#ff6b6b" : "#b9c7dc";
      if (v == null) txt(NF, last, y1, 20, "#b9c7dc", "700", "right"); else txt((v > 0 ? "+" : "") + inr(v), last, y1, 26, plc, "700", "right");
      txt(res + (r.pct != null && r.traded ? ` · ${r.pct > 0 ? "+" : ""}${r.pct.toFixed(1)} %` : ""), last, y2, 21, "#9fb3cf", "400", "right");
      if (!r.traded) none++; else if (v == null) unk++; else { tPl += r.pl; tChg += chg; tNet += v; const q = byCap[capOf(e)] || (byCap[capOf(e)] = [0, 0]); q[0]++; q[1] += v; if (r.amt != null) tAmt += r.amt; if (v > 0) win++; else if (v < 0) loss++; }
      y += RH;
    });
    g.fillStyle = "#ff7a1a"; g.fillRect(0, y + 10, W, 3);
    const plCol = tNet > 0 ? "#4cd37b" : tNet < 0 ? "#ff6b6b" : "#ffffff";
    txt("Total amount (traded calls)", PAD, y + 62, 28, "#b9c7dc"); txt("₹ " + inr(tAmt), W - PAD, y + 62, 30, "#ffffff", "700", "right");
    txt("Before charges", PAD, y + 100, 26, "#b9c7dc"); txt((tPl > 0 ? "+" : "") + "₹ " + inr(tPl), W - PAD, y + 100, 26, "#ffffff", "400", "right");
    txt("Charges", PAD, y + 134, 26, "#b9c7dc"); txt("-₹ " + inr(tChg), W - PAD, y + 134, 26, "#ffffff", "400", "right");
    txt("Net profit / loss after charges", PAD, y + 182, 30, "#ffffff", "700"); txt((tNet > 0 ? "+" : "") + "₹ " + inr(tNet), W - PAD, y + 182, 36, plCol, "700", "right");
    txt(`Profit ${win} · Loss ${loss} · No entry ${none}${unk ? " · result NOT FOUND " + unk : ""}`, PAD, y + 222, 24, "#9fb3cf");
    { const G = CAPN.filter(([k], i) => i < 3 || byCap[k]), w = (W - 2 * PAD) / G.length; g.fillStyle = "#16263d"; g.fillRect(0, y + 240, W, 84); G.forEach(([k, n], i) => { const q = byCap[k] || [0, 0], x = PAD + i * w; txt(`${n} · ${q[0]}`, x, y + 274, 22, "#9fb3cf"); txt(q[0] ? (q[1] > 0 ? "+" : "") + "₹ " + inr(q[1]) : "-", x, y + 308, 25, q[1] > 0 ? "#4cd37b" : q[1] < 0 ? "#ff6b6b" : "#ffffff", "700"); }); }
    txt("Amount = price × 1 lot (full value, not margin). Bid–ask not included. Cap: AMFI list.", PAD, y + 350, 20, "#7f93b0");
    txt("Educational only · not investment advice", PAD, y + 378, 20, "#7f93b0");
    return { url: c.toDataURL("image/jpeg", 0.9), n: rows.length, pl: tPl, net: tNet };
  }
  async function putJpg(name, dataUrl) {
    const b = atob(dataUrl.split(",")[1]), u8 = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
    const tok = await relayToken();
    const r = await fetch(`https://graph.microsoft.com/v1.0/me/drive/special/approot:/${name}:/content`, { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "image/jpeg" }, body: u8 });
    if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
  }
  // 18-Dec-2026: what the last attempt did, shown on the Log screens (📊 Day-end summary) with a "Send now" button
  const sumNote = t => { try { localStorage.setItem("callSumNote", JSON.stringify({ at: Date.now(), t })); } catch (e) {} };
  let sumBusy = false;
  async function eodSummary(force) {
    if (!native() || sumBusy) return null;
    const day = istDate(), p = istParts();
    if (!force && (p.weekday === "Sat" || p.weekday === "Sun" || istHM() < SUM.AT)) return null;
    let done = ""; try { done = localStorage.getItem(SUM.KEY) || ""; } catch (e) {}
    if (!force && done === day) return null;
    sumBusy = true;
    sumNote("making…");
    try {
      logCloseOptions();
      await capLoad();
      const meta = { day, at: Date.now() };
      const lots = new Map();   // calls logged before 18-Dec's update have no lot yet
      for (const e of logLoad().filter(e => e.day === day && (e.pk || e.ds || e.ts || e.hs || e.nx) && !(e.lot > 0))) { const l = await lotOf(e.sym, e.exp).catch(() => null); if (l) lots.set(e.key, l); }
      if (lots.size) { const L = logLoad(); L.forEach(e => { if (lots.has(e.key)) e.lot = lots.get(e.key); }); logSave(L); }      // read again: the Log may have changed meanwhile
      for (const [k, two] of [["fno3", 3], ["fno4", 4], ["fno5", 5]]) {
        const rows = sumRows(day, two);
        if (!rows.length) { meta[k] = { day, n: 0 }; continue; }
        const j = await sumJpg(day, rows, two);
        await putJpg(`callsum_${k}.jpg`, j.url);
        meta[k] = { day, n: j.n, pl: Math.round(j.pl * 100) / 100, net: Math.round(j.net * 100) / 100, at: meta.at };   // pl stays before charges: an older bot script writes "charges not included" beside it
          // at: the bot sends each making once
      }
      try { localStorage.setItem(SUM.META, JSON.stringify(meta)); localStorage.setItem(SUM.KEY, day); } catch (e) {}
      sumNote(`made: ⭐⭐⭐ ${meta.fno3.n} call(s), ${ONE ? "" : `⭐⭐⭐½ ${meta.fno4.n} call(s), `}NIFTY ${meta.fno5.n} call(s)${meta.fno3.n || meta.fno4.n || meta.fno5.n ? " - sent to OneDrive" : " - nothing to send today"}`);
      return meta;
    } catch (e) { sumNote("⚠️ " + String(e && e.message || e)); throw e; }
    finally { sumBusy = false; }
  }
  // 25-Dec-2026: make + send. "Done today" is kept only when it has really been sent (it was set before the sending: a failed sending was never tried again).
  // tries: again after 20 s and 60 s. The app and its background page do not make it at the same time (LOCK, 3 minutes).
  async function sumRun(tries) {
    const LOCK = "callSumLock", t = () => { try { return +localStorage.getItem(LOCK) || 0; } catch (e) { return 0; } };
    if (Date.now() - t() < 180000) return null;
    for (let i = 0; ; i++) {
      try { localStorage.setItem(LOCK, String(Date.now())); } catch (e) {}
      try { const m = await eodSummary(); if (m) { await relayPush(); await botPing().catch(() => {}); } try { localStorage.removeItem(LOCK); } catch (e) {} return m; }
      catch (e) {
        try { localStorage.removeItem(SUM.KEY); localStorage.removeItem(LOCK); } catch (x) {}
        sumNote("⚠️ not sent: " + String(e && e.message || e));
        if (i + 1 >= (tries || 1)) throw e;
        await new Promise(r => setTimeout(r, SUM.WAIT[i] || 60000));
      }
    }
  }
  // Moltrix opened (or shown again) after 15:40 and today's summary not sent yet: it is made then, also without opening the Log
  let sumTry = 0;
  function sumOnOpen() {
    if (!native() || document.visibilityState !== "visible" || istHM() < SUM.AT || Date.now() - sumTry < 300000) return;
    const d = istDate(); let done = ""; try { done = localStorage.getItem(SUM.KEY) || ""; } catch (e) {}
    if (done === d || !(sumRows(d, 3).length || sumRows(d, 4).length || sumRows(d, 5).length)) return;
    sumTry = Date.now(); sumRun(1).then(m => { if (m) renderLog(); }).catch(e => mzErrAdd("Day-end summary", String(e && e.message || e)));
  }
  async function sumSendNow() {   // the "📊 Send now" button: make it again and ping the bots
    try { const m = await eodSummary(true); if (m) { await relayPush(); await botPing().catch(() => {}); } }
    catch (e) { mzErrAdd("Day-end summary", String(e && e.message || e)); }
    renderLog();
  }
  function sumBox() {
    let n = null; try { n = JSON.parse(localStorage.getItem("callSumNote") || "null"); } catch (e) {}
    const when = n && n.at ? new Date(n.at).toLocaleString("en-GB", { timeZone: FNO_CFG.TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    return `<div class="fBar"><span class="fStatus"><span>📊 Day-end summary: ${n ? esc(when + " · " + n.t) : "not made yet (made after " + SUM.AT + ")"}</span></span>
      <button type="button" data-act="sumsend" class="scrGo" ${sumBusy ? "disabled" : ""}>${sumBusy ? "…" : "📊 Send now"}</button></div>`;
  }

  // ================= SCREENER =================
  // all F&O stocks → option calls only (BUY CE on the up side, BUY PE on the down side, ATM premium levels), after 10 checks on
  // Yahoo 15-min candles (mirrored for the down side).
  const SCR_CFG = {
    SIGNAL_SCORE: 6, RSI_UP: [55, 75], RSI_DN: [25, 45], RSI_MAX: 80, RSI_MIN: 20, RVOL_MIN: 1.5, ATR_MULT: 1.5, ENTRY_BUFFER: 0.0005,
    WINDOW: ["09:30", "14:45"], RESCAN_MIN: 15, PARALLEL: 4, TF: 900
  };
  const SCRS = {
    fno: { name: "F&O", index: "SECURITIES IN F&O", per: 20, optTop: 8, mk: "in", lists: [["SECURITIES IN F&O"]] }
  };
  const mkScr = w => ({ w, busy: false, at: 0, done: 0, total: 0, universe: 0, list: [], idx: [], nifty: null, err: "", timer: 0, bg: false, evalP: null, view: null });
  const SC = { fno: mkScr("fno") };
  async function listOf(index) {
    const errs = [];
    for (const ep of ["equity-stockIndex", "equity-stockIndices"]) {
      try { const j = await nse(`/api/${ep}?index=${encodeURIComponent(index)}`); const d = (j && j.data || []).filter(x => x && x.symbol && !/\s/.test(x.symbol) && x.priority !== 1); if (d.length > 20) return d; errs.push(ep + ": " + d.length + " of " + ((j && j.data) || []).length + " rows"); }
      catch (e) { errs.push(ep + ": " + String(e.message || e).replace(/^NSE: /, "")); }
    }
    throw new Error(index + " (" + errs.join(", ") + ")");
  }
  // the scan's shares: the first list (or set of lists) NSE gives; every failed try is shown in the error
  async function universe(S) {
    const errs = [];
    const C = SCRS[S.w];
    for (const set of C.lists) {
      const all = new Map(), got = [];
      for (const ix of set) {
        S.loading = ix; renderScrProgress(S);
        try { (await listOf(ix)).forEach(q => all.set(q.symbol, q)); got.push(ix); } catch (e) { errs.push(e.message); }
      }
      if (all.size > 20) { S.src = got.join(" + "); return [...all.values()]; }
    }
    throw new Error("NSE list NOT FOUND - " + errs.join(" · "));
  }
  // step 1 (one NSE list): up side = up today, above open, upper 40 % of today's range; down side = the mirror
  function prefilter(list, per) {
    const R = list.map(q => {
      const lp = num(q.lastPrice), op = num(q.open), hi = num(q.dayHigh), lo = num(q.dayLow), pc = num(q.previousClose), ch = num(q.pChange);
      if ([lp, op, hi, lo, pc, ch].some(v => v === null) || hi <= lo) return null;
      const pos = (lp - lo) / (hi - lo);
      if (lp > op && lp > pc && ch > 0 && pos >= 0.6) return { symbol: q.symbol, lp, ch, pos, side: 1, rank: ch + 2 * pos };
      if (lp < op && lp < pc && ch < 0 && pos <= 0.4) return { symbol: q.symbol, lp, ch, pos, side: -1, rank: -ch + 2 * (1 - pos) };
      return null;
    }).filter(Boolean);
    const top = s => R.filter(x => x.side === s).sort((a, b) => b.rank - a.rank).slice(0, per || 20);
    return top(1).concat(top(-1));
  }
  function wilder(arr, n) { let a = null; return arr.map((x, i) => { if (i < n - 1) return null; if (a === null) { a = arr.slice(0, n).reduce((s, v) => s + v, 0) / n; return a; } a = (a * (n - 1) + x) / n; return a; }); }
  function atrOf(B, n) { const tr = B.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - B[i - 1].c), Math.abs(b.l - B[i - 1].c)) : b.h - b.l); return wilder(tr, n); }
  function rsiOf(c, n) {
    if (c.length <= n) return null;
    let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n;
    for (let i = n + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; }
    return l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  function superTrend(B, n, m) {
    const atr = atrOf(B, n); let fu = null, fl = null, dir = 1;
    B.forEach((b, i) => {
      if (atr[i] === null) return;
      const mid = (b.h + b.l) / 2, bu = mid + m * atr[i], bl = mid - m * atr[i], pc = i ? B[i - 1].c : b.c;
      const nu = fu === null || bu < fu || pc > fu ? bu : fu, nl = fl === null || bl > fl || pc < fl ? bl : fl;
      if (fu !== null) dir = dir === 1 ? (b.c < fl ? -1 : 1) : (b.c > fu ? 1 : -1);
      fu = nu; fl = nl;
    });
    return atr[atr.length - 1] === null ? null : { dir, line: dir === 1 ? fl : fu };
  }
  function days(B, mk) { mk = mk || MK.in; const m = new Map(); B.forEach(b => { const d = mDay(mk, b.t); if (!m.has(d)) m.set(d, []); m.get(d).push(b); }); return [...m.entries()].map(([d, bs]) => ({ d, bs, h: Math.max(...bs.map(x => x.h)), l: Math.min(...bs.map(x => x.l)), c: bs[bs.length - 1].c })); }
  // 25-Dec-2026: in market hours the newest finished candle must be there (it ended at most 15 minutes ago, 3 more allowed): with late data the checks would
  // judge an older price than the backtest does
  // 27-Dec-2026 (user): live, no more minutes are allowed: without the candle that has just ended there is no call (the backtest's replay, clock, stays as it was)
  const slotNow = () => Math.floor(nowMs() / 1000 / SCR_CFG.TF) * SCR_CFG.TF;
  const lateBars = (B, m) => mOpen(m) && mHM(m) >= m.win[0] && (clock ? nowMs() / 1000 - (B[B.length - 1].t + SCR_CFG.TF) > SCR_CFG.TF + 180 : B[B.length - 1].t + SCR_CFG.TF < slotNow());
  function niftyBias(bars, mk) {
    if (!bars) return { up: null, dn: null, txt: NF };
    const B = bars.filter(b => b.t + SCR_CFG.TF <= nowMs() / 1000); if (B.length < 25) return { up: null, dn: null, txt: NF }; if (lateBars(B, mk || MK.in)) return { up: null, dn: null, txt: "late data" };
    const c = B.map(b => b.c), L = c.length - 1, e9 = ema(c, 9)[L], e21 = ema(c, 21)[L], D = days(B, mk), pdc = D.length > 1 ? D[D.length - 2].c : null;
    const up = c[L] > e21 && e9 > e21 && (pdc === null || c[L] > pdc), dn = c[L] < e21 && e9 < e21 && (pdc === null || c[L] < pdc);
    return { up, dn, txt: `${c[L].toFixed(2)} → ${up ? "UP" : dn ? "DOWN" : "MIXED"}` };
  }
  // the 10 checks for one side (1 = up / long, -1 = down / short) on finished 15-min candles
  // ix (25-Dec-2026, index backtest): an index has no volume - VWAP is not asked for as a must, and 7 of the 8 checks left are needed
  function tenChecks(bars, nb, side, m, ix) {
    if (!bars) return null;
    m = m || MK.in;
    const s = side === -1 ? -1 : 1, up = s > 0, C = SCR_CFG;
    const B = bars.filter(b => b.t + C.TF <= nowMs() / 1000 && b.o != null);
    if (B.length < 40) return null;
    const D = days(B, m); if (D.length < 2) return null;
    const T = D[D.length - 1], P = D[D.length - 2], tb = T.bs, last = B[B.length - 1], L = B.length - 1;
    // 18-Dec-2026: HV 20 = the share's own volatility (yearly %, 252 days) from up to 20 finished days - set against the option's IV
    const dc = D.slice(0, -1).map(d => d.c).slice(-21); let hv = null;
    if (dc.length >= 11) { const lr = dc.slice(1).map((x, i) => Math.log(x / dc[i])), mu = lr.reduce((s, x) => s + x, 0) / lr.length; hv = Math.sqrt(lr.reduce((s, x) => s + (x - mu) * (x - mu), 0) / (lr.length - 1) * 252) * 100; }
    const c = B.map(b => b.c), e9 = ema(c, 9)[L], e21 = ema(c, 21)[L];
    let pv = 0, vv = 0; tb.forEach(b => { if (b.v) { pv += (b.h + b.l + b.c) / 3 * b.v; vv += b.v; } });
    const vwap = vv ? pv / vv : null, st = superTrend(B, 10, 3), rsi = rsiOf(c, 14);
    const m12 = ema(c, 12), m26 = ema(c, 26), macd = c.map((x, i) => m12[i] - m26[i]), sig = ema(macd, 9), hist = macd.map((x, i) => x - sig[i]);
    const orx = tb.length >= 2 ? (up ? tb[0].h : tb[0].l) : null;
    const piv = (P.h + P.l + P.c) / 3, r1 = 2 * piv - P.l, r2 = piv + (P.h - P.l), s1 = 2 * piv - P.h, s2 = piv - (P.h - P.l);
    const slot = mSlot(m, last.t), same = D.slice(-5, -1).map(d => (d.bs.find(b => mSlot(m, b.t) === slot) || {}).v).filter(v => v), avgV = same.length ? same.reduce((a, v) => a + v, 0) / same.length : null;
    const rv = avgV ? last.v / avgV : null;
    const dEma = ema(D.map(d => d.c), 20)[D.length - 1];
    const gt = (a, b) => up ? a > b : a < b, rr = up ? C.RSI_UP : C.RSI_DN;
    const chk = [];
    const add = (k, name, ok, txt) => chk.push({ k, name, ok, txt });
    add("vwap", "VWAP", vwap === null ? null : gt(last.c, vwap), vwap === null ? NF : vwap.toFixed(2));
    add("ema", "EMA 9/21", gt(e9, e21), `${e9.toFixed(1)} / ${e21.toFixed(1)}`);
    add("st", "Supertrend", st ? st.dir === s : null, st ? (st.dir === 1 ? "UP " : "DOWN ") + st.line.toFixed(2) : NF);
    add("rsi", "RSI", rsi === null ? null : rsi >= rr[0] && rsi <= rr[1], rsi === null ? NF : rsi.toFixed(1));
    add("macd", "MACD", up ? hist[L] > 0 && hist[L] > hist[L - 1] : hist[L] < 0 && hist[L] < hist[L - 1], hist[L].toFixed(2));
    add("orb", "Opening range", orx === null ? null : gt(last.c, orx), orx === null ? NF : (up ? "ORH " : "ORL ") + orx.toFixed(2));
    add("piv", "Pivot", gt(last.c, piv), "P " + piv.toFixed(2));
    add("rvol", "Volume", rv === null ? null : rv >= C.RVOL_MIN && gt(last.c, last.o), rv === null ? NF : rv.toFixed(2) + "×");
    add("d20", "Daily EMA 20", gt(last.c, dEma), dEma.toFixed(2));
    add("nifty", "Nifty", nb ? (up ? nb.up : nb.dn) : null, nb ? nb.txt : NF);
    const score = chk.filter(x => x.ok === true).length, must = (ix ? ["ema", "st"] : ["vwap", "ema", "st"]).every(k => chk.find(x => x.k === k).ok === true);
    const hm = mHM(m), today = T.d === mDate(m), late = lateBars(B, m), inWin = today && !late && mOpen(m) && hm >= m.win[0] && hm <= m.win[1];
    const out = { side: s, chk, score, last: last.c, at: mSlot(m, last.t + C.TF), t: last.t + C.TF, today, rsi, rv, hv, go: null };
    const extreme = rsi !== null && (up ? rsi > C.RSI_MAX : rsi < C.RSI_MIN);
    if (score >= (ix ? 7 : C.SIGNAL_SCORE) && must && !extreme) {
      out.go = inWin ? "now" : "later";
      out.signal = (up ? "BUY" : "SELL") + (inWin ? "" : late ? " setup (candles are late)" : " setup (outside entry time)");
      const atr = atrOf(B, 14)[L];
      if (atr) {
        const tk = v => mTick(m, v);
        const e = up ? tk(last.h * (1 + C.ENTRY_BUFFER)) : tk(last.l * (1 - C.ENTRY_BUFFER));
        const sl = tk(e - s * C.ATR_MULT * atr), risk = Math.abs(e - sl);
        Object.assign(out, { entry: e, sl, t1: tk(e + s * risk), t2: tk(e + s * 2 * risk), riskPct: risk / e * 100 });
        const blk = up ? [P.h, r1, r2].filter(x => x > e && x < out.t1).sort((a, b) => a - b)[0]
          : [P.l, s1, s2].filter(x => x < e && x > out.t1).sort((a, b) => b - a)[0];
        if (blk) out.block = blk;
      }
    } else out.signal = score >= 4 ? "WATCH" : "NO TRADE";
    if (out.signal === "WATCH") out.miss = chk.filter(x => x.ok !== true).map(x => x.name);
    return out;
  }
  // the F&O call: ATM CE (up) or ATM PE (down) of the nearest expiry (the next one when it expires today or tomorrow)
  const expCache = new Map();
  // 18-Dec-2026: an option losing more than PICK.THETA_MAX_PCT % of its premium a day (theta) is too costly to buy - then the next
  // expiry's ATM is taken. SL = the share's SL turned into premium with delta + gamma (kept between PICK.SL_MIN and PICK.SL_MAX % of
  // the premium); T1 / T2 = 1R / 2R. Fixed SL_PCT % only when NSE gives no IV (no Greeks) or the share has no SL.
  // ---------- lot size (18-Dec-2026, for the bots' day-end summary) ----------
  // Taken from NSE's own answers (any field named marketLot / lotSize / lot_size); kept for the month. Not found = NOT FOUND.
  const LOT_KEY = "fnoLots";
  const findLot = (o, d) => {
    if (!o || typeof o !== "object" || d > 8) return null;
    for (const k in o) { const v = o[k]; if (/^(marketlot|market_lot|lotsize|lot_size|mktlot)$/i.test(k) && num(v) > 0) return num(v); }
    for (const k in o) { const v = o[k]; if (v && typeof v === "object") { const r = findLot(v, d + 1); if (r) return r; } }
    return null;
  };
  const lotLoad = () => { const mon = istDate().slice(0, 7); let C = {}; try { C = JSON.parse(localStorage.getItem(LOT_KEY) || "{}") || {}; } catch (e) {} return C.mon === mon ? C : { mon, l: {} }; };
  const lotKeep = (sym, lot) => { if (!(lot > 0)) return; const C = lotLoad(); C.l[sym] = lot; try { localStorage.setItem(LOT_KEY, JSON.stringify(C)); } catch (e) {} };
  // 18-Dec-2026: NSE's API answers gave no lot size on the phone (every summary row NOT FOUND) - first NSE's own F&O market-lot file
  // (nsearchives fo_mktlots.csv: UNDERLYING, SYMBOL, then one lot column per expiry month), all symbols at once, kept for the month.
  // Its column layout is read from the file; a symbol not in it stays NOT FOUND.
  let lotCsvTried = "";
  async function lotCsv() {
    const C = lotLoad(); if (C.csv === 2 || lotCsvTried === C.mon) return;
    lotCsvTried = C.mon;
    if (!(window.MoltrixApp && typeof MoltrixApp.webGet === "function")) return;   // the background page has it from the 18-Dec-2026 app
    const r = await call("webGet", "https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv");
    if (!r || r.s !== 200 || !r.t) return;
    const rows = String(r.t).split(/\r?\n/).map(l => l.split(",").map(x => x.replace(/"/g, "").trim()));
    // 25-Dec-2026: the lot of the option's own expiry month (columns "JAN-27"…): NSE changes lots for later months first
    let n = 0; const hd = rows.find(c => c[1] === "SYMBOL") || []; C.m = {};
    rows.forEach(c => {
      if (c.length < 3 || !/^[A-Z0-9&\-]+$/.test(c[1] || "") || c[1] === "SYMBOL") return;
      const lot = c.slice(2).map(Number).find(x => x > 0);
      if (lot) { C.l[c[1]] = lot; n++; } c.forEach((v, i) => { if (i > 1 && +v > 0 && /^[A-Z]{3}-\d{2}$/i.test(hd[i] || "")) (C.m[c[1]] || (C.m[c[1]] = {}))[hd[i].toUpperCase()] = +v; });
    });
    if (n) { C.csv = 2; try { localStorage.setItem(LOT_KEY, JSON.stringify(C)); } catch (e) {} }
  }
  async function lotOf(sym, exp) {
    const x = /^\d{1,2}-([A-Za-z]{3})-\d{2}(\d{2})$/.exec(exp || ""), mon = x ? x[1].toUpperCase() + "-" + x[2] : "", own = C => ((C.m || {})[sym] || {})[mon] || null;
    let C = lotLoad(); if (own(C)) return own(C);
    try { await lotCsv(); } catch (e) {}
    C = lotLoad(); if (own(C)) return own(C); if (C.l[sym] > 0) return C.l[sym];
    for (const path of ["/api/option-chain-contract-info?symbol=", "/api/quote-derivative?symbol="]) {
      let lot = null; try { lot = findLot(await nse(path + encodeURIComponent(sym)), 0); } catch (e) {}
      if (lot) { lotKeep(sym, lot); return lot; }
    }
    return null;
  }
  async function expsOf(sym) {
    const day = istDate(); let c = expCache.get(sym);
    if (!c || c.day !== day) {
      const ci = await nse("/api/option-chain-contract-info?symbol=" + encodeURIComponent(sym));
      lotKeep(sym, findLot(ci, 0)); if (((ci && ci.expiryDates) || []).length) expKeep(sym, ci.expiryDates);
      c = { day, exps: ((ci && ci.expiryDates) || []).filter(e => !expISO(e) || expISO(e) >= day) }; expCache.set(sym, c);
    }
    if (!c.exps.length) throw new Error("no expiry dates from NSE");
    return c.exps;
  }
  const firstExp = E => dte(E[0]) !== null && dte(E[0]) <= 1 && E[1] ? 1 : 0;   // the next expiry when the nearest is today / tomorrow
  async function optFor(sym, side, a) {
    const E = await expsOf(sym), i = firstExp(E);
    let o = await optAt(sym, side, E[i], a);
    if (o.thp != null && o.thp > PICK.THETA_MAX_PCT && E[i + 1]) {
      try { const n = await optAt(sym, side, E[i + 1], a); if (n.p && n.sl) { n.thFrom = { exp: o.exp, thp: o.thp }; o = n; } } catch (e) {}
    }
    return o;
  }
  async function optAt(sym, side, exp, a) {
    const ch = await chainOnly(sym, exp), V = sym === NX.S ? secApi() : null, sp = V && V.now("", 0, ""); if (sp) ch.spot = sp.last;      // 📡 this second's Nifty, premium, bid and ask; the IV is NSE's
    const an = analyse(ch); if (!an) throw new Error("empty option chain");
    const row = ch.rows[an.atmI], type = side === -1 ? "PE" : "CE", leg = type === "PE" ? row.pe : row.ce, lv0 = sp ? V.now(exp, row.k, type) : null, p = lv0 ? lv0.last : ltp(leg);
    const iv = leg ? num(leg.impliedVolatility) : null, g = p ? greeks(type, ch.spot, row.k, exp, iv) : null;
    const Q0 = quoteOf(leg), dead = Q0.dead, two = lv0 && lv0.bid > 0 && lv0.ask > 0, bid = two ? lv0.bid : Q0.bid, ask = two ? lv0.ask : Q0.ask;
    const o = { sec: lv0 ? 1 : undefined, exp, k: row.k, type, p, oi: oi(leg), iv: iv > 0 ? iv : null, spot: ch.spot, spr: bid > 0 && ask >= bid && p ? (ask - bid) / p * 100 : null, bid, ask, dead, at: Math.floor(Date.now() / 1000), lv: "fixed" };
    if (g) Object.assign(o, { dl: g.delta, gm: g.gamma, th: g.theta, vg: g.vega, thp: -g.theta / p * 100 });
    if (!p) return Object.assign(o, { sl: null, t1: null, t2: null });
    return Object.assign(o, optLevels(p, g, a, ch.spot));
  }
  // SL / T1 / T2 of the premium (also used by the backtest)
  function optLevels(p, g, a, spot) {
    let drop = FNO_CFG.SL_PCT, lv = "fixed";
    if (g && a && a.sl && spot) {
      const dS = a.sl - spot, est = p + g.delta * dS + 0.5 * g.gamma * dS * dS, d = (p - est) / p * 100;
      if (isFinite(d)) { drop = Math.min(ONE ? PICK.SL_TOP : PICK.SL_MAX, Math.max(PICK.SL_MIN, d)); lv = "greeks"; }
    }
    const sl = tick(p * (1 - drop / 100)), r = p - sl;
    return { lv, sl, t1: tick(p + r), t2: tick(p + 2 * r) };
  }
  // ---------- ⭐ Pick (18-Dec-2026): the F&O calls that pass every check ----------
  // The user wants few calls a day, the surest ones. Starting values below are Claude's proposal (not from a study) -
  // the 📊 Study table "⭐ Pick" shows whether they work. Every other call is still made and logged as before.
  // 18-Dec-2026 (user): no daily limit - every call passing all checks is a ⭐ Pick (was at most 4 a day).
  const PICK = { SCORE_MIN: 8, THETA_MAX_PCT: 5, IV_HV_MAX: 1.3, SPREAD_MAX_PCT: 3, SL_MIN: 10, SL_MAX: 35, SL_TOP: 15, FROM_DAY: "2026-12-18" };
  const PK_SHORT = { ag: "TIME+RSI", tm: "TIME", sc: "8+", all: "ALL", room: "ROOM", th: "Θ", iv: "IV", spr: "B/A", lv: "SL", ix: "INDEX" };
  function pickChecks(S, r) {
    const a = r.a, o = r.opt, dn = r.q.side === -1, chk = [], add = (k, name, ok, txt) => chk.push({ k, name, ok, txt });
    add("ag", `Time ${AG.FNO_FROM}–${AG.FNO_TO} and RSI ✓`, timeRsi(S, r), istHM(new Date(S.at || Date.now())));
    add("sc", `Score ≥ ${PICK.SCORE_MIN}/10`, a.score >= PICK.SCORE_MIN, a.score + "/10");
    add("room", `No ${dn ? "support" : "resistance"} before the share's T1`, !a.block, a.block ? f2(a.block) : "clear");
    // 25-Dec-2026 (user): no PUT while the share's own index is bullish, no CALL while it is bearish (not counted when its candles are not there)
    { const x = r.ix || {}; add("ix", `${x.n || "Index"} not ${dn ? "bullish" : "bearish"}`, x.up == null ? null : dn ? !x.up : !x.dn, x.txt || NF); }
    return optChecks(chk, add, a, o);
  }
  // the index of each share (data/fno-index.json, from NSE's lists) and its trend now, by the same rule as the Nifty check
  let IXL = null;
  async function indexTrend(rows, nifty, m) {
    if (!IXL) { const q = await fetch("data/fno-index.json", { cache: "no-cache" }); if (!q.ok) throw new Error("HTTP " + q.status); const j = await q.json(); if (!j || !j.s || !j.ix) throw new Error("not complete"); IXL = j; }
    const last = IXL.ix.length - 1, B = new Map(), of = r => { const i = IXL.s[r.q.symbol]; return i == null ? last : i; };
    await Promise.all([...new Set(rows.map(of))].map(async i => { let b = null; try { if (i === last) b = nifty; else { const y = await yahoo(IXL.ix[i].y, "15m", "1mo"); b = y && mDay(m, y[y.length - 1].t) === mDate(m) ? niftyBias(y, m) : null; } } catch (e) {} B.set(i, b); }));
    rows.forEach(r => { const i = of(r), b = B.get(i); r.ix = Object.assign({ n: IXL.ix[i].n }, b || { up: null, dn: null, txt: NF }); });
  }
  // indices: the Option chain checklist all ✓ (it already holds trend, VWAP / last 15 min, PCR, OI writing, room to the OI wall, time)
  function idxPickChecks(S, r) {
    const a = r.a, o = r.opt, chk = [], add = (k, name, ok, txt) => chk.push({ k, name, ok, txt }), hm = istHM(new Date(S.at || Date.now()));
    add("tm", `Time ${AG.FNO_FROM}–${AG.FNO_TO}`, hm >= AG.FNO_FROM && hm < AG.FNO_TO, hm);
    add("all", "Option chain checklist all ✓", a.go === "now", `${a.score}/${a.of}`);
    return optChecks(chk, add, a, o);
  }
  function optChecks(chk, add, a, o) {
    add("th", `Theta ≤ ${PICK.THETA_MAX_PCT} % of the premium a day`, o.thp == null ? false : o.thp <= PICK.THETA_MAX_PCT, o.thp == null ? NF : o.thp.toFixed(1) + " %");
    const ratio = o.iv && a.hv ? o.iv / a.hv : null;
    add("iv", `IV ≤ ${PICK.IV_HV_MAX}× HV 20 (premium not costly)`, ratio == null ? false : ratio <= PICK.IV_HV_MAX, ratio == null ? NF : `${o.iv.toFixed(1)} / ${a.hv.toFixed(1)} = ${ratio.toFixed(2)}×`);
    add("spr", `Bid–ask spread ≤ ${PICK.SPREAD_MAX_PCT} %, and the option is traded today`, o.dead ? false : o.spr == null ? null : o.spr <= PICK.SPREAD_MAX_PCT, o.dead || (o.spr == null ? NF : o.spr.toFixed(1) + " %"));
    add("lv", "SL from the share's / index's SL (Greeks)", o.lv === "greeks", o.lv === "greeks" ? "yes" : NF);
    return { chk, ok: chk.every(x => x.ok !== false) };
  }
  // ---------- the middle HV of all shares of a scan (made on 23-Dec-2026 for the ⭐⭐ calls, which are gone since 25-Dec-2026; now a point of ⭐⭐⭐) ----------
  // The middle value (median), so the line moves with the market. Shares only (an index's volatility cannot be set against shares).
  const TWO = { MIN_SHARES: 10 };
  function hvMedian(list) {
    const v = list.map(x => x.a && x.a.hv).filter(x => x > 0).sort((a, b) => a - b), n = v.length;
    return n < TWO.MIN_SHARES ? null : n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
  }
  // ---------- ⭐⭐⭐ (25-Dec-2026, user): the best half of the ⭐ shares, with a trailing SL ----------
  // Points of a call, found with 🕰️ Dhan 5 years (js/fno-star3.js, page "⭐⭐⭐ Backtest") on the calls of 2022-24 only; about half of the calls since
  // 2025 reach the limit. Test: ⭐⭐⭐ −₹60 a call in 2025 and +₹259 in 2026 (the other half −₹82 and +₹41), after charges, bid-ask not checked.
  // [cuts, points]: a value goes into the group of the last cut it reaches; v = the values themselves; not known = 0 points
  const S3 = { cut: -1, g: { tm: [[11, 12, 13], [-2, 0, 4, -1]], sc: [[8, 9, 10], [-4, -6, 14], "v"], nf: [[0, 1], [-6, 4], "v"], ix: [[0, 1], [-2, 1], "v"], rs: [[69.33, 72.59], [1, 1, -2]], rv: [[1.71, 2.96], [-7, 5, 2]], ch: [[1.77, 2.57], [-1, -2, 3]],
    hm: [[0.94, 1.19], [6, -6, 0]], iv: [[0.92, 1.11], [0, -3, 4]], th: [[2.14, 2.92], [-4, 0, 4]], sl: [[10, 11.61], [-6, -5, 11]], dt: [[17, 23], [2, -6, 3]] } };
  const s3Points = x => Object.entries(S3.g).reduce((s, [k, [c, p, v]]) => { const y = x[k]; if (y == null || !isFinite(y)) return s; const j = v ? c.indexOf(y) : c.filter(w => y >= w).length; return s + (j < 0 ? 0 : p[j]); }, 0);
  // 26-Dec-2026 (user; from the study of his 10,037 share calls of 2022-26): a ⭐⭐⭐ call = all ten checks and Nifty 0.5 % or more in the call's direction that day; booked at 1:2, the SL
  // is never moved (721 calls: 44 % in profit). As before the first signal of a strike decides for the day
  // 27-Dec-2026 (user): only the first DAY calls of a day are made: in 2022-26 they made ₹504 each (455 calls), the later ones lost ₹414 each (266). Each carries its number of the day (nr). A later one
  // is not shown as a call, not sent and not bought; its first-step entry in the Log keeps the number (late), so it can be compared later. Nifty has no such limit: its later calls were in profit too.
  // The order is that of the scan: by time, at the same moment the share that moved most first
  const ST = { SC: 10, NM: 0.5, DAY: 2 }, nth = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"), nrText = n => !(n > 0) ? "" : (n === 1 ? "🥇 " : n === 2 ? "🥈 " : "") + nth(n) + " call of the day";
  function stockOf(r, nmv) { const o = r.opt, nm = nmv == null || !isFinite(nmv) ? null : (r.q.side === -1 ? -1 : 1) * nmv; return { nw: 1, sc: r.a.score, nm: nm == null ? null : Math.round(nm * 100) / 100, ok: r.a.score >= ST.SC && nm != null && nm >= ST.NM - 1e-9, t2: tick(o.p + 2 * (o.p - o.sl)) }; }
  function threeOf(r, med, hm) {
    const a = r.a, o = r.opt, sd = r.q.side === -1 ? -1 : 1, n = v => v == null || !isFinite(v) ? null : Math.round(v * 100) / 100, nf = ckOf(a.chk).nifty, X = r.ix || {}, R = o.p - o.sl, rs = n(a.rsi);
    const x = { tm: (+hm.slice(0, 2) * 60 + +hm.slice(3, 5)) / 60, sc: a.score, nf, ix: X.up == null ? null : (sd > 0 ? X.up : X.dn) ? 1 : 0, rs: rs == null ? null : sd < 0 ? n(100 - rs) : rs, rv: n(a.rv), ch: r.q.ch == null ? null : n(sd * r.q.ch), hm: med > 0 && a.hv > 0 ? n(a.hv / med) : null,
      iv: o.iv > 0 && a.hv > 0 ? n(o.iv / a.hv) : null, th: n(o.thp), sl: n(R / o.p * 100), dt: o.exp ? dte(o.exp) : null }, pt = s3Points(x);
    return { x, pt, ok: pt >= S3.cut, l1: tick(o.p + R), l2: tick(o.p + 2 * R), l3: tick(o.p + 3 * R), t2: tick(o.p + 4 * R) };
  }
  // ---------- index calls in the Screener + 🔔 Background scan (18-Dec-2026) ----------
  // NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY: the Option chain screen's checklist on the expiry chosen like the shares' (nearest; the next
  // when it expires today / tomorrow); all ✓ = BUY CE / PE. Option = optFor (ATM, theta rule, Greeks); the index's SL for the premium
  // SL = spot ∓ ATR_MULT × ATR(14) of finished 15-min candles. Notification + Moltrix Edge only when it is a ⭐ Pick.
  async function scanIndices(S) {
    const out = [];
    for (const x of IDXS()) {
      const r = { q: { symbol: x.s, side: 0, idx: true, lp: null }, a: null, opt: null };
      try {
        const E = await expsOf(x.s), exp = E[firstExp(E)];
        const ch = await chainOnly(x.s, exp), an = analyse(ch); if (!an) throw new Error("empty option chain");
        let tr = null; try { tr = trendOf(await yahoo(x.y), true); } catch (e) {}
        const sig = signal(ch, an, tr), side = sig.best.side;
        let atr = null, hv = null;
        try {
          const B = ((await yahoo(x.y, "15m", "1mo")) || []).filter(b => b.t + SCR_CFG.TF <= Date.now() / 1000);
          if (B.length > 20) atr = atrOf(B, 14)[B.length - 1];
          const dc = days(B).slice(0, -1).map(d => d.c).slice(-21);
          if (dc.length >= 11) { const lr = dc.slice(1).map((c, i) => Math.log(c / dc[i])), mu = lr.reduce((s, v) => s + v, 0) / lr.length; hv = Math.sqrt(lr.reduce((s, v) => s + (v - mu) * (v - mu), 0) / (lr.length - 1) * 252) * 100; }
        } catch (e) {}
        r.q = { symbol: x.s, side, idx: true, lp: ch.spot };
        r.exp = exp;
        r.a = { go: /^BUY (CE|PE)$/.test(sig.signal) ? "now" : null, signal: sig.signal, score: sig.best.pass, of: sig.best.chk.length, chk: sig.best.chk, hv,
          sl: atr && ch.spot ? ch.spot - side * SCR_CFG.ATR_MULT * atr : null };
        if (r.a.go) { r.opt = await optFor(x.s, side, r.a); if (r.opt.p) r.pick = idxPickChecks(S, r); }
      } catch (e) { r.err = e.message || String(e); }
      out.push(r);
    }
    S.idx = out;
    return out;
  }
  const NX_BADGE = ' <b class="fOk agB" title="Nifty strategy">🎯</b>';
  const DS_BADGE = ' <b class="fOk agB" title="⭐⭐">⭐⭐</b>', TS_BADGE = ' <b class="fOk agB" title="⭐⭐⭐">⭐⭐⭐</b>', HS_BADGE = ' <b class="fOk agB" title="⭐⭐⭐½">' + HS_ICON + "</b>";
  // ---------- 📊 INDEX calls: NIFTY 50, weekly options (25-Dec-2026, user) ----------
  // The rule of the page "📊 Index backtest" (js/fno-ixbt.js), unchanged: passed there on 5 years (657 calls, ₹135 a call after charges, in profit before 2025 and
  // since 2025, t 2.5). SENSEX did not pass (t 1.5) and gets no calls. Once per strike a day, 10:00-14:00: the Screener's own first look (up / down), at least 7 of the
  // 8 checks without VWAP and Volume with EMA, Supertrend and RSI, no resistance / support before 1:1, IV at most 1.3 × HV 20, SL from the Greeks, the nearest weekly ATM
  // option (the next one when it expires today / tomorrow; no theta limit), SL to 1:1 / 1:2 / 1:3 there, all booked at 1:4, out at 15:15.
  // Added for real trading only: a buyer and a seller today and a bid-ask of at most 3 %, as for the shares. Own Log entry (nx, key …|5), own messages, own count.
  const NX = { S: "NIFTY", MIN: 7, SL: [5, 15, 0.75], N: 14, FRESH: 300 }, NXS = "nxSkip1";
  // 🎯 Nifty strategy (26-Dec-2026, user; studied on 657 real calls of 5 years: 258 pass): yesterday's close moved with the call, and today's finished candles have used
  // 60 % or more of the average day's range (last 10 days). null = NOT FOUND = no call
  function nxFilter(P, fin, side) {
    if (P.length < 11 || !fin.length) return null; const n = P.length, y = side * (P[n - 1].c - P[n - 2].c), g = P.slice(-10).reduce((a, d) => a + d.h - d.l, 0) / 10; if (!(g > 0)) return null;
    const r = (Math.max(...fin.map(b => b.h)) - Math.min(...fin.map(b => b.l))) / g * 100; return { y: y > 0 ? 1 : 0, r: Math.round(r * 10) / 10, ok: y > 0 && r >= 60 ? 1 : 0 };
  }
  // 26-Dec-2026 (user): the SL follows the market, 5 % to 15 % of the premium. A usual 15-minute candle (average true range of the last 14 finished ones) moves an at-the-money
  // premium by about half of its points; the SL is ¾ of that: a wild market = wider, a calm one = tighter, a dear premium = tighter. Set at the call, not moved after it.
  // On the 258 calls of 5 years against the way before (Greeks + 25 %): biggest fall ₹9,252 instead of ₹13,656, worst call −₹1,708 instead of −₹3,602, ₹436 a call instead of ₹554
  function usual15(B) { const n = B.length; if (n < NX.N + 1) return null; let s = 0; for (let i = n - NX.N; i < n; i++) s += Math.max(B[i].h, B[i - 1].c) - Math.min(B[i].l, B[i - 1].c); return s / NX.N; }
  function nxSl(p, u) { if (!(p > 0) || !(u > 0)) return null; const w = Math.min(NX.SL[1], Math.max(NX.SL[0], NX.SL[2] * 0.5 * u / p * 100)); return tick(p * (1 - w / 100)); }
  async function scanNx(S, bars, m) {
    const r = S.nx = { q: { symbol: NX.S, side: 0, idx: true, lp: null, ch: null }, a: null, opt: null, ok: false, why: "", at: Date.now() }, no = w => { r.why = w; return r; };
    if (!bars) return no("candles " + NF); const D = days(bars, m), T = D[D.length - 1], P = D[D.length - 2]; if (!P || T.d !== mDate(m)) return no("no candles of today");
    // the side is judged at the first price of the running candle, as in the backtest - not at the price some minutes later
    const fin = T.bs.filter(b => b.t + SCR_CFG.TF <= nowMs() / 1000), lc = T.bs[T.bs.length - 1], cur = slotNow(); r.q.lp = lc.c; r.q.ch = (lc.c / P.c - 1) * 100; if (!fin.length) return no("first candle not finished");
    if (mOpen(m) && !fin.some(b => b.t === cur - SCR_CFG.TF)) return no("the last 15-min candle has not come yet: no call"); const lp = lc.t === cur && lc.o > 0 ? lc.o : fin[fin.length - 1].c;
    const c = prefilter([{ symbol: NX.S, lastPrice: lp, open: T.bs[0].o, dayHigh: Math.max(lp, ...fin.map(b => b.h)), dayLow: Math.min(lp, ...fin.map(b => b.l)), previousClose: P.c, pChange: (lp / P.c - 1) * 100 }], 1)[0];
    if (!c) return no("no clear side today"); r.q.side = c.side; r.f2 = nxFilter(D.slice(0, -1), fin, c.side);
    const a = r.a = tenChecks(bars.map(b => Object.assign({}, b, { v: 0 })), S.nifty, c.side, m, true); if (!a) return no("too few candles");
    a.chk = a.chk.filter(x => x.k !== "vwap" && x.k !== "rvol"); a.of = 8; const hm = mHM(m), rsi = a.chk.find(x => x.k === "rsi");
    if (a.score < NX.MIN) return no(`${a.score}/8, needs ${NX.MIN}`); if (!a.go || rsi.ok !== true) return no("EMA, Supertrend or RSI ✗"); if (a.go !== "now" || hm < AG.FNO_FROM || hm >= AG.FNO_TO) return no(`only ${AG.FNO_FROM}–${AG.FNO_TO}`);
    if (a.block) return no(`${c.side < 0 ? "support" : "resistance"} at ${f2(a.block)} before 1:1`); if (!(a.hv > 0) || !a.sl) return no("HV or SL " + NF);
    const E = await expsOf(NX.S), o = r.opt = await optAt(NX.S, c.side, E[firstExp(E)], a); if (!o.p || !o.sl) return no("premium " + NF); if (o.lv !== "greeks") return no("IV " + NF);
    if (o.iv > PICK.IV_HV_MAX * a.hv) return no(`IV too dear: ${o.iv.toFixed(1)}, HV ${a.hv.toFixed(1)}`); if (o.dead) return no(o.dead); if (o.spr != null && o.spr > PICK.SPREAD_MAX_PCT) return no(`bid–ask ${o.spr.toFixed(1)} %`);
    if (ONE) o.sl = nxSl(o.p, usual15(bars.filter(b => b.t + SCR_CFG.TF <= nowMs() / 1000))); if (!(o.sl > 0)) return no("SL " + NF);      // all booked at 1:2 of it
    const G = o.p - o.sl, V = ONE ? { t2: tick(o.p + 2 * G) } : { l1: tick(o.p + G), l2: tick(o.p + 2 * G), l3: tick(o.p + 3 * G), t2: tick(o.p + 4 * G) }; r.ok = true; r.lv = V;
    const key = `${istDate()}|opt|${NX.S}|${o.k}${o.type}|5`, was = logLoad().find(e => e.key === key); if (was) { r.why = "called at " + istHM(new Date(was.t * 1000)); r.lv = { l1: was.l1, l2: was.l2, l3: was.l3, t2: was.t2 }; Object.assign(o, { p: was.entry, sl: was.sl }); return r; }
    const age = nowMs() / 1000 - cur; if (age > NX.FRESH) return no(`${Math.floor(age / 60)} min into the candle: calls only in its first ${NX.FRESH / 60} min`);
    // 26-Dec-2026 (user): the strategy is the only live Nifty rule. As in its backtest the first signal of a strike decides for the day: one that does not pass is not called later either
    if (ONE) { let Z = {}; try { Z = JSON.parse(localStorage.getItem(NXS) || "{}"); } catch (e) {} if (Z.d !== istDate()) Z = { d: istDate(), k: [] }; const id = o.k + o.type, had = Z.k.includes(id); if (had || !r.f2 || !r.f2.ok) { r.ok = false; if (!had && r.f2) { Z.k.push(id); try { localStorage.setItem(NXS, JSON.stringify(Z)); } catch (e) {} } return no(had ? `${id}: its first signal today did not pass` : ""); } }
    const lot = await lotOf(NX.S, o.exp).catch(() => null);
    logAdd({ kind: "opt", src: "scr", nx: true, sym: NX.S, idx: true, lot: lot || undefined, exp: o.exp, strike: o.k, type: o.type, t: o.at, entry: o.p, ask: o.ask || undefined, spr: o.spr != null ? Math.round(o.spr * 100) / 100 : undefined, sl: o.sl, t1: V.l2 || V.t2, t2: V.t2, b2: ONE ? 1 : undefined, l1: V.l1, l2: V.l2, l3: V.l3,
      score: a.score, of: 8, ck: ckOf(a.chk), rsi: a.rsi, ch: r.q.ch, dte: dte(o.exp), iv: o.iv, hv: a.hv, dl: o.dl, gm: o.gm, th: o.th, thp: o.thp, lv: o.lv, sec: o.sec, cs: bars[bars.length - 1].sec, f2: r.f2 || undefined });
    try { if (window.MoltrixApp && MoltrixApp.notify) MoltrixApp.notify(`🎯 NIFTY · BUY ${NX.S} ${o.k} ${o.type}`, `${f2(o.p)} · SL ${f2(o.sl)}${slPct(o.p, o.sl)} · ${ONE ? "book at " : ""}${[V.l1, V.l2, V.l3, V.t2].filter(Boolean).map(f2).join(" / ")} · exp ${o.exp}`); } catch (e) {}
    paper(); if (window.mzBgRun) secWatch(); sendCalls().catch(e => mzErrAdd("New call → bot", String(e && e.message || e)));
    return r;
  }
  // Nifty against yesterday's close in %, now (null = no candles of today or of the day before)
  function dayMove(B, m) { if (!B || !B.length) return null; const D = days(B, m), T = D[D.length - 1], P = D[D.length - 2]; return P && P.c > 0 && T.d === mDate(m) && !lateBars(B, m) ? (T.c / P.c - 1) * 100 : null; }
  // ---------- Nifty's 15-minute candles from Dhan (27-Dec-2026, user) ----------
  // The backtest is made of Dhan's candles, so the live rule reads the same ones, of the same 21 days before today. The candle that has just ended must be there: it is asked for
  // again for up to 40 seconds (NXD.W). Dhan's newest candle can be unfinished right after its end, so it is taken when the next one has begun, or at the last look. Without a
  // token, or when Dhan does not answer: Yahoo, with the last candle from Dhan's seconds as before. Not even there = no call (scanNx).
  const NXD = { W: [0, 3000, 5000, 7000, 10000, 15000], to: 0 }, nap = ms => new Promise(r => setTimeout(r, ms));
  function dhBars(t) {
    let j = null; try { j = JSON.parse(t); } catch (e) { return []; } const g = j && j.data && j.data.timestamp ? j.data : j || {}, T = g.timestamp || [], out = []; let last = 0;
    T.forEach((t, i) => { const b = { t: +t, o: +g.open[i], h: +g.high[i], l: +g.low[i], c: +g.close[i], v: 0 }, s = (b.t + 19800) % 86400; if (b.t > last && b.t % 900 === 0 && s >= 33300 && s < 55800 && b.o > 0 && b.l > 0 && b.h >= b.l && b.c > 0) { out.push(b); last = b.t; } }); return out;
  }
  const last22 = B => { const D = [...new Set(B.map(b => istDate(new Date(b.t * 1000))))].slice(-22); return B.filter(b => istDate(new Date(b.t * 1000)) >= D[0]); };
  async function nxBars(m, src) {
    const live = mOpen(m) && mHM(m) >= m.win[0], day = n => istDate(new Date(nowMs() + n * 86400000)), has = (B, t) => !!B && B.some(b => b.t === t); let B = null, why = "";
    if (typeof MoltrixApp.dhanGet !== "function") why = "app update needed"; else for (let k = 0; k < NXD.W.length; k++) {
      if (NXD.W[k]) await nap(NXD.W[k]); const r = await callT(20000, "dhanGet", "intraday", JSON.stringify({ securityId: "13", exchangeSegment: "IDX_I", instrument: "INDEX", interval: "15", oi: false, fromDate: day(-40), toDate: day(NXD.to) }));
      if (!r || r.s !== 200) { let c = ""; try { const j = JSON.parse(r.t); c = j.errorCode || j.data && Object.keys(j.data)[0] || ""; } catch (e) {} why = r && r.t === "no token" ? "no token" : /DH-90[12]|80[6-9]|810/.test(c) || r && r.s === 401 ? "token expired or no data plan" : "no answer" + (r && r.s ? " " + r.s : ""); if (!/^no answer/.test(why)) break; continue; }
      const A = dhBars(r.t), z = A.length ? A[A.length - 1] : null; if (!z) { why = "no candles"; continue; } if (z.c < 5000 || z.c > 200000) { why = "not Nifty's candles"; break; }
      const cur = slotNow(); if (!live) { B = A; break; } if (has(A, cur - 900) && (has(A, cur) || k === NXD.W.length - 1)) { B = A; break; }
      if (has(A, cur - 900)) { B = A; continue; }      // there, but perhaps not finished: one more look
      const s = secBars(A); if (has(s, cur - 900)) { B = s; break; }
      why = "last candle late"; if (istDate(new Date(z.t * 1000)) !== day(0)) NXD.to = NXD.to ? 0 : 1;      // whether Dhan counts the last day in is not written: the other way is tried
    }
    if (B && live && !has(B, slotNow() - 900)) B = null; if (B) { src.name = "Dhan"; return last22(B); }
    src.name = "Yahoo"; src.why = why;
    for (let k = 0; k < 4; k++) { if (k) await nap(5000); B = secBars(await yahooOld(m.bias, "15m", "1mo")) || B; if (!live || has(B, slotNow() - 900)) break; }
    return B;
  }
  // the INDEX part of a scan; first of all, right at the end of the candle
  async function nxRun(S, m) {
    if (secApi() && secApi().now("", 0, "")) { const s = Date.now() / 1000 % 900; if (s < 2) await new Promise(r => setTimeout(r, (2.2 - s) * 1000)); }
    const src = {}, nb = await nxBars(m, src); S.nifty = niftyBias(nb, m); S.nmv = dayMove(nb, m);
    try { await scanNx(S, nb, m); S.nx.src = src.name; S.nx.srcWhy = src.why; } catch (e) { S.nx = Object.assign(S.nx || {}, { ok: false, why: String(e && e.message || e) }); mzErrAdd("📊 INDEX call", S.nx.why); }
  }
  const callName = r => "BUY " + (r.q.side === -1 ? "PE" : "CE");
  // a phone notification for every NEW ⭐⭐⭐ call - once per option per day; every call still goes in the Log
  function scrNotify(S, calls) {
    calls = calls.filter(x => x.a && x.isThree);
    if (!calls.length || !(window.MoltrixApp && MoltrixApp.notify)) return;
    const key = S.w + "ScrNotified";
    let seen = {}; try { seen = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) {}
    const day = istDate(); if (seen.day !== day) seen = { day, syms: [] };
    const id = x => `${x.q.symbol} ${x.opt.k}${x.opt.type}`, fresh = calls.filter(x => !seen.syms.includes(id(x)));      // per option: a second strike of the share is a new call (25-Dec-2026)
    if (!fresh.length) return;
    fresh.forEach(x => seen.syms.push(id(x)));
    try { localStorage.setItem(key, JSON.stringify(seen)); } catch (e) {}
    const one = x => `${x.q.symbol} ${x.opt.k} ${x.opt.type} · ${f2(x.opt.p)} · SL ${f2(x.opt.sl)}${slPct(x.opt.p, x.opt.sl)} ${x.isThree && x.three.nw ? ` · book at ${f2(x.three.t2)}${x.three.nr ? " · " + nrText(x.three.nr) : ""}` : x.isThree ? ` · ⭐⭐⭐ ${x.three.l1 ? f2(x.three.l1) + " / " : ""}${f2(x.three.l2)} / ${f2(x.three.l3)} / ${f2(x.three.t2)}` : ""}`;
    try { MoltrixApp.notify(fresh.length === 1 ? `📋 BUY ${fresh[0].q.symbol} ${fresh[0].opt.k} ${fresh[0].opt.type} (${"⭐⭐⭐"})` : `📋 ${fresh.length} new F&O calls`, fresh.slice(0, 6).map(one).join("\n")); } catch (e) {}
  }
  // the Market home-screen widget (Android app): PCR / signal / expiry of the indices + the last F&O Screener calls
  function widgetPush() {
    if (!(window.MoltrixApp && typeof MoltrixApp.widgetSet === "function")) return;
    try {
      const idx = IDXS().map(x => { const d = state.data[x.s]; return d ? { s: x.s, spot: d.ch.spot, pcr: d.a.pcr, sig: idxSig(d), exp: d.exp, dte: dte(d.exp), at: d.at } : { s: x.s }; });
      const S = SC.fno, calls = S.list.filter(x => x.a && x.a.go === "now").map(x => x.q.symbol + " " + (x.q.side === -1 ? "PE" : "CE"));
      MoltrixApp.widgetSet("mkt", JSON.stringify({ t: Date.now(), day: istDate(), idx, vix: state.vix, scr: S.at ? { t: S.at, n: calls.length, top: calls.slice(0, 3) } : null }));
    } catch (e) {}
  }
  const RANK = a => !a ? -1 : a.go === "now" ? 3 : a.go ? 2 : a.signal === "WATCH" ? 1 : 0;
  async function scan(S) {
    if (relayMode()) { relayLoad(true); return; }
    if (S.busy || !native()) { renderScr(S); return; }
    const C = SCRS[S.w];
    clearTimeout(S.timer);
    S.busy = true; S.err = ""; S.done = 0; S.total = 0; S.wait = ""; S.t0 = Date.now(); renderScr(S); const tk = S.bg ? 0 : setInterval(() => renderScrProgress(S), 1000);
    try { localStorage.setItem(S.w + "ScanAt", String(Date.now())); } catch (e) {}
    try {
      // 29-Dec-2026: the list is asked for while Nifty's candles are read (it needs seconds of its own); what is waited for is written
      const m = MK[C.mk], U = universe(S); U.catch(() => {}); S.wait = "Reading Nifty's candles"; renderScrProgress(S); await nxRun(S, m); S.wait = ""; renderScrProgress(S);
      const all = await U; S.universe = all.length;
      const cands = prefilter(all, C.per); S.total = cands.length; renderScr(S);
           // first: one option chain only, the shares take minutes
      const out = []; let i = 0;
      await Promise.all(Array.from({ length: C.parallel || SCR_CFG.PARALLEL }, async () => {
        while (i < cands.length) {
          const q = cands[i++]; let a = null;
          try { a = tenChecks(await yahoo(q.symbol + m.sfx, "15m", "1mo"), S.nifty, q.side, m); } catch (e) { a = null; }
          out.push({ q, a }); S.done++; renderScrProgress(S);
        }
      }));
      out.sort((x, y) => (RANK(y.a) - RANK(x.a)) || ((y.a ? y.a.score : -1) - (x.a ? x.a.score : -1)) || (Math.abs(y.q.ch) - Math.abs(x.q.ch)));
      S.list = out; S.at = Date.now(); renderScr(S);
      {
        // the option of each call (the background scan: only calls inside the entry time)
        const want = out.filter(x => x.a && (S.bg ? x.a.go === "now" : x.a.go)).slice(0, C.optTop);
        try { await indexTrend(want.filter(r => r.a.go === "now"), S.nifty, m); } catch (e) { mzErrAdd("F&O Screener · index of the shares", String(e && e.message || e)); }
        for (const r of want) {
          try { r.opt = await optFor(r.q.symbol, r.q.side, r.a); } catch (e) { r.opt = { err: e.message }; }
          if (r.a.go === "now" && r.opt && r.opt.p) r.pick = pickChecks(S, r);
          renderScr(S);
        }
        // the 4 indices (18-Dec-2026)
        if (ONE) S.idx = []; else try { await scanIndices(S); } catch (e) { mzErrAdd("F&O Screener · indices", String(e && e.message || e)); }
        renderScr(S);
        // ⭐ Pick: every call passing all its checks (no daily limit); a call already in today's log keeps what it was when logged
        const L0 = logLoad(), today = istDate(), keyOf = r => `${today}|opt|${r.q.symbol}|${r.opt.k}${r.opt.type}`;
        const ok = r => r.a && r.a.go === "now" && r.opt && r.opt.p && r.opt.sl;
        const live = want.filter(ok).concat((S.idx || []).filter(ok));
        live.forEach(r => { const old = L0.find(e => e.key === keyOf(r)); r.isPick = old ? !!old.pk : !!(r.pick && r.pick.ok); });
        const med = hvMedian(out);      // the middle HV of the scan (a point of ⭐⭐⭐)
        // ⭐⭐⭐: the better half of the ⭐ shares, decided once, when the call is first logged
        let made = L0.filter(e => e.ts && e.day === today).reduce((m, e, i) => Math.max(m, i + 1, e.nr || 0), Math.max(0, ...L0.filter(e => e.late && e.day === today).map(e => e.late)));
        live.forEach(r => { r.isThree = false; if (!r.isPick || r.q.idx) return;
          const old = L0.find(e => e.key === keyOf(r)), ot = L0.find(e => e.key === keyOf(r) + "|3");
          r.three = ONE ? stockOf(r, S.nmv) : threeOf(r, med, istHM(new Date(S.at))); r.isThree = old ? !!ot : r.three.ok; if (ONE && old && old.late) r.three.late = old.late; if (ONE && r.isThree) { r.three.nr = ot ? ot.nr : ++made; if (!ot && made > ST.DAY) { r.isThree = false; r.three.late = made; delete r.three.nr; } } if (ot) Object.assign(r.three, { l1: ot.l1, l2: ot.l2, l3: ot.l3, t2: ot.t2, pt: ot.pt }); });
        for (const r of live) { const o = r.opt, lot = r.isPick ? await lotOf(r.q.symbol, r.opt.exp).catch(() => null) : null;
          const E = { kind: "opt", src: "scr", sym: r.q.symbol, idx: r.q.idx || undefined, lot: lot || undefined, exp: o.exp, strike: o.k, type: o.type, t: o.at || Math.floor(Date.now() / 1000), entry: o.p, ask: o.ask || undefined, spr: r.isPick && o.spr != null ? Math.round(o.spr * 100) / 100 : undefined, sl: o.sl, t1: o.t1, t2: o.t2,
            score: r.a.score, of: r.a.of, ck: ckOf(r.a.chk), rsi: r.a.rsi, rv: r.a.rv, ch: r.q.ch, dte: dte(o.exp),
            pk: !!r.isPick, pc: r.pick ? ckOf(r.pick.chk) : null, iv: o.iv, hv: r.a.hv, dl: o.dl, gm: o.gm, th: o.th, thp: o.thp, lv: o.lv, hvm: r.isPick && !r.q.idx && med || undefined };
          if (r.three && r.three.late) E.late = r.three.late; logAdd(E);
          if (r.isThree) logAdd(Object.assign({}, E, { ts: true, pk: false, b2: ONE ? 1 : undefined, nr: r.three.nr, nm: r.three.nm, t1: r.three.l2 || r.three.t2, t2: r.three.t2, l1: r.three.l1, l2: r.three.l2, l3: r.three.l3, pt: r.three.pt }));
          if (r.isThree && !ONE) logAdd(Object.assign({}, E, { hs: true, pk: false, status: "WAITING", ref: E.entry, t0: E.t, t1: r.three.l2, t2: r.three.t2, l2: r.three.l2, l3: r.three.l3, pt: r.three.pt })); }
        if (ONE) paper(); hsWatch(60000);
        renderScr(S);
        scrNotify(S, live);
        if (live.some(r => r.isThree && !L0.some(e => e.key === keyOf(r) + "|3"))) sendCalls().catch(e => mzErrAdd("New call → bot", String(e && e.message || e)));      // before the open calls are read again (up to 4 minutes)
        S.evalP = logRefreshOptions().catch(() => {});
      }
    } catch (e) { S.err = e.message || String(e); mzErrAdd(C.name + " Screener", S.err); }
    finally { clearInterval(tk); S.busy = false; renderScr(S); scheduleScr(S); if (!S.bg) widgetPush(); if (!S.bg) { if (S.evalP) S.evalP.then(relayQueue); else relayQueue(); } }
  }
  // background scan (Android app: ScrAlarm + ScrService open scr-bg.html every 15 min, 09:30-14:45 on weekdays)
  const T_ = s => (typeof uiT === "function" ? uiT(s) : s);
  const scrBgOk = () => !!(window.MoltrixApp && typeof MoltrixApp.scrBg === "function");
  function scrBgHtml() {
    if (!scrBgOk()) return "";
    let on = false, st = ""; try { on = MoltrixApp.scrBgOn(); st = MoltrixApp.scrBgStatus() || ""; } catch (e) {}
    return `<button type="button" data-act="bg" class="scrGo ${on ? "on" : ""}">${esc(T_("🔔 Background scan"))}: ${esc(T_(on ? "ON" : "OFF"))}</button>${on && st ? `<small>${esc(st)}</small>` : ""}`;
  }
  function scrBgToggle() {
    let on = false; try { on = MoltrixApp.scrBgOn(); } catch (e) {}
    try { MoltrixApp.scrBg(!on); } catch (e) {}
    setTimeout(() => { renderScr(SC.fno); }, 300);
  }
  async function bgScan() {
    const hm = istHM();
    // 18-Dec-2026: the 15:45 wake-up (Android app) makes the day-end summary JPG for Moltrix Edge
    if (hm >= SUM.AT) {
      try { const m = await sumRun(3); if (!m) return { skip: "after the market" }; return { skip: "day-end summary: ⭐⭐⭐ " + m.fno3.n + " · ⭐⭐⭐½ " + m.fno4.n + " · INDEX " + m.fno5.n + " call(s)" }; }
      catch (e) { mzErrAdd("Day-end summary", String(e && e.message || e)); return { err: "day-end summary: " + String(e && e.message || e) }; }
    }
    if (!marketOpen() || hm < SCR_CFG.WINDOW[0] || hm > SCR_CFG.WINDOW[1]) return { skip: "outside " + SCR_CFG.WINDOW.join("–") };
    const S = SC.fno;
    let last = 0; try { last = +localStorage.getItem("fnoScanAt") || 0; } catch (e) {}
    if (Date.now() - last < 10 * 60000) { try { await nxRun(S, MK[SCRS[S.w].mk]); } catch (e) { mzErrAdd("📊 INDEX call", String(e && e.message || e)); }      // the INDEX rule is looked at at the end of every candle, also then
      return { skip: "F&O: scanned in the app at " + istHM(new Date(last)) }; }
    S.bg = true;
    await scan(S);
    // (new ⭐⭐⭐ calls go to the bot at once, from scan())
    if (S.evalP) await S.evalP;
    const calls = S.list.concat(S.idx || []).filter(x => x.a && x.a.go === "now" && x.opt && x.opt.p).length;
    let web = "ok"; try { await relayPush(); } catch (e) { web = String(e && e.message || e); mzErrAdd("Screener → website", web); }   // the website's copy
    return { checked: S.total, buy: calls, err: S.err ? "F&O: " + S.err : "", web };
  }
  const scrVisible = S => !!(S.view && S.view.offsetParent !== null);
  function scheduleScr(S) {
    clearTimeout(S.timer);
    if (!scrVisible(S) || !mOpen(MK[SCRS[S.w].mk])) return;
    S.timer = setTimeout(() => {
      if (!scrVisible(S)) return;                      // screen left (another tab / section)
      if (document.visibilityState === "visible") scan(S); else scheduleScr(S);
    }, SCR_CFG.RESCAN_MIN * 60000);
  }
  // 29-Dec-2026: the last scan of this phone (also the background one) is shown at once; a new scan runs only while the market is open (before and after it the button is there)
  function scrLast(S) { if (relayMode() || S.busy) return; let P = null; try { P = (JSON.parse(localStorage.getItem(RELAY_KEY) || "{}") || {}).fno; } catch (e) {} if (P && P.at > S.at && P.at <= Date.now() && Array.isArray(P.list)) Object.assign(S, { nx: null, nifty: null, idx: [], err: "" }, P, { busy: false }); }
  const scrOpen = S => { scrLast(S); if (S.at && !mOpen(MK[SCRS[S.w].mk]) && !relayMode()) { renderScr(S); clearTimeout(S.timer); S.timer = setTimeout(() => { if (scrVisible(S)) scrOpen(S); }, 60000); return; } if (Date.now() - S.at > SCR_CFG.RESCAN_MIN * 60000) scan(S); else { renderScr(S); scheduleScr(S); } };
  const scrOld = S => S.at && istDate(new Date(S.at)) !== istDate() ? istDate(new Date(S.at)).split("-").reverse().join("-") : "";
  const q1 = (S, k) => S.view && S.view.querySelector(`[data-k="${k}"]`);
  function renderScrProgress(S) {
    const p = q1(S, "prog"); if (p) p.style.width = (S.total ? S.done / S.total * 100 : 5) + "%";
    const t = q1(S, "stat"); if (t && S.busy) t.textContent = S.total ? `Scanning ${S.done} / ${S.total}…` : `${S.wait || "Loading the F&O share list"}… ${Math.max(0, Math.round((Date.now() - (S.t0 || Date.now())) / 1000))} s`;
  }
  const SHORT = { vwap: "VWAP", ema: "EMA", st: "ST", rsi: "RSI", macd: "MACD", orb: "ORB", piv: "PIV", rvol: "VOL", d20: "D20", nifty: "NIFTY" };
  function renderScr(S) {
    const v = S.view; if (!v || v.classList.contains("hidden")) return;
    if (!v.dataset.built) {
      v.dataset.built = "1";
      v.innerHTML = `<div class="fBar"><button type="button" data-act="scan" class="scrGo">🔎 Scan now</button><span class="fStatus scrStat"><span data-k="stat"></span><span class="mzInfoNote fRules" data-info-for="#${v.id} .scrStat">${esc(scrRules())}</span></span></div>
        <div class="gwRow scrBgRow" data-k="bg"></div><div class="scrProgW"><i data-k="prog"></i></div><div data-k="list"></div>`;
      if (window.mzInfoAttach) window.mzInfoAttach(v);
    }
    const sb = v.querySelector('[data-act="scan"]');
    sb.disabled = relayMode() ? relay.busy : S.busy;
    if (relayMode()) sb.textContent = relay.busy ? "…" : "⟳ Reload";
    q1(S, "bg").innerHTML = scrBgHtml();
    q1(S, "prog").parentNode.classList.toggle("hidden", !S.busy);
    renderScrProgress(S);
    const calls = S.list.filter(x => x.a && x.a.go).sort((x, y) => ((y.isThree ? 2 : y.isPick ? 1 : 0) - (x.isThree ? 2 : x.isPick ? 1 : 0))), watch = S.list.filter(x => x.a && x.a.signal === "WATCH");   // ⭐⭐⭐ first
    const nUp = calls.filter(x => x.q.side === 1 && x.a.go === "now").length, nDn = calls.filter(x => x.q.side === -1 && x.a.go === "now").length;
    const mk = MK[SCRS[S.w].mk];
    if (!S.busy) q1(S, "stat").textContent = S.err ? "⚠️ " + S.err : S.at ? `${scrOld(S) ? scrOld(S) + " " : ""}${istHM(new Date(S.at))} · ${S.universe} F&O · ${S.total} checked · ${nUp} BUY CE · ${nDn} BUY PE · ${mk.biasName} ${S.nifty ? S.nifty.txt : NF}${mOpen(mk) ? "" : " · market closed"}` : "";
    const card = r => {
      const a = r.a, q = r.q, o = r.opt, dn = q.side === -1;
      const chips = a.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${SHORT[x.k]}</span>`).join("");
      const tag = a.go ? callName(r) + (a.go === "now" ? "" : " setup (outside entry time)") : `WATCH (${dn ? "PE" : "CE"})`;
      const tagCls = a.go ? (dn ? "fSell" : "fBuy") : "fWatch";
      let lv = "";
      if (a.go) lv = !o ? `<div class="sMiss">${S.busy ? "Option loading…" : ""}</div>` : o.err ? `<div class="sMiss">${esc(o.err)}</div>`
          : `<div class="fLv sCe"><span>${o.k} ${o.type} · ${esc(o.exp)}</span><span>${f2(o.p)}</span><span class="fNo">SL ${f2(o.sl)}${slPct(o.p, o.sl)}</span>${r.isThree ? "" : `<span class="fOk">Book at ${f2(o.t2)} (1:2)</span>`}</div>` +
            `<div class="sMiss">Δ ${o.dl == null ? NF : o.dl.toFixed(2)} · Γ ${o.gm == null ? NF : o.gm.toFixed(4)} · Θ ${o.th == null ? NF : o.th.toFixed(2) + " (" + o.thp.toFixed(1) + " %/day)"} · IV ${o.iv == null ? NF : o.iv.toFixed(1)} · HV ${a.hv == null ? NF : a.hv.toFixed(1)}` +
            `${o.lv === "greeks" ? "" : " · SL fixed −" + FNO_CFG.SL_PCT + " %"}${o.thFrom ? ` · ${esc(o.thFrom.exp)} skipped (Θ ${o.thFrom.thp.toFixed(1)} %/day)` : ""}</div>` +
            (r.pick ? `<div class="sChips">${r.pick.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${PK_SHORT[x.k]}</span>`).join("")}</div>` : "");
      return `<div class="sCard" data-scrsym="${esc(q.symbol)}"><div class="sTop"><b>${esc(q.symbol)}${chBtn(q.symbol)}</b><span>${q.lp.toFixed(2)} <small class="${q.ch >= 0 ? "fOk" : "fNo"}">${q.ch >= 0 ? "+" : ""}${q.ch.toFixed(2)} %</small></span>
          <i class="${tagCls}">${esc(tag)} · ${a.score}/10${r.isThree ? TS_BADGE : ""}</i></div>
        <div class="sChips">${chips}</div>${lv}${a.go && r.three ? threeHtml(r) : ""}
        ${a.miss ? `<div class="sMiss">missing: ${esc(a.miss.join(", "))}</div>` : ""}</div>`;
    };
    const threeHtml = r => r.three.nw ? `<div class="${r.isThree ? "fLv sCe" : "sMiss"}"><span>⭐⭐⭐ ${r.isThree ? "" : r.three.late ? `✗ ${nth(r.three.late)} of the day, only the first ${ST.DAY} are taken · ` : r.three.ok ? "✗ not at the first call · " : "✗ "}score ${r.three.sc}/10${r.three.sc >= ST.SC ? " ✓" : ""} · Nifty ${r.three.nm == null ? NF : (r.three.nm > 0 ? "+" : "") + r.three.nm.toFixed(2) + " %" + (r.three.nm >= ST.NM ? " ✓" : "")}</span>${r.isThree ? `<span class="fOk">Book at ${f2(r.three.t2)} (1:2)</span>${r.three.nr ? `<span>${nrText(r.three.nr)}</span>` : ""}` : ""}</div>${r.isThree ? `<div class="sMiss">${MNY.line(logLoad().find(e => e.ts && e.day === istDate() && e.sym === r.q.symbol && e.strike === r.opt.k && e.type === r.opt.type) || {})}</div>` : ""}` : r.isThree ? `<div class="fLv sCe"><span>⭐⭐⭐ ${r.three.pt} points</span><span class="fOk">${r.three.l1 ? `1:1 ${f2(r.three.l1)} · ` : ""}1:2 ${f2(r.three.l2)} · 1:3 ${f2(r.three.l3)} · 1:4 ${f2(r.three.t2)}</span></div>` : `<div class="sMiss">⭐⭐⭐ ✗ ${r.three.ok ? "not at the first call" : `${r.three.pt} points, needs ${S3.cut}`}</div>`;
    // 18-Dec-2026: the 4 indices on top of the F&O Screener
    const chipsOf = P => P ? `<div class="sChips">${P.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${PK_SHORT[x.k]}</span>`).join("")}</div>` : "";
    const gkLine = (o, hv) => `<div class="sMiss">Δ ${o.dl == null ? NF : o.dl.toFixed(2)} · Γ ${o.gm == null ? NF : o.gm.toFixed(4)} · Θ ${o.th == null ? NF : o.th.toFixed(2) + " (" + o.thp.toFixed(1) + " %/day)"} · IV ${o.iv == null ? NF : o.iv.toFixed(1)} · HV ${hv == null ? NF : hv.toFixed(1)}` +
      `${o.lv === "greeks" ? "" : " · SL fixed −" + FNO_CFG.SL_PCT + " %"}${o.thFrom ? ` · ${esc(o.thFrom.exp)} skipped (Θ ${o.thFrom.thp.toFixed(1)} %/day)` : ""}</div>`;
    const idxCard = r => {
      if (r.err || !r.a) return `<div class="sCard"><div class="sTop"><b>${esc(r.q.symbol)}</b><i class="fNone">${esc(r.err || NF)}</i></div></div>`;
      const a = r.a, o = r.opt, go = a.go === "now", tagCls = go ? (r.q.side === -1 ? "fSell" : "fBuy") : /WATCH/.test(a.signal) ? "fWatch" : "fNone";
      const chips = a.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${esc(x.name.split(/[\s(]/)[0])}</span>`).join("");
      const lv = !go ? "" : !o ? `<div class="sMiss">${S.busy ? "Option loading…" : ""}</div>` : o.err ? `<div class="sMiss">${esc(o.err)}</div>` : !o.p ? `<div class="sMiss">premium ${NF}</div>`
        : `<div class="fLv sCe"><span>${o.k} ${o.type} · ${esc(o.exp)}</span><span>${f2(o.p)}</span><span class="fNo">SL ${f2(o.sl)}${slPct(o.p, o.sl)}</span><span class="fOk">Book at ${f2(o.t2)} (1:2)</span></div>` + gkLine(o, a.hv) + chipsOf(r.pick);
      return `<div class="sCard" data-scrsym="${esc(r.q.symbol)}"><div class="sTop"><b>${esc(r.q.symbol)}</b><span>${r.q.lp == null ? NF : r.q.lp.toFixed(2)} <small>${esc(r.exp || "")}</small></span>
          <i class="${tagCls}">${esc(a.signal)} · ${a.score}/${a.of}</i></div><div class="sChips">${chips}</div>${lv}</div>`;
    };
    const nxCard = r => { const a = r.a, o = r.opt, dn = r.q.side === -1; return `<div class="sHead">🎯 NIFTY strategy · weekly option</div><div class="sCard" data-scrsym="NIFTY"><div class="sTop"><b>NIFTY${chBtn("NIFTY")}</b><span>${r.q.lp == null ? NF : r.q.lp.toFixed(2)} <small class="${r.q.ch >= 0 ? "fOk" : "fNo"}">${r.q.ch == null ? "" : (r.q.ch >= 0 ? "+" : "") + r.q.ch.toFixed(2) + " %"}</small></span>
          <i class="${r.ok ? dn ? "fSell" : "fBuy" : "fNone"}">${r.ok ? "BUY " + (dn ? "PE" : "CE") : "No call"}${a ? ` · ${a.score}/8` : ""}</i></div>${a ? `<div class="sChips">${a.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${SHORT[x.k]}</span>`).join("")}</div>` : ""}
        ${r.ok && o ? `<div class="fLv sCe"><span>${o.k} ${o.type} · ${esc(o.exp)}</span><span>${f2(o.p)}</span><span class="fNo">SL ${f2(o.sl)}${slPct(o.p, o.sl)}</span></div><div class="fLv sCe"><span class="fOk">${r.lv.l2 ? `${r.lv.l1 ? `1:1 ${f2(r.lv.l1)} · ` : ""}1:2 ${f2(r.lv.l2)} · 1:3 ${f2(r.lv.l3)} · 1:4 ${f2(r.lv.t2)}` : `Book at ${f2(r.lv.t2)} (1:2)`}</span></div><div class="sMiss">${ONE ? MNY.line(logLoad().find(e => e.nx && e.day === istDate() && e.strike === o.k && e.type === o.type) || {}) : ""}</div>` : ""}${r.why ? `<div class="sMiss">${esc(r.why)}</div>` : ""}${r.q.side ? `<div class="sMiss">${r.f2 ? `${r.f2.ok ? "✅" : "❌"} Yesterday ${r.f2.y ? "with" : "against"} the call · range ${Math.round(r.f2.r)} % of a usual day${r.f2.ok ? "" : ", needs both"}` : NF}</div>` : ""}${r.src ? `<div class="sMiss">Candles: ${esc(r.src)}${r.srcWhy ? ` (Dhan: ${esc(r.srcWhy)})` : ""}</div>` : ""}</div>`; };
    const idxHtml = (S.nx ? nxCard(S.nx) : "") + (S.idx && S.idx.length ? `<div class="sHead">INDICES · option chain (not sent)</div>` + S.idx.map(idxCard).join("") : "") + (S.nx || S.idx && S.idx.length ? `<div class="sHead">SHARES</div>` : "");
    const L = q1(S, "list");
    if (!S.at) { L.innerHTML = S.busy ? "" : `<div class="fnoMsg">${native() ? "🔎 Scan now" : relay.busy ? "…" : "📱 No scan from the phone yet"}</div>`; return; }
// Nifty's card is made first in a scan: a fresh one stands above the older list, not in it
    const od = relayMode() ? "" : scrOld(S), nf = !relayMode() && S.nx && S.nx.at > S.at && istDate(new Date(S.nx.at)) === istDate(), head = relayMode() ? "" : od ? `<div class="sHead" data-old="1">LAST SCAN ${od} ${istHM(new Date(S.at))} · NOT TODAY'S CALLS</div>` : S.busy ? `<div class="sHead">LAST SCAN ${istHM(new Date(S.at))}</div>` : "";
    L.innerHTML = (nf ? nxCard(S.nx) : "") + head + `<div${od ? ' style="opacity:.55"' : ""}>` + (nf ? "" : idxHtml) + (calls.length ? calls.map(card).join("") : `<div class="fnoMsg">${od ? "No F&O call in that scan" : "No F&O call right now"}</div>`) +
      (watch.length ? `<div class="sHead">WATCH (${watch.length})</div>` + watch.map(card).join("") : "") + "</div>";
  }
  function scrRules() {
    const c = SCR_CFG, C = SCRS.fno;
    return `Step 1 (NSE list, all F&O stocks): up side = up today, above today's open, in the upper 40 % of today's range; down side = down today, below today's open, in the lower 40 %; the best ${C.per} of each side go on. ` +
      `Step 2 (Yahoo 15-min candles, 1 month): 10 checks - VWAP, EMA 9/21, Supertrend 10,3 (these 3 are a must), RSI ${c.RSI_UP[0]}–${c.RSI_UP[1]}, MACD histogram positive and rising, above the opening-range high, above pivot, last candle volume ≥ ${c.RVOL_MIN}× the same time on earlier days (green candle), above the daily EMA 20, Nifty UP; the down side uses the mirror (below, RSI ${c.RSI_DN[0]}–${c.RSI_DN[1]}, red candle, Nifty DOWN). ` +
      `Call = ≥ ${c.SIGNAL_SCORE}/10 with the 3 musts (RSI not above ${c.RSI_MAX} / not below ${c.RSI_MIN}), ${c.WINDOW[0]}–${c.WINDOW[1]}; WATCH = 4–5. ` +
      `F&O calls only: up side = BUY CE, down side = BUY PE - the ATM option of the nearest expiry (the next one when it expires today or tomorrow, or when its theta eats more than ${PICK.THETA_MAX_PCT} % of the premium a day), entry = its last price. ` +
          `Greeks (Δ delta, Γ gamma, Θ theta a day): Black-Scholes on NSE's IV of that strike, interest ${(RISK_FREE * 100).toFixed(2)} % (RBI repo rate, 04-Dec-2026), no dividend; HV 20 = the share's own yearly volatility from its last 20 days. ` +
          `SL = the share's SL (${c.ATR_MULT} × ATR below / above the entry) turned into premium with delta + gamma, kept between −${PICK.SL_MIN} % and −${ONE ? PICK.SL_TOP : PICK.SL_MAX} %; book everything at 1:2, SL stays till then (fixed SL −${FNO_CFG.SL_PCT} % only when NSE gives no IV). Options are read for the first ${C.optTop} calls. Tap a call for its option chain. ` +
          (ONE ? "" : `Indices (NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY) are checked in every scan too: the Option chain checklist all ✓ = BUY CE / PE on the ATM option (expiry and theta rule as above); the index's SL = spot ∓ ${c.ATR_MULT} × ATR(14) of 15-min candles. `) +
          `First step (every ⭐⭐⭐ call has passed it; on its own it is not shown or sent from 25-Dec-2026): shares = signal ${AG.FNO_FROM}–${AG.FNO_TO} with RSI ✓ + score ≥ ${PICK.SCORE_MIN}/10 + no resistance / support before the share's T1 + the share's own index not against the call + theta ≤ ${PICK.THETA_MAX_PCT} % a day + IV ≤ ${PICK.IV_HV_MAX}× HV 20 + bid–ask ≤ ${PICK.SPREAD_MAX_PCT} % and a price of today with a buyer and a seller + SL from the Greeks; indices = time ${AG.FNO_FROM}–${AG.FNO_TO} + checklist all ✓ + the same theta / IV / bid–ask / SL checks. ⭐⭐⭐ (stocks strategy): one of those shares with all 10 checks while Nifty has moved ${ST.NM} % or more with the call that day; only the first ${ST.DAY} calls of a day; SL never moved, all booked at 1:2. ⭐⭐⭐ and 🎯 Nifty calls get the phone notification; ⭐⭐⭐ go to Moltrix Edge, 🎯 Nifty to Moltrix Index. 🎯 Nifty strategy: only after a day that closed with the call and with 60 % or more of a usual day's range used today; ${AG.FNO_FROM}–${AG.FNO_TO}, at least 7 of 8 checks (no VWAP, no Volume) with EMA, Supertrend and RSI, clear till 1:1, IV ≤ ${PICK.IV_HV_MAX}× HV 20, bid–ask ≤ ${PICK.SPREAD_MAX_PCT} %, the weekly ATM option; the SL by the market: ¾ of what a usual 15-min candle (last ${NX.N}) moves the premium, ${NX.SL[0]}–${NX.SL[1]} %, not moved after the call, all booked at 1:2. ` +
      `Scan again every ${c.RESCAN_MIN} min while this tab is open; with 🔔 Background scan ON the app scans F&O every ${c.RESCAN_MIN} min ${c.WINDOW[0]}–${c.WINDOW[1]} on weekdays with the app closed (skipped when this tab scanned in the last 10 min) and adds the calls to the Log; a phone notification only for a new ⭐⭐⭐ call (once per option per day). ` +
      `Delay of Yahoo data: NOT FOUND. A checklist, not a prediction; not investment advice.`;
  }
  // buttons inside a Screener / Log view
  const chBtn = s => !relayMode() && native() ? ` <button type="button" class="mBtn" data-act="chart~${esc(s)}" aria-label="Chart of ${esc(s)}" style="padding:2px 9px">📈</button>` : "";      // the chart from Dhan (sec-chart.html)
  function actClick(e) {
    const b = e.target.closest("[data-act]"); if (!b) return false;
    const a = b.dataset.act;
    if (relayMode()) { if (a === "scan" || a === "logupd") relayLoad(true); return true; }   // website: only Reload
    if (a === "scan") scan(SC.fno); else if (a === "bg") scrBgToggle(); else if (a === "logupd") logUpdate(); else if (a === "logclr") logClear(); else if (a === "sumsend") { sumSendNow(); renderLog(); } else if (a === "btstop") window.mzFnoBt.stop(); else if (/^dh/.test(a)) window.mzFnoBt.dhan(a); else if (/^pp/.test(a) && window.mzPaper) mzPaper.act(a); else if (/^mn(set$|risk$|s~)/.test(a)) MNY.act(a); else if (/^chart~/.test(a) && window.mzPaper) mzPaper.chart(a.slice(6));
    return true;
  }

  // 12-Dec-2026: shared with Market → Order Block (js/order-block.js) - the same phone bridge, NSE / Yahoo readers and OneDrive sign-in
  window.mzMkt = { drivePut, PUT_WAIT, yahooOld, native, nativeOld, relayToken, nse, nseText, yahoo, listOf, marketOpen };

  // 29-Dec-2026: NSE's website is opened in the phone a little after the app itself (market hours only, F&O used in the last 3 days), so it is ready when F&O is opened
  const warmNse = () => { try { if (!native() || window.mzBgRun || relayMode() || clock || !marketOpen() || Date.now() - (+localStorage.getItem("fnoUsedAt") || 0) > 3 * 864e5 || state.busy || document.visibilityState !== "visible") return false; nseOld("/api/allIndices").then(j => { const v = (j && j.data || []).find(x => /INDIA VIX/i.test(x.index || x.indexSymbol || "")); if (v && num(v.last) > 0) { state.vix = num(v.last); state.vixAt = Date.now(); } }).catch(() => {}); return true; } catch (e) { return false; } };
  setTimeout(warmNse, 7000);
  window.mzFno = {
    bgWatch, watchCount: () => watchList().length,
    show() { const r = ensureRoot(); if (!r) return; state.open = true; try { localStorage.setItem("fnoUsedAt", String(Date.now())); } catch (e) {} r.classList.remove("hidden"); renderAll(); hsWatch(3000);
      if (relayMode()) { relayLoad(false); return; }
      if (!native()) return;
      if (state.tab === "scr") scrOpen(SC.fno);
      else if (state.tab === "log") logUpdate(); else refresh(!Object.keys(state.data).length); },
    hide() { state.open = false; clearTimeout(state.timer); clearTimeout(SC.fno.timer); clearTimeout(relay.timer); const r = $("fnoRoot"); if (r) r.classList.add("hidden"); },
    refresh() { if (relayMode()) { relayLoad(true); return; } if (state.tab === "scr") scan(SC.fno); else if (state.tab === "log") logUpdate(); else refresh(true); },
    bgScan,
    // for the backtest (js/fno-bt.js): the Screener's own rules, run at a past moment
    _bt: { usual15, nxSl, slTop: PICK.SL_TOP, MNY, stockOf, stDay: ST.DAY, ONE, expsOf, analyse, quoteOf, ltp, lotOf, expISO, chainOnly, mktOpen: marketOpen, half: HS_ICON, hsOn, netOf, isDone, s3: { points: x => s3Points(x), cut: S3.cut, g: S3.g }, native, callT, yahoo, listOf, logLoad: () => logLoad(), prefilter, hvMedian, optCost, greeks, nCdf, tick, optLevels, niftyBias: b => niftyBias(b, MK.in), nxFilter, NX, tenChecks: (b, nb, side) => tenChecks(b, nb, side, MK.in), indexChecks: (b, nb, side) => tenChecks(b.map(x => x.v ? Object.assign({}, x, { v: 0 }) : x), nb, side, MK.in, true),
      PICK, AG, RISK_FREE, PER: SCRS.fno.per, TOP: SCRS.fno.optTop, day: t => mDay(MK.in, t), hm: t => mSlot(MK.in, t), at: (t, f) => { clock = t * 1000; try { return f(); } finally { clock = 0; } },
      lots: async () => { try { await lotCsv(); } catch (e) {} return lotLoad().l; }, redraw: () => renderLog(), saved: () => relayQueue() },
    _test: { warmNse, chainLast, expKept, refresh: a => refresh(a), nxBars, NXD, slotNow, usual15, nxSl, stockOf, nrText, dayMove, secLog, secBars, nxRun, nxFilter, scanNx, NX, relayPack: s => relayPack(s), proofOf, proofBox, PROOF, sumRun, sumOnOpen, loadImg, SUM, quoteOf, realOf, lateBars, lotOf, sendCalls, dueNow, bgWatch, watched, logTrim, stale, isDone, studyHtml: L => studyHtml(L), logCloseOptions, inSumHs: d => sumRows(d, 4), HS, hsOn, hsTell, hsBox, hsWatch, S3, s3Points, threeOf, optCost, netOf, capOf, capLoad, netStats, netBox, slPct, setCaps: x => { CAPS = x; capTry = null; }, hdISO, optFor, idxPickChecks, sumRows, sumJpg, eodSummary, findLot, hvMedian, logWatchOptions, stats, scrNotify: list => scrNotify(SC.fno, list), logLoad: () => logLoad(), logSave: L => logSave(L), scr: SC.fno,
      indexTrend, pickChecks, scrChecks: (bars, nb, side) => tenChecks(bars, nb, side, MK.in), niftyBias, prefilter, parseChain, analyse, signal, sellSetup, trendOf, gamma, expISO, dte, FNO_CFG, state }
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.open && state.tab === "chain") refresh(false); sumOnOpen(); });
  if (!/scr-bg/.test(location.pathname)) setTimeout(sumOnOpen, 15000);
})();
