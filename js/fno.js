/* ===================== F&O (Market → F&O) =====================
   Option chain + OI / PCR / max pain, BUY CE / PE checklist, expiry-day gamma alert and option-selling setup for
   NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY and F&O stocks. The data comes from NSE on the phone itself (the Moltrix
   Android app opens NSE's own page in the background and asks its option-chain API; Yahoo gives the price candles),
   because NSE blocks cloud servers. Rules are mechanical and written in FNO_CFG. Not investment advice.
   Missing data stays missing (shown as NOT FOUND), never guessed.
   03-Dec-2026: two screeners on one engine - F&O → Screener gives option calls only (BUY CE / BUY PE on F&O stocks),
   Market → Intraday (window.mzIntra) gives share calls only (BUY / SELL on NIFTY 500); each has its own Log. ===== */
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
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const NF = "NOT FOUND";
  const mzErrAdd = (src, msg) => { try { if (window.mzErr) window.mzErr(src, msg); } catch (e) {} };
  const native = () => !!(window.MoltrixApp && typeof MoltrixApp.mkGet === "function" && typeof MoltrixApp.mkTake === "function");
  const nativeOld = () => !!(window.MoltrixApp && !native());

  // ---------- website relay (03-Dec-2026) ----------
  // NSE blocks cloud servers and browsers, so only the phone app can scan. After every scan (in the app or the 🔔 Background
  // scan) the phone saves the screeners' last results + both Logs to the signed-in user's OneDrive (app folder, scr_relay.json);
  // the website (no MoltrixApp) shows them read-only: Screener + Log of F&O and Intraday (India / USA), no Option chain.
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
  const relayPack = S => ({ at: S.at, universe: S.universe, src: S.src || "", total: S.total, err: S.err || "", nifty: S.nifty || null,
    list: S.list.filter(x => x.a && (x.a.go || x.a.signal === "WATCH")).map(x => ({ q: x.q, a: x.a, opt: x.opt || null, pick: x.pick || null, isPick: !!x.isPick })),
    idx: (S.idx || []).map(x => ({ q: x.q, a: x.a, opt: x.opt || null, pick: x.pick || null, isPick: !!x.isPick, exp: x.exp || "", err: x.err || "" })) });
  async function relayPush() {
    if (!native()) return;
    let P = {}; try { P = JSON.parse(localStorage.getItem(RELAY_KEY) || "{}") || {}; } catch (e) { P = {}; }
    for (const w of ["fno", "intra", "us"]) { const S = SC[w]; if (S.at && S.at >= ((P[w] && P[w].at) || 0)) P[w] = relayPack(S); }
    try { localStorage.setItem(RELAY_KEY, JSON.stringify(P)); } catch (e) {}
    // 17-Dec-2026: each call carries ag (A-grade, the same rule as the app) - the Moltrix Intraday / F&O Telegram bots post only those
    // 18-Dec-2026: for F&O option calls ag = ⭐ Pick, so Moltrix Edge posts only the ⭐ Pick calls (2–4 a day at most)
    // 18-Dec-2026: Intraday share calls ag = ⭐ Intraday Pick (A-grade stopped working), so Moltrix Pulse posts only those
    const withAg = L => L.map(e => Object.assign({}, e, { ag: e.kind === "opt" ? !!e.pk : ipick(e) }));
    let sum = null; try { sum = JSON.parse(localStorage.getItem("callSumMeta") || "null"); } catch (e) {}
    let holidays = null; try { holidays = await nseHolidays(); } catch (e) {}
    const body = JSON.stringify({ v: 1, t: Date.now(), packs: P, logs: { fno: withAg(logLoad("fno")), intra: withAg(logLoad("intra")) }, sum, holidays });
    const tok = await relayToken();
    const r = await fetch(RELAY_URL, { method: "PUT", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" }, body });
    if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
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
  let relayQ = 0;
  function relayQueue() {
    if (!native()) return;
    clearTimeout(relayQ);
    relayQ = setTimeout(() => relayPush().catch(e => mzErrAdd("Screener → website", String(e && e.message || e))), 2000);
  }
  async function relayLoad(force) {
    if (!relayMode()) return;
    clearTimeout(relay.timer);
    const again = () => { relay.timer = setTimeout(() => { if (state.open || ist.open) relayLoad(true); }, RELAY_EVERY); };
    if (relay.busy) return;
    if (!force && relay.at && Date.now() - relay.at < RELAY_EVERY) { relayApply(); again(); return; }
    relay.busy = true; relay.err = ""; relayApply();
    try {
      const tok = await relayToken();
      const r = await fetch(RELAY_URL, { headers: { Authorization: "Bearer " + tok }, cache: "no-store" });
      if (r.status === 404) { relay.data = null; relay.err = "📱 Nothing from the phone yet"; }
      else if (!r.ok) throw new Error("OneDrive HTTP " + r.status);
      else relay.data = await r.json();
      relay.at = Date.now();
    } catch (e) { relay.err = "⚠️ " + String(e && e.message || e); }
    relay.busy = false; relayApply(); again();
  }
  function relayApply() {   // the phone's last results into the screeners, then draw what is open
    const P = (relay.data && relay.data.packs) || {};
    for (const w of ["fno", "intra", "us"]) Object.assign(SC[w], { at: 0, universe: 0, src: "", total: 0, err: "", nifty: null, list: [], idx: [] }, P[w] || {}, { busy: false });
    if (state.open) renderAll();
    if (ist.open) intraRender();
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
  const call = (fn, ...a) => new Promise(res => {
    const id = "mk" + (++seq) + "_" + Date.now().toString(36);
    pend.set(id, res);
    try { MoltrixApp[fn](id, ...a); } catch (e) { pend.delete(id); res({ s: 0, t: String(e) }); return; }
    setTimeout(() => { if (pend.has(id)) { pend.delete(id); res({ s: 0, t: "timeout" }); } }, 32000);
  });
  window.mzNativeCall = call;   // also used by Moltrix Sheet (GOOGLEFINANCE, IMPORT…)
  const json = r => { try { return r && r.s === 200 ? JSON.parse(r.t) : null; } catch (e) { return null; } };
  let nseBase = (() => { try { return localStorage.getItem("fnoNseBase") || FNO_CFG.NSE_BASES[0]; } catch (e) { return FNO_CFG.NSE_BASES[0]; } })();
  async function nse(path) {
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
  async function yahoo(sym, interval, range) {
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
    const T = (Date.parse(iso + "T10:00:00Z") - Date.now()) / (365 * 86400000);   // 15:30 IST = 10:00 UTC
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
  const isIndex = s => FNO_CFG.INDICES.some(x => x.s === s);
  const ySym = s => (FNO_CFG.INDICES.find(x => x.s === s) || {}).y || (s + ".NS");
  async function load(sym, withTrend) {
    const type = isIndex(sym) ? "Indices" : "Equity";
    let exps = (state.data[sym] && state.data[sym].exps) || null;
    if (!exps) { const ci = await nse("/api/option-chain-contract-info?symbol=" + encodeURIComponent(sym)); exps = (ci && ci.expiryDates) || []; if (!exps.length) throw new Error(sym + ": no expiry dates from NSE"); }
    const today = istDate(); exps = exps.filter(e => !expISO(e) || expISO(e) >= today);
    const exp = state.exp[sym] && exps.includes(state.exp[sym]) ? state.exp[sym] : exps[0];
    const j = await nse(`/api/option-chain-v3?type=${type}&symbol=${encodeURIComponent(sym)}&expiry=${encodeURIComponent(exp)}`);
    const ch = parseChain(j, exp), a = analyse(ch);
    if (!a) throw new Error(sym + ": empty option chain");
    const d = { sym, exps, exp, ch, a, at: Date.now(), tr: (state.data[sym] || {}).tr || null };
    if (withTrend) { try { d.tr = trendOf(await yahoo(ySym(sym)), isIndex(sym)); } catch (e) { d.tr = null; } }
    d.sig = signal(ch, a, d.tr);
    logWatchOptions(sym, ch);
    if (d.sig.sl && /^BUY (CE|PE)$/.test(d.sig.signal)) logAdd({ kind: "opt", src: "chain", sym, exp, strike: d.sig.strike, type: d.sig.type, t: Math.floor(Date.now() / 1000), entry: d.sig.prem, sl: d.sig.sl, t1: d.sig.t1, t2: d.sig.t2,
      score: d.sig.best.pass, of: d.sig.best.chk.length, ck: ckOf(d.sig.best.chk), pcr: d.a.pcr, dte: dte(exp) });
    state.data[sym] = d;
    return d;
  }
  async function loadVix() {
    if (Date.now() - state.vixAt < 5 * 60000 && state.vix !== null) return;
    try { const j = await nse("/api/allIndices"); const v = (j && j.data || []).find(x => /INDIA VIX/i.test(x.index || x.indexSymbol || "")); state.vix = v ? num(v.last) : null; state.vixAt = Date.now(); } catch (e) {}
  }
  async function refresh(all) {
    if (state.busy || !native()) return;
    state.busy = true; state.err = ""; renderStatus("…");
    try {
      await loadVix();
      try { const d = await load(state.sel, true); d.g = gamma(state.sel, d.ch, d.a); } catch (e) { state.err = e.message || String(e); mzErrAdd("F&O " + state.sel, state.err); }
      renderAll();
      if (all || Date.now() - state.allAt > FNO_CFG.POLL_ALL_S * 1000) {
        for (const x of FNO_CFG.INDICES) if (x.s !== state.sel) { try { await load(x.s, true); } catch (e) {} renderCards(); }
        state.allAt = Date.now();
      }
    } finally { state.busy = false; renderAll(); schedule(); widgetPush(); }
  }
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
      if (tab) { state.tab = tab.dataset.ftab; try { localStorage.setItem("fnoTab", state.tab); } catch (x) {} renderAll();
        if (relayMode()) { relayLoad(false); return; }
        clearTimeout(SC.fno.timer);
        if (state.tab === "scr") scrOpen(SC.fno);
        else if (state.tab === "log") logUpdate("fno"); else refresh(false); return; }
      if (actClick("fno", e)) return;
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
  function renderCards() {
    const box = $("fnoCards"); if (!box) return;
    box.innerHTML = FNO_CFG.INDICES.map(x => {
      const d = state.data[x.s];
      return `<button type="button" class="fCard${state.sel === x.s ? " on" : ""}" data-fsym="${x.s}"><b>${x.s}</b>
        <span class="fSpot">${d ? d.ch.spot.toFixed(2) : "…"}</span>
        <span>PCR ${d && d.a.pcr !== null ? d.a.pcr.toFixed(2) : "…"}</span>
        <span class="fExp">${d ? "Exp " + esc(d.exp.replace(/-\d{4}$/, "")) + (dte(d.exp) !== null ? " · " + (dte(d.exp) === 0 ? "today" : dte(d.exp) + "d") : "") : ""}</span>
        <i class="${d ? sigCls(d.sig.signal) : "fNone"}">${d ? esc(d.sig.signal) : "…"}</i></button>`;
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
        SC.fno.view = $("fnoScrView"); LV.fno.view = $("fnoLogView");
      }
      r.querySelector('[data-k="relay"]').textContent = relayNote();
      r.querySelectorAll("[data-ftab]").forEach(b => b.classList.toggle("on", b.dataset.ftab === state.tab));
      $("fnoScrView").classList.toggle("hidden", state.tab !== "scr");
      $("fnoLogView").classList.toggle("hidden", state.tab !== "log");
      if (state.tab === "scr") renderScr(SC.fno); else renderLog("fno");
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
      SC.fno.view = $("fnoScrView"); LV.fno.view = $("fnoLogView");
    }
    r.querySelectorAll("[data-ftab]").forEach(b => b.classList.toggle("on", b.dataset.ftab === state.tab));
    $("fnoChainView").classList.toggle("hidden", state.tab !== "chain");
    $("fnoScrView").classList.toggle("hidden", state.tab !== "scr");
    $("fnoLogView").classList.toggle("hidden", state.tab !== "log");
    if (state.tab === "scr") { renderScr(SC.fno); return; }
    if (state.tab === "log") { renderLog("fno"); return; }
    renderCards();
    const d = state.data[state.sel], body = $("fnoBody");
    const sel = $("fnoExp");
    if (d) { sel.innerHTML = d.exps.map(e => `<option${e === d.exp ? " selected" : ""}>${esc(e)}</option>`).join(""); sel.classList.remove("hidden"); } else sel.classList.add("hidden");
    const age = d ? Math.round((Date.now() - d.at) / 60000) : null;
    renderStatus(state.busy ? "Loading…" : state.err ? "⚠️ " + state.err : d ? `${d.sym} · ${d.ch.ts || istHM(new Date(d.at))}${age ? ` · ${age} min ago` : ""}${marketOpen() ? "" : " · market closed"}` : "");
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
      <div class="fBox"><div class="fHead">🎯 Signal <i class="${sigCls(s.signal)}">${esc(s.signal)}</i></div>
        ${s.sl ? `<div class="fLv"><span>${esc(s.strike + " " + s.type)}</span><span>Entry ${f2(s.prem)}</span><span class="fNo">SL ${f2(s.sl)}</span><span class="fOk">T1 ${f2(s.t1)}</span><span class="fOk">T2 ${f2(s.t2)}</span></div>` : ""}
        <div class="fTwo"><div><div class="fSub">BUY CE ${s.ce.pass}/${s.ce.chk.length}</div><ul class="fChk">${chkList(s.ce)}</ul></div>
        <div><div class="fSub">BUY PE ${s.pe.pass}/${s.pe.chk.length}</div><ul class="fChk">${chkList(s.pe)}</ul></div></div></div>
      <div class="fBox"><div class="fHead">⚡ Expiry-day gamma ${g.isExp ? `<i class="${g.hits && g.hits.length ? "fSell" : "fNone"}">${g.hits && g.hits.length ? "ALERT" : "watching"}</i>` : ""}</div>
        ${g.isExp ? (g.hits && g.hits.length ? `<ul class="fChk">${g.hits.map(h => `<li><b class="fSell">${esc(h.k)}</b> ${f2(h.from)} → ${f2(h.now)} <small>+${h.pct.toFixed(0)} %</small></li>`).join("")}</ul>`
          : `<small>ATM ± 2 · from ${esc(g.from)} · ${g.samples || 0} readings</small>`) : `<small>Expiry ${esc(ch.exp)}${dte(ch.exp) !== null ? ` · ${dte(ch.exp)} day(s) left` : ""}</small>`}
        ${gwHtml()}</div>
      <div class="fBox"><div class="fHead">🛡️ Option selling ${ss ? `<i class="${ss.ok ? "fBuy" : "fNone"}">${ss.ok ? "SETUP OK" : "NOT NOW"}</i>` : ""}</div>
        ${ss ? `<div class="fLv"><span>Sell ${ss.sp} PE ${f2(ss.pP)}</span><span>Sell ${ss.sc} CE ${f2(ss.cP)}</span><span>Credit ${f2(ss.credit)}</span></div>
          <div class="fLv"><span>Break-even ${f2(ss.beDn)} – ${f2(ss.beUp)}</span></div>
          ${ss.hc !== null && ss.hp !== null ? `<div class="fLv"><span>Hedge: buy ${ss.hp} PE ${f2(ss.hpP)} · ${ss.hc} CE ${f2(ss.hcP)}</span><span>Net ${f2(ss.condor)}</span><span class="fNo">Max loss ${f2(ss.maxLoss)}</span></div>` : ""}
          <ul class="fChk">${ss.chk.map(x => `<li>${mark(x.ok)} ${esc(x.name)} <small>${esc(x.txt)}</small></li>`).join("")}</ul><small>per unit · × lot size</small>` : `<small>${NF}</small>`}</div>
      <div class="fBox fChainBox"><div class="fHead">📋 Option chain <small>${esc(ch.exp)} · ΔOI CE ${fmtN(a.ceD)} · PE ${fmtN(a.peD)}</small></div>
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
    const cfg = { syms: FNO_CFG.INDICES.map(x => x.s), base: nseBase, from: FNO_CFG.GAMMA_FROM, jump: FNO_CFG.GAMMA_JUMP_PCT, win: FNO_CFG.GAMMA_WIN_MIN, minPrem: FNO_CFG.GAMMA_MIN_PREM };
    try { MoltrixApp.gammaWatch(!on, JSON.stringify(cfg)); } catch (e) {}
    setTimeout(renderAll, 300);
  }
  function rulesText() {
    const c = FNO_CFG;
    return `BUY CE: 5-min EMA9 > EMA21 and price above EMA21; price above VWAP (stocks) or up in the last 15 min (indices); PCR ≥ ${c.PCR_BULL}; ATM ± ${c.NEAR_STEPS} put writing more than call writing; ≥ ${c.ROOM_PCT} % room to the biggest CE OI strike; ${c.SIG_WINDOW[0]}–${c.SIG_WINDOW[1]}. BUY PE: the mirror (PCR ≤ ${c.PCR_BEAR}). ATM option; SL −${c.SL_PCT} %, T1 +${c.T1_PCT} %, T2 +${c.T2_PCT} % of the premium. ` +
      `Gamma alert: expiry day after ${c.GAMMA_FROM}, an ATM ± 2 premium up ≥ ${c.GAMMA_JUMP_PCT} % within ${c.GAMMA_WIN_MIN} min (on this screen; with 🔔 Background watch ON the app also watches all 4 indices on their own expiry day, 11:00–15:30, with the screen off - a notification shows while it runs). ` +
      `Option selling: sell the biggest-OI CE above / PE below the price, hedge ${c.SELL_HEDGE_STEPS} strikes further; VIX ≤ ${c.SELL_VIX_MAX}, PCR ${c.SELL_PCR[0]}–${c.SELL_PCR[1]}, ≤ ${c.SELL_MAX_DTE} days to expiry. ` +
      `Data: NSE (on this phone) and Yahoo 5-min candles; delay NOT FOUND. Rules are a checklist, not a prediction; not investment advice.`;
  }



  // ================= SIGNAL LOGS: every call and what really happened after it =================
  // Two logs (03-Dec-2026): F&O (fnoSigLog) keeps option calls only - Option chain BUY CE / PE and F&O Screener BUY CE / PE;
  // Intraday (intraSigLog) keeps share calls only - Intraday Screener BUY / SELL.
  // Shares: checked on Yahoo 15-min candles - entry reached within 3 candles (else EXPIRED), then SL / T1 / T2 in candle
  // order (SL and a target in the same candle = SL, so results never look better than they were), squared off at 15:15.
  // Options: NSE gives no premium candles here, so the premium is checked each time its chain is read (F&O screen, Screener
  // scan, ⟳ Update results, background scan).
  const LOGS = { fno: "fnoSigLog", intra: "intraSigLog" }, LOG_MAX = 1000, PEND_CANDLES = 3;
  // markets of the share screeners (03-Dec-2026): India (NSE) and USA (Yahoo); times on each market's own clock
  const MK = {
    in: { id: "in", tz: "Asia/Kolkata", open: "09:15", close: "15:30", win: ["09:30", "14:45"], sq: "15:15", sfx: ".NS", tick: 0.05, bias: "^NSEI", biasName: "Nifty", lbl: "" },
    us: { id: "us", tz: "America/New_York", open: "09:30", close: "16:00", win: ["09:45", "15:15"], sq: "15:45", sfx: "", tick: 0.01, bias: "^GSPC", biasName: "S&P 500", lbl: " ET" }
  };
  const tzP = (d, tz) => Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
    .formatToParts(d || new Date()).map(p => [p.type, p.value]));
  const mHM = (m, d) => { const p = tzP(d, m.tz); return `${p.hour === "24" ? "00" : p.hour}:${p.minute}`; };
  const mDate = (m, d) => { const p = tzP(d, m.tz); return `${p.year}-${p.month}-${p.day}`; };
  const mOpen = m => { const p = tzP(new Date(), m.tz); if (p.weekday === "Sat" || p.weekday === "Sun") return false; const hm = mHM(m); return hm >= m.open && hm <= m.close; };
  const mDay = (m, t) => mDate(m, new Date(t * 1000)), mSlot = (m, t) => mHM(m, new Date(t * 1000));
  const mTick = (m, v) => Math.round(v * (1 / m.tick)) / (1 / m.tick);
  const mkOf = e => MK[e && e.mkt === "us" ? "us" : "in"];
  const logLoad = (w = "fno") => { if (relayMode() && relay.data) return (relay.data.logs && relay.data.logs[w]) || []; try { return JSON.parse(localStorage.getItem(LOGS[w]) || "[]"); } catch (e) { return []; } };
  const logSave = (w, L) => { try { localStorage.setItem(LOGS[w], JSON.stringify(L.slice(-LOG_MAX))); } catch (e) {} };
  (function splitOldLog() {   // share signals saved before 03-Dec-2026 in the F&O log go to the Intraday log
    try {
      if (localStorage.getItem("sigLogSplit")) return;
      const F = logLoad("fno"), S = F.filter(e => e.kind === "stock");
      if (S.length) { logSave("intra", logLoad("intra").concat(S).sort((a, b) => (a.at || 0) - (b.at || 0))); logSave("fno", F.filter(e => e.kind !== "stock")); }
      localStorage.setItem("sigLogSplit", "1");
    } catch (e) {}
  })();
  (function freshStart() {   // 03-Dec-2026 (the user's choice): both logs emptied once - the study starts with the new rules only
    try { if (localStorage.getItem("sigLogFresh") === "2026-12-03") return; logSave("fno", []); logSave("intra", []); localStorage.setItem("sigLogFresh", "2026-12-03"); } catch (e) {}
  })();
  (function fnoFresh18Dec() {   // 18-Dec-2026 (the user's choice): F&O log - calls before 18-Dec-2026 (old rules, mostly SL) removed once
    try { if (localStorage.getItem("fnoLogFresh") === "2026-12-18") return; logSave("fno", logLoad("fno").filter(e => e.day >= "2026-12-18")); localStorage.setItem("fnoLogFresh", "2026-12-18"); } catch (e) {}
  })();
  const ckOf = chk => Object.fromEntries((chk || []).map(x => [x.k || x.name, x.ok === true ? 1 : x.ok === false ? 0 : null]));   // what each check said, for the 📊 Study
  // ---------- A-grade (09-Dec-2026, from the study of the 03–09 Dec logs) ----------
  // Every call is still made and logged as before; A-grade only marks the calls that did best in that study, so the two can be
  // compared over the next weeks. Phone notifications go only for A-grade calls (USA: still 10/10 - too few US calls to study).
  // F&O (Screener calls): signal 10:00–14:00 IST and the RSI check ✓.
  // Intraday India: last candle volume below the usual (< 1×); BUY only from 12:00 with Nifty UP; SELL only before 12:00.
  const AG = { FNO_FROM: "10:00", FNO_TO: "14:00", RV_MAX: 1, SPLIT: "12:00" };
  function aGrade(e) {
    if (!e || !e.ck || !e.t) return false;
    if (e.kind === "opt") { if (e.src !== "scr") return false; const hm = istHM(new Date(e.t * 1000)); return hm >= AG.FNO_FROM && hm < AG.FNO_TO && e.ck.rsi === 1; }
    if (e.mkt === "us" || e.rv == null || !(e.rv < AG.RV_MAX)) return false;
    const hm = mSlot(MK.in, e.t);
    return e.side === -1 ? hm < AG.SPLIT : hm >= AG.SPLIT && e.ck.nifty === 1;
  }
  const rowA = (S, x) => !!(x && x.a && x.a.go === "now") && aGrade(S.w === "fno"
    ? { kind: "opt", src: "scr", t: Math.floor((S.at || Date.now()) / 1000), ck: ckOf(x.a.chk) }
    : { kind: "stock", mkt: SCRS[S.w].mk, side: x.q.side, t: x.a.t, rv: x.a.rv, ck: ckOf(x.a.chk) });
  const AG_BADGE = ' <b class="fOk agB" title="A-grade">A</b>';
  // ---------- ⭐ Intraday Pick (18-Dec-2026, from the user's Intraday 📊 Study screenshot of 18-Dec, 667 closed calls 03–17 Dec) ----------
  // A-grade did worse than the other calls (Avg R +0.03 against +0.14; week by week +0.03 / +0.03 against +0.09 / +0.18), so phone
  // notifications and Moltrix Pulse now go by this rule instead. Each limit is the better side of a split in that Study:
  // SL distance ≥ 1 % (1–2 %: 80 calls, +0.34 R; ≥ 2 %: 20, +0.58 - against 0.5–1 %: 502, +0.09); score 7 or 8 (+0.20 / +0.23 -
  // 9/10 +0.02, 10/10 +0.09, 6/10 −0.02); signal 09:30–10:30 (+0.14) or 12:00–13:30 (+0.22) - not 10:30–12:00 (+0.03) or after
  // 13:30 (T1+ 15 %); BUY with RSI ≤ 70 (70–75: SL 53 %, +0.07). India only. Found on the same calls it is shown on, so it must be
  // checked on new calls - the Study shows both.
  const IPK = { RISK_MIN: 1, SCORES: [7, 8], SLOTS: [["09:30", "10:30"], ["12:00", "13:30"]], BUY_RSI_MAX: 70, FROM_DAY: "2026-12-18" };
  function ipick(e) {   // e: a log entry, or { mkt, side, score, risk, rsi, t } of a live call
    if (!e || e.mkt === "us" || e.risk == null || e.score == null || !e.t) return false;
    const hm = mSlot(MK.in, e.t);
    return e.risk >= IPK.RISK_MIN && IPK.SCORES.includes(e.score) && IPK.SLOTS.some(([a, b]) => hm >= a && hm < b)
      && (e.side === -1 || (e.rsi != null && e.rsi <= IPK.BUY_RSI_MAX));
  }
  const ipRow = (S, x) => S.w === "intra" && !!(x && x.a && x.a.go === "now") && ipick({ mkt: "in", side: x.q.side, score: x.a.score, risk: x.a.riskPct, rsi: x.a.rsi, t: x.a.t });
  function logAdd(e) {
    if (!e.entry || !e.sl || e.entry === e.sl) return;
    const w = e.kind === "opt" ? "fno" : "intra", L = logLoad(w), day = e.kind === "opt" ? istDate(new Date(e.t * 1000)) : mDay(mkOf(e), e.t);
    const key = e.kind === "opt" ? `${day}|opt|${e.sym}|${e.strike}${e.type}${e.src === "chain" ? "|chain" : ""}` : `${day}|stock|${e.mkt === "us" ? "us|" : ""}${e.sym}`;
    if (L.some(x => x.key === key)) return;          // one call per stock (per option strike) per day
    L.push(Object.assign({ key, day, status: e.kind === "opt" ? "ACTIVE" : "PENDING", at: Date.now() }, e));
    logSave(w, L);
  }
  const dayOver = (day, m) => { m = m || MK.in; const d = mDate(m); return day < d || (day === d && mHM(m) >= m.close); };
  // 18-Dec-2026: bars may be 15-min or 1-min (live watch of ⭐ calls): the entry window is PEND_CANDLES × 15 min of time;
  // the call is squared off from the market's square-off time (15:15 IST), not only after the close
  const sqOver = (day, m) => dayOver(day, m) || (day === mDate(m) && mHM(m) >= m.sq);
  function evalStock(e, bars, tf) {
    tf = tf || 900;
    const s = e.side === -1 ? -1 : 1, m = mkOf(e), pendEnd = e.t + PEND_CANDLES * 900;
    const B = bars.filter(b => mDay(m, b.t) === e.day && b.t >= e.t && mSlot(m, b.t) < m.sq);
    const risk = Math.abs(e.entry - e.sl), out = { status: "PENDING", r: null };
    const reach = (b, lv) => s > 0 ? b.h >= lv : b.l <= lv;          // price went to a level in the trade's direction
    const stop = b => s > 0 ? b.l <= e.sl : b.h >= e.sl;
    let i = 0, inAt = -1;
    for (; i < B.length && B[i].t < pendEnd; i++) if (reach(B[i], e.entry)) { inAt = i; break; }
    if (inAt < 0) { out.status = (B.length && B[B.length - 1].t + tf >= pendEnd) || sqOver(e.day, m) ? "EXPIRED" : "PENDING"; return out; }
    let t1 = false;
    for (let j = inAt; j < B.length; j++) {
      const b = B[j];
      if (stop(b)) { if (t1) { out.status = "T1"; out.r = 1; } else { out.status = "SL"; out.r = -1; } out.endAt = mSlot(m, b.t); return out; }
      if (reach(b, e.t2)) { out.status = "T2"; out.r = 2; out.endAt = mSlot(m, b.t); return out; }
      if (reach(b, e.t1)) t1 = true;
    }
    const last = B[B.length - 1];
    if (sqOver(e.day, m)) {
      if (t1) { out.status = "T1"; out.r = 1; } else { out.status = "SQ OFF"; out.r = Math.round(s * (last.c - e.entry) / risk * 100) / 100; out.exit = last.c; }
    } else { out.status = t1 ? "ACTIVE · T1" : "ACTIVE"; out.r = null; }
    return out;
  }
  // 18-Dec-2026: today's ⭐ calls are checked on 1-minute candles (the live watch uses the same), all others on 15-min candles
  async function logEvalStocks(onlyStar) {
    const today = mDate(MK.in), star = e => e.mkt !== "us" && e.day === today && ipick(e);
    const L = logLoad("intra"), open = L.filter(e => e.kind === "stock" && !e.final && (!onlyStar || star(e)));
    const gk = e => e.sym + mkOf(e).sfx + (star(e) ? "|1m" : "|15m"), groups = [...new Set(open.map(gk))];
    for (const g of groups) {
      const [ys, tfk] = g.split("|"), mine = open.filter(e => gk(e) === g), old = mine.some(e => Date.parse(e.day) < Date.now() - 4 * 86400000);
      let bars = null; try { bars = tfk === "1m" ? await yahoo(ys, "1m", "1d") : await yahoo(ys, "15m", old ? "1mo" : "5d"); } catch (e) { bars = null; }
      if (!bars) continue;
      mine.forEach(e => { const r = evalStock(e, bars, tfk === "1m" ? 60 : 900); Object.assign(e, r, { final: dayOver(e.day, mkOf(e)) && !/^(PENDING|ACTIVE)/.test(r.status) }); });
    }
    // save into the log as it is NOW: the app and the background scan (same phone storage) may add calls while candles load
    const upd = new Map(open.map(e => [e.key, e])), L2 = logLoad("intra");
    logSave("intra", L2.map(e => upd.get(e.key) || e));
  }
  const OPT_SQ = "15:15";
  function logWatchOptions(sym, ch) {
    const L = logLoad("fno"); let changed = false;
    L.filter(e => e.kind === "opt" && !e.final && e.sym === sym).forEach(e => {
      if (e.day !== istDate() || (e.exp && ch.exp && e.exp !== ch.exp)) return;    // same strike of another expiry is another option
      const row = ch.rows.find(r => r.k === e.strike), lp = row ? ltp(e.type === "CE" ? row.ce : row.pe) : null;
      if (lp === null || !marketOpen()) return;
      e.seen = (e.seen || 0) + 1; e.lastP = lp; e.seenAt = Date.now(); changed = true;
      if (lp <= e.sl) { Object.assign(e, e.t1hit ? { status: "T1", r: 1 } : { status: "SL", r: -1 }, { final: true, endAt: istHM() }); }
      else if (lp >= e.t2) Object.assign(e, { status: "T2", r: 2, final: true, endAt: istHM() });
      else if (lp >= e.t1) { e.t1hit = true; e.status = "ACTIVE · T1"; }
      // 21-Dec-2026 (user): option calls are squared off at 15:15 like Intraday (was only after the market), at this minute's premium -
      // the live watch then sends the square-off to Moltrix Edge at once; T1 already hit → closed as T1 (+1R)
      if (!e.final && istHM() >= OPT_SQ) Object.assign(e, e.t1hit ? { status: "T1", r: 1 } : { status: "SQ OFF", r: Math.round((lp - e.entry) / (e.entry - e.sl) * 100) / 100 }, { final: true, endAt: istHM() });
    });
    if (changed) logSave("fno", L);
  }
  function logCloseOptions() {   // after the day: options never seen again are not counted
    const L = logLoad("fno"); let changed = false;
    L.filter(e => e.kind === "opt" && !e.final && dayOver(e.day)).forEach(e => {
      changed = true; e.final = true;
      if (e.t1hit) Object.assign(e, { status: "T1", r: 1 });
      else if (e.seen > 1 && e.lastP != null) Object.assign(e, { status: "SQ OFF", r: Math.round((e.lastP - e.entry) / (e.entry - e.sl) * 100) / 100 });
      else Object.assign(e, { status: "NOT WATCHED", r: null });
    });
    if (changed) logSave("fno", L);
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
    logLoad("fno").filter(e => e.kind === "opt" && !e.final && e.day === today && e.exp).forEach(e => {
      const k = e.sym + "\n" + e.exp, at = e.seenAt || 0;
      if (!by.has(k) || at < by.get(k).at) by.set(k, { sym: e.sym, exp: e.exp, at });
    });
    const pairs = [...by.values()].sort((a, b) => a.at - b.at);
    for (const p of pairs) {
      if (Date.now() - t0 > REFRESH_MAX_MS) break;
      try { await chainOnly(p.sym, p.exp); } catch (e) {}
    }
  }
  const LV = { fno: { view: null, busy: false }, intra: { view: null, busy: false } };
  async function logUpdate(w) {
    const X = LV[w]; renderLog(w);
    if (X.busy || !native()) return;
    X.busy = true; renderLog(w);
    try { if (w === "fno") { await logRefreshOptions(); logCloseOptions(); } else await logEvalStocks(); } finally { X.busy = false; renderLog(w); relayQueue(); }
    if (istHM() >= SUM.AT) eodSummary().then(m => { if (m) return relayPush().then(botPing); }).catch(e => mzErrAdd("Day-end summary", String(e && e.message || e)));   // + ping: summary to the bots at once
    agWeekly().catch(() => {});
  }
  function stats(list) {
    const done = list.filter(e => /^(SL|T1|T2|SQ OFF)$/.test(e.status));
    const n = done.length, c = st => done.filter(e => e.status === st).length;
    const t1 = c("T1") + c("T2"), r = done.reduce((s, e) => s + (e.r || 0), 0);
    return { n, signals: list.length, t1: n ? t1 / n * 100 : null, t2: n ? c("T2") / n * 100 : null, sl: n ? c("SL") / n * 100 : null, sq: n ? c("SQ OFF") / n * 100 : null,
      avgR: n ? r / n : null, exp: list.filter(e => e.status === "EXPIRED").length };
  }
  const LOG_PARTS = {
    fno: [["📋 Option chain · BUY CE / PE", e => e.kind === "opt" && e.src !== "scr"], ["🔎 Screener · BUY CE / PE", e => e.kind === "opt" && e.src === "scr"]],
    intra: [["🇮🇳 India · BUY", e => e.kind === "stock" && e.mkt !== "us" && e.side !== -1], ["🇮🇳 India · SELL", e => e.kind === "stock" && e.mkt !== "us" && e.side === -1],
      ["🇺🇸 USA · BUY", e => e.kind === "stock" && e.mkt === "us" && e.side !== -1], ["🇺🇸 USA · SELL", e => e.kind === "stock" && e.mkt === "us" && e.side === -1]]
  };
  function renderLog(w) {
    const v = LV[w].view; if (!v || v.classList.contains("hidden")) return;
    const L = logLoad(w).slice().reverse(), today = istDate(), wk = istDate(new Date(Date.now() - 6 * 86400000));
    const pct = x => x === null ? "-" : x.toFixed(0) + " %";
    const row = (name, list) => { const s = stats(list); return `<tr><td>${name}</td><td>${s.signals}</td><td>${s.n}</td><td class="fOk">${pct(s.t1)}</td><td class="fOk">${pct(s.t2)}</td><td class="fNo">${pct(s.sl)}</td><td>${s.avgR === null ? "-" : (s.avgR >= 0 ? "+" : "") + s.avgR.toFixed(2)}</td></tr>`; };
    const part = ([title, f]) => {
      const K = L.filter(f);
      return `<div class="fBox"><div class="fHead">${title}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Closed</th><th>T1+</th><th>T2</th><th>SL</th><th>Avg R</th></tr></thead><tbody>
        ${row("Today", K.filter(e => e.day === today))}${row("7 days", K.filter(e => e.day >= wk))}${row("All", K)}</tbody></table></div></div>`;
    };
    const cls = st => /T2|T1/.test(st) ? "fBuy" : st === "SL" ? "fSell" : /ACTIVE|PENDING/.test(st) ? "fWatch" : "fNone";
    const name = e => e.kind === "opt" ? ` ${e.strike} ${e.type}` : (e.side === -1 ? ' <span class="fNo">SELL</span>' : ' <span class="fOk">BUY</span>') + (e.mkt === "us" ? " 🇺🇸" : "");
    const when = e => e.kind === "opt" ? istHM(new Date(e.t * 1000)) : mSlot(mkOf(e), e.t) + mkOf(e).lbl;
    const item = e => `<div class="lRow"><b>${esc(e.sym)}${name(e)}${aGrade(e) ? AG_BADGE : ""}${e.pk || (e.kind === "stock" && ipick(e)) ? PK_BADGE : ""}</b><small>${esc(e.day.slice(5).split("-").reverse().join("-"))} ${esc(when(e))}</small>
      <span>${f2(e.entry)} · <span class="fNo">${f2(e.sl)}</span> · <span class="fOk">${f2(e.t1)} / ${f2(e.t2)}</span></span>
      <i class="${cls(e.status)}">${esc(e.status)}${e.r != null && /^(SL|T1|T2|SQ OFF)$/.test(e.status) ? ` ${e.r >= 0 ? "+" : ""}${e.r}R` : ""}</i></div>`;
    const rm = relayMode(), lb = rm ? relay.busy : LV[w].busy;
    v.innerHTML = `<div class="fBar"><button type="button" data-act="logupd" class="scrGo" ${lb ? "disabled" : ""}>${lb ? "…" : rm ? "⟳ Reload" : "⟳ Update results"}</button>
        <span class="fStatus scrStat"><span>${L.length} calls</span><span class="mzInfoNote fRules" data-info-for="#${v.id} .scrStat">${esc(logRules(w))}</span></span>
        ${rm ? "" : `<button type="button" data-act="logclr" class="scrGo" title="Clear">🗑</button>`}</div>
      ${!rm && native() && w !== "us" ? sumBox() : ""}
      ${LOG_PARTS[w].map(part).join("")}
      ${agWeekHtml(w, logLoad(w))}
      ${studyHtml(w, logLoad(w))}
      <div class="fBox"><div class="fHead">Calls</div>${L.slice(0, 80).map(item).join("") || "<small>-</small>"}</div>`;
    if (window.mzInfoAttach) window.mzInfoAttach(v);
  }
  // ---------- 📊 Study: which checks, scores, times and sides really worked (closed calls only) ----------
  const STUDY_MIN = 20;   // fewer closed calls than this in a row = too few to judge
  const CK_NAME = { vwap: "VWAP", ema: "EMA 9/21", st: "Supertrend", rsi: "RSI", macd: "MACD", orb: "Opening range", piv: "Pivot", rvol: "Volume", d20: "Daily EMA 20", nifty: "Nifty / S&P" };
  const slotOf = e => { const hm = e.kind === "opt" ? istHM(new Date(e.t * 1000)) : mSlot(mkOf(e), e.t), us = e.mkt === "us";
    const S = us ? [["10:30", "09:45–10:30"], ["12:00", "10:30–12:00"], ["13:30", "12:00–13:30"], ["99", "13:30–15:15"]] : [["10:30", "09:30–10:30"], ["12:00", "10:30–12:00"], ["13:30", "12:00–13:30"], ["99", "13:30–14:45"]];
    return (S.find(x => hm < x[0]) || S[S.length - 1])[1] + (us ? " ET" : ""); };
  function studyHtml(w, L) {
    const done = L.filter(e => /^(SL|T1|T2|SQ OFF)$/.test(e.status));
    const expd = L.filter(e => e.status === "EXPIRED").length;
    const head = `<div class="fHead">📊 Study <small>${done.length} closed call(s)${w === "intra" ? ` · ${expd} EXPIRED (entry not reached)` : ""}</small></div>`;
    if (!done.length) return `<div class="fBox">${head}<small>No closed call yet - the study fills as calls close (⟳ Update results).</small></div>`;
    const pct = x => x === null ? "-" : x.toFixed(0) + " %";
    const row = (name, list) => { const s = stats(list), few = s.n < STUDY_MIN;
      return `<tr${few ? ' style="opacity:.55"' : ""}><td>${esc(name)}</td><td>${s.n}</td><td class="fOk">${pct(s.t1)}</td><td class="fNo">${pct(s.sl)}</td><td>${s.avgR === null ? "-" : (s.avgR >= 0 ? "+" : "") + s.avgR.toFixed(2)}</td></tr>`; };
    const table = (title, rows) => rows.length ? `<div class="fSub">${title}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Closed</th><th>T1+</th><th>SL</th><th>Avg R</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>` : "";
    const groups = (key) => { const m = new Map(); done.forEach(e => { const k = key(e); if (k === undefined || k === null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(e); }); return [...m.entries()]; };
    const out = [];
    out.push(table("All", [row("All closed calls", done)]));
    const ag = done.filter(e => e.kind === "opt" ? e.src === "scr" : e.mkt !== "us");   // A-grade exists for these
    if (ag.length) out.push(table("A-grade (rules of 09-Dec-2026)", [row("A-grade", ag.filter(aGrade)), row("Not A-grade", ag.filter(e => !aGrade(e)))]));
    // 18-Dec-2026: ⭐ Pick and the option's Greeks at the call (Screener calls from 18-Dec-2026 - older calls have no Greeks)
    const pkL = done.filter(e => e.kind === "opt" && e.src === "scr" && e.day >= PICK.FROM_DAY);
    if (pkL.length) {
      out.push(table("⭐ Pick (rules of 18-Dec-2026)", [row("⭐ Pick", pkL.filter(e => e.pk)), row("Not ⭐ Pick", pkL.filter(e => !e.pk))]));
      const pg = key => { const m = new Map(); pkL.forEach(e => { const k = key(e); if (k == null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(e); }); return [...m.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1); };
      out.push(table("Theta at the call (% of premium a day)", pg(e => e.thp == null ? null : e.thp < 2 ? "a < 2 %" : e.thp < 3.5 ? "b 2–3.5 %" : e.thp < 5 ? "c 3.5–5 %" : "d ≥ 5 %").map(([k, l]) => row(k.slice(2), l))));
      out.push(table("IV / HV 20 at the call", pg(e => e.iv == null || !e.hv ? null : e.iv / e.hv < 0.9 ? "a < 0.9×" : e.iv / e.hv < 1.1 ? "b 0.9–1.1×" : e.iv / e.hv < 1.3 ? "c 1.1–1.3×" : "d ≥ 1.3×").map(([k, l]) => row(k.slice(2), l))));
      out.push(table("Delta at the call", pg(e => e.dl == null ? null : Math.abs(e.dl) < 0.45 ? "a < 0.45" : Math.abs(e.dl) < 0.55 ? "b 0.45–0.55" : "c ≥ 0.55").map(([k, l]) => row(k.slice(2), l))));
      out.push(table("SL from", pg(e => e.lv === "greeks" ? "Greeks (share's SL)" : "fixed %").map(([k, l]) => row(k, l))));
    }
    if (w === "intra") {
      const ind = done.filter(e => e.kind === "stock" && e.mkt !== "us"), fresh = ind.filter(e => e.day >= IPK.FROM_DAY);
      out.push(table("⭐ Pick (India, rules of 18-Dec-2026)", [row("⭐ all calls (rule found on these)", ind.filter(ipick)), row("Not ⭐ all calls", ind.filter(e => !ipick(e))),
        row("⭐ from 18-Dec (new calls)", fresh.filter(ipick)), row("Not ⭐ from 18-Dec", fresh.filter(e => !ipick(e)))]));
    }
    if (w === "fno") out.push(table("Where from", groups(e => e.src === "scr" ? (e.idx ? "Screener · index" : "Screener · share") : "Option chain").map(([k, l]) => row(k, l))));
    else out.push(table("Market", groups(e => e.mkt === "us" ? "🇺🇸 USA" : "🇮🇳 India").map(([k, l]) => row(k, l))));
    out.push(table("Side", groups(e => e.kind === "opt" ? "BUY " + e.type : e.side === -1 ? "SELL" : "BUY").map(([k, l]) => row(k, l))));
    out.push(table("Score", groups(e => e.score == null ? null : e.score + "/" + (e.of || 10)).sort((a, b) => parseInt(b[0]) - parseInt(a[0])).map(([k, l]) => row(k, l))));
    out.push(table("Entry time", groups(slotOf).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, l]) => row(k, l))));
    // every check: calls where it was ✓ against calls where it was ✗ (the 3 musts are always ✓ in a share / Screener call)
    const keys = [...new Set([].concat(...done.map(e => Object.keys(e.ck || {}))))];
    const ckRows = []; keys.forEach(k => { const y = done.filter(e => e.ck && e.ck[k] === 1), n = done.filter(e => e.ck && e.ck[k] === 0);
      if (!n.length) return; const nm = CK_NAME[k] || k; ckRows.push(row(nm + " ✓", y), row(nm + " ✗", n)); });
    out.push(table("Each check (✓ / ✗ at the call)", ckRows));
    if (w === "intra") {
      out.push(table("RSI at the call", groups(e => e.rsi == null ? null : (e.side === -1 ? (e.rsi < 30 ? "< 30" : e.rsi < 35 ? "30–35" : e.rsi < 40 ? "35–40" : "40–45") : (e.rsi < 60 ? "55–60" : e.rsi < 65 ? "60–65" : e.rsi < 70 ? "65–70" : "70–75")) + (e.side === -1 ? " (SELL)" : " (BUY)")).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, l]) => row(k, l))));
      out.push(table("Volume at the call (× usual)", groups(e => e.rv == null ? null : e.rv < 1 ? "< 1×" : e.rv < 1.5 ? "1–1.5×" : e.rv < 2.5 ? "1.5–2.5×" : "≥ 2.5×").map(([k, l]) => row(k, l))));
      out.push(table("Risk (SL distance)", groups(e => e.risk == null ? null : e.risk < 0.5 ? "< 0.5 %" : e.risk < 1 ? "0.5–1 %" : e.risk < 2 ? "1–2 %" : "≥ 2 %").map(([k, l]) => row(k, l))));
    } else out.push(table("Days to expiry", groups(e => e.dte == null ? null : e.dte <= 2 ? "0–2" : e.dte <= 7 ? "3–7" : e.dte <= 15 ? "8–15" : "> 15").map(([k, l]) => row(k, l))));
    return `<div class="fBox">${head}${out.join("")}<small>Greyed rows: fewer than ${STUDY_MIN} closed calls - too few to judge. T1+ = T1 or T2 reached; Avg R = average profit / risk. Only calls made from 03-Dec-2026 (new rules) are counted.</small></div>`;
  }
  // ---------- 🅰️ A-grade week by week (10-Dec-2026): is the 09-Dec rule still working? ----------
  // Weeks are Monday-Sunday (call dates as logged). Only calls that can be A-grade are counted (F&O: Screener calls; Intraday:
  // India). Every Monday the phone sends one notification for the week just over.
  const AGW = { MIN: 10, WEEKS: 6, KEY: "agWeekSent" };
  const dPlus = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const monOf = iso => dPlus(iso, -((new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7));
  const agPool = (w, L) => L.filter(e => w === "fno" ? e.kind === "opt" && e.src === "scr" : e.kind === "stock" && e.mkt !== "us");
  function agWeek(w, L, mon) {
    const sun = dPlus(mon, 6), wk = agPool(w, L).filter(e => e.day >= mon && e.day <= sun);
    const a = stats(wk.filter(aGrade)), o = stats(wk.filter(e => !aGrade(e)));
    const open = wk.filter(aGrade).filter(e => /^(PENDING|ACTIVE)/.test(e.status)).length;
    const verdict = a.n < AGW.MIN ? "few" : (a.avgR > 0 && (o.avgR === null || a.avgR >= o.avgR) ? "ok" : "bad");
    return { mon, sun, a, o, open, verdict };
  }
  const agVerdict = v => v === "ok" ? "✅ working" : v === "bad" ? "⚠️ not working" : "too few";
  const ddmm = iso => iso.slice(8, 10) + "-" + iso.slice(5, 7);
  function agWeekHtml(w, L) {
    const thisMon = monOf(istDate()), rows = [];
    for (let k = 0; k < AGW.WEEKS; k++) {
      const x = agWeek(w, L, dPlus(thisMon, -7 * k));
      if (!x.a.signals && !x.o.signals) continue;
      const r = v => v === null ? "-" : (v >= 0 ? "+" : "") + v.toFixed(2), pc = v => v === null ? "-" : v.toFixed(0) + " %";
      rows.push(`<tr><td>${ddmm(x.mon)} – ${ddmm(x.sun)}${k ? "" : " <small>(now)</small>"}</td><td>${x.a.n}</td><td class="fOk">${pc(x.a.t1)}</td><td>${r(x.a.avgR)}</td><td>${r(x.o.avgR)}</td>` +
        `<td class="${x.verdict === "ok" ? "fOk" : x.verdict === "bad" ? "fNo" : ""}">${k ? agVerdict(x.verdict) : "…"}</td></tr>`);
    }
    return `<div class="fBox"><div class="fHead">🅰️ A-grade · week by week <small>${w === "fno" ? "F&O Screener calls" : "India calls"}</small></div>` +
      (rows.length ? `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th>Week</th><th>A closed</th><th>A T1+</th><th>A Avg R</th><th>Others Avg R</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div>` +
        `<small>✅ working = A-grade Avg R above 0 and not below the other calls; fewer than ${AGW.MIN} closed A-grade calls = too few to judge. A notification comes every Monday for the week just over.</small>`
        : "<small>No calls in the last weeks.</small>") + `</div>`;
  }
  let agBusy = false;
  async function agWeekly() {   // phone only: once per week, for the week just over
    if (!native() || agBusy) return;
    const lastMon = dPlus(monOf(istDate()), -7);
    let sent = ""; try { sent = localStorage.getItem(AGW.KEY) || ""; } catch (e) {}
    if (sent >= lastMon) return;
    agBusy = true;
    try {
      try { await logEvalStocks(); } catch (e) {}
      logCloseOptions();
      const F = agWeek("fno", logLoad("fno"), lastMon), I = agWeek("intra", logLoad("intra"), lastMon);
      try { localStorage.setItem(AGW.KEY, lastMon); } catch (e) {}
      if (!F.a.signals && !F.o.signals && !I.a.signals && !I.o.signals) return;
      const r = v => v === null ? "-" : (v >= 0 ? "+" : "") + v.toFixed(2) + "R";
      const line = (nm, x) => `${nm}: ${agVerdict(x.verdict)} - ${x.a.n} A-grade closed, T1+ ${x.a.t1 === null ? "-" : x.a.t1.toFixed(0) + "%"}, Avg ${r(x.a.avgR)} (others ${r(x.o.avgR)})`;
      const title = `🅰️ A-grade week ${ddmm(F.mon)} – ${ddmm(F.sun)}`, body = line("F&O", F) + "\n" + line("Intraday", I);
      try { if (window.MoltrixApp && MoltrixApp.notify) MoltrixApp.notify(title, body); } catch (e) {}
      try { if (typeof addNotification === "function") addNotification(title + ": " + body.replace(/\n/g, " · "), "🅰️"); } catch (e) {}
    } finally { agBusy = false; }
  }
  function logRules(w) {
    const end = `T1+ = T1 or T2 reached. R = profit / risk (SL −1R, T1 +1R, T2 +2R). Before brokerage and tax. Saved on this device (included in Backup & Restore).`;
    if (w === "fno") return `Option calls only: every Option chain BUY CE / PE and every F&O Screener BUY CE / PE is saved once per day per strike. ` +
      `NSE gives no premium candles here, so the premium is checked each time its option chain is read (this F&O screen, a Screener scan, ⟳ Update results, the background scan); SL / T1 / T2 are judged on those readings only. Calls not seen again are NOT WATCHED and not counted. Each scan reads again every open call of the day, the ones read longest ago first. A = A-grade call. ` + end;
    return `Share calls only: every Intraday Screener BUY / SELL (India and USA) is saved once per day per stock; USA dates and times are New York time (ET). ` +
      `Checked on Yahoo 15-min candles - entry must be reached within ${PEND_CANDLES} candles (else EXPIRED, not counted); then SL / T1 / T2 in candle order; SL and a target in the same candle count as SL; open trades are squared off at ${MK.in.sq} (India) / ${MK.us.sq} ET (USA) (SQ OFF, result in R). A = A-grade call (India only). ` + end;
  }
  const logClear = w => { if (confirm("Clear the whole " + (w === "fno" ? "F&O" : "Intraday") + " log on this device?")) { logSave(w, []); renderLog(w); } };

  // ================= live watch of the ⭐ calls (18-Dec-2026) =================
  // While a ⭐ call of today is PENDING / ACTIVE, the Android app keeps its background page open and calls bgWatch() every minute:
  // ⭐ options → their option chain (premium), ⭐ Intraday shares → 1-minute candles. On any change the calls go to OneDrive and
  // the Moltrix Calls script is pinged, so Moltrix Pulse / Edge post entry / T1 / T2 / SL / square-off within about a minute.
  const WATCH_UNTIL = "15:31";
  const isStar = e => e.kind === "opt" ? !!e.pk : e.kind === "stock" && e.mkt !== "us" && ipick(e);
  function watchList() {
    if (!marketOpen() || istHM() >= WATCH_UNTIL) return [];
    const d = istDate();
    return logLoad("fno").concat(logLoad("intra")).filter(e => e.day === d && !e.final && isStar(e) && /^(PENDING|ACTIVE)/.test(e.status || ""));
  }
  let watchBusy = false;
  async function bgWatch() {
    const before = new Map(watchList().map(e => [e.key, e.status]));
    if (!before.size || watchBusy) return { left: before.size, moved: 0 };
    watchBusy = true;
    try {
      const pairs = new Map();
      logLoad("fno").filter(e => before.has(e.key) && e.kind === "opt" && e.exp).forEach(e => pairs.set(e.sym + "\n" + e.exp, e));
      for (const e of pairs.values()) { try { await chainOnly(e.sym, e.exp); } catch (x) {} }   // logWatchOptions updates the Log
      if (logLoad("intra").some(e => before.has(e.key))) { try { await logEvalStocks(true); } catch (x) {} }
      const moved = logLoad("fno").concat(logLoad("intra")).filter(e => before.has(e.key) && e.status !== before.get(e.key));
      if (moved.length) { try { await relayPush(); await botPing(); } catch (x) { mzErrAdd("Live watch → bots", String(x && x.message || x)); } }
      return { left: watchList().length, moved: moved.length, at: istHM() };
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

  // ================= day-end summary for Moltrix Pulse / Moltrix Edge (18-Dec-2026) =================
  // After the market (from SUM.AT, the Android app wakes at 15:45): the day's ⭐ calls (the ones the bots posted) with entry, SL,
  // T1 / T2 and the result from the Log. F&O: 1 lot, amount (price × lot, full value - not margin) and profit / loss on 1 lot;
  // Intraday (user, 18-Dec-2026): only profit / loss in % of the entry price (no lot, no amount). From the call's result in the Log
  // (T2 / T1 / SL level, square-off price) - brokerage, taxes and charges NOT included. Drawn as a JPG on the phone, saved in the
  // OneDrive app folder (callsum_fno.jpg / callsum_intra.jpg); the Moltrix Calls script sends it to each bot. Once a day.
  const SUM = { AT: "15:40", KEY: "callSumDone", META: "callSumMeta" };
  const inSum = (w, e) => w === "fno" ? e.kind === "opt" && !!e.pk : e.kind === "stock" && ipick(e);
  function sumRows(w, day) {
    return logLoad(w).filter(e => e.day === day && inSum(w, e)).sort((a, b) => a.t - b.t).map(e => {
      const s = e.kind === "opt" ? 1 : e.side === -1 ? -1 : 1, lot = e.lot > 0 ? e.lot : null, st = e.status;
      const exit = st === "T2" ? e.t2 : st === "T1" ? e.t1 : st === "SL" ? e.sl
        : st === "SQ OFF" ? (e.kind === "opt" ? e.lastP : e.exit != null ? e.exit : e.r != null ? e.entry + s * e.r * Math.abs(e.entry - e.sl) : null) : null;
      const traded = st !== "EXPIRED";
      return { e, s, lot, exit, traded, amt: traded && lot ? e.entry * lot : null,
        pl: !traded ? 0 : lot && exit != null ? s * (exit - e.entry) * lot : null,
        pct: !traded ? 0 : exit != null && e.entry ? s * (exit - e.entry) / e.entry * 100 : null };
    });
  }
  const inr = v => v == null || !isFinite(v) ? NF : (+v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // 18-Dec-2026: the full Moltrix logo (icon + wordmark + Durgesh lying on it) in the header - img/moltrix-logo-full-white.svg
  // (index.html's mzLogoSym as a file, since an <img> / canvas cannot use the page's SVG symbols; the background scan page has none)
  const LOGO_SVG = "img/moltrix-logo-full-white.svg";
  const loadImg = src => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  async function sumJpg(w, day, rows) {
    const logo = await loadImg(new URL(LOGO_SVG, location.href).href);
    const W = 1080, PAD = 28, RH = 84, TOP = 300, FOOT = 250, H = TOP + 56 + RH * rows.length + FOOT;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), F = "Roboto, 'Noto Sans', Arial, sans-serif";
    const txt = (t, x, y, sz, col, wt, al) => { g.font = (wt || "400") + " " + sz + "px " + F; g.fillStyle = col; g.textAlign = al || "left"; g.fillText(String(t), x, y); };
    g.fillStyle = "#0e1a2b"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#16263d"; g.fillRect(0, 0, W, 260);
    g.fillStyle = "#ff7a1a"; g.fillRect(0, 256, W, 4);
    const fno = w === "fno", dd = day.split("-").reverse().join("-");
    if (logo) { const lw = 500, lh = lw * 335 / 747.1; g.drawImage(logo, PAD - 6, 128 - lh / 2, lw, lh); }
    txt(fno ? "Moltrix Edge" : "Moltrix Pulse", W - PAD, 92, 44, "#ffffff", "700", "right");
    txt(fno ? "F&O · option calls" : "Intraday · share calls", W - PAD, 138, 28, "#ff9a4d", "700", "right");
    txt("Day-end summary", W - PAD, 186, 26, "#b9c7dc", "400", "right");
    txt(dd + (fno ? " · 1 lot each" : " · profit / loss in %"), W - PAD, 224, 26, "#b9c7dc", "400", "right");
    // columns: x = right edge for numbers (left for the first two)
    const C = fno ? [{ h: "#", x: PAD, al: "left" }, { h: "Option", x: PAD + 44, al: "left" }, { h: "Buy", x: 470, al: "right" },
      { h: "SL", x: 575, al: "right" }, { h: "T1 / T2", x: 690, al: "right" }, { h: "Lot", x: 770, al: "right" }, { h: "Amount", x: 905, al: "right" }, { h: "P / L", x: W - PAD, al: "right" }]
      : [{ h: "#", x: PAD, al: "left" }, { h: "Share", x: PAD + 44, al: "left" }, { h: "Entry", x: 500, al: "right" },
      { h: "SL", x: 630, al: "right" }, { h: "T1 / T2", x: 770, al: "right" }, { h: "Exit", x: 900, al: "right" }, { h: "P / L %", x: W - PAD, al: "right" }];
    g.fillStyle = "#1d3150"; g.fillRect(0, TOP - 20, W, 56);
    C.forEach(k => txt(k.h, k.x, TOP + 17, 24, "#9fb3cf", "700", k.al));
    let y = TOP + 56, tAmt = 0, tPl = 0, win = 0, loss = 0, none = 0, unk = 0;
    rows.forEach((r, i) => {
      const e = r.e;
      if (i % 2) { g.fillStyle = "#132238"; g.fillRect(0, y, W, RH); }
      const y1 = y + 36, y2 = y + 68;
      txt(i + 1, C[0].x, y1, 26, "#7f93b0");
      txt(fno ? `${e.sym} ${e.strike} ${e.type}` : e.sym, C[1].x, y1, 27, "#ffffff", "700");
      txt(fno ? `exp ${e.exp || NF} · ${istHM(new Date(e.t * 1000))}` : `${r.s === -1 ? "SELL" : "BUY"} · ${mSlot(MK.in, e.t)}`, C[1].x, y2, 21, r.s === -1 ? "#ff8a8a" : "#8fd19e");
      txt(inr(e.entry), C[2].x, y1, 25, "#ffffff", "400", "right");
      txt(inr(e.sl), C[3].x, y1, 25, "#ff8a8a", "400", "right");
      txt(inr(e.t1), C[4].x, y1, 23, "#8fd19e", "400", "right"); txt(inr(e.t2), C[4].x, y2, 21, "#8fd19e", "400", "right");
      const nf = (x, col) => { txt("NOT", x, y1 - 4, 18, col || "#b9c7dc", "700", "right"); txt("FOUND", x, y1 + 18, 18, col || "#b9c7dc", "700", "right"); };   // narrow columns
      const res = { T2: "T2 hit", T1: "T1 hit", SL: "SL hit", "SQ OFF": "Square-off", EXPIRED: "No entry", "NOT WATCHED": "Not watched" }[e.status] || String(e.status || NF);
      const last = C[C.length - 1].x, v = fno ? r.pl : r.pct;
      if (fno) {
        if (r.lot) txt(r.lot, C[5].x, y1, 25, "#ffffff", "400", "right"); else nf(C[5].x);
        if (r.amt != null) txt(inr(r.amt), C[6].x, y1, 25, "#ffffff", "400", "right"); else if (r.traded) nf(C[6].x); else txt("-", C[6].x, y1, 25, "#ffffff", "400", "right");
      } else if (r.exit != null) txt(inr(r.exit), C[5].x, y1, 25, "#ffffff", "400", "right"); else if (r.traded) nf(C[5].x); else txt("-", C[5].x, y1, 25, "#ffffff", "400", "right");
      const plc = v == null ? "#b9c7dc" : v > 0 ? "#4cd37b" : v < 0 ? "#ff6b6b" : "#b9c7dc";
      if (v == null) txt(NF, last, y1, 20, "#b9c7dc", "700", "right"); else txt((v > 0 ? "+" : "") + (fno ? inr(v) : v.toFixed(2) + " %"), last, y1, 26, plc, "700", "right");
      txt(res + (fno && r.pct != null && r.traded ? ` · ${r.pct > 0 ? "+" : ""}${r.pct.toFixed(1)} %` : ""), last, y2, 21, "#9fb3cf", "400", "right");
      if (!r.traded) none++; else if (v == null) unk++; else { tPl += v; if (r.amt != null) tAmt += r.amt; if (v > 0) win++; else if (v < 0) loss++; }
      y += RH;
    });
    g.fillStyle = "#ff7a1a"; g.fillRect(0, y + 10, W, 3);
    const plCol = tPl > 0 ? "#4cd37b" : tPl < 0 ? "#ff6b6b" : "#ffffff", nTr = win + loss + rows.filter(r => r.traded && (fno ? r.pl : r.pct) === 0).length;
    if (fno) {
      txt("Total amount (traded calls)", PAD, y + 62, 28, "#b9c7dc"); txt("₹ " + inr(tAmt), W - PAD, y + 62, 30, "#ffffff", "700", "right");
      txt("Net profit / loss", PAD, y + 110, 30, "#ffffff", "700"); txt((tPl > 0 ? "+" : "") + "₹ " + inr(tPl), W - PAD, y + 110, 36, plCol, "700", "right");
    } else {
      txt("Average per traded call", PAD, y + 62, 28, "#b9c7dc"); txt(nTr ? ((tPl / nTr > 0 ? "+" : "") + (tPl / nTr).toFixed(2) + " %") : "-", W - PAD, y + 62, 30, "#ffffff", "700", "right");
      txt("Net (sum of all calls)", PAD, y + 110, 30, "#ffffff", "700"); txt((tPl > 0 ? "+" : "") + tPl.toFixed(2) + " %", W - PAD, y + 110, 36, plCol, "700", "right");
    }
    txt(`Profit ${win} · Loss ${loss} · No entry ${none}${unk ? " · result NOT FOUND " + unk : ""}`, PAD, y + 152, 24, "#9fb3cf");
    txt(fno ? "Amount = price × 1 lot (full value, not margin). P / L excludes brokerage, taxes and all charges."
      : "P / L % = (exit − entry) ÷ entry × 100 (SELL: the other way). Excludes brokerage, taxes and all charges.", PAD, y + 194, 20, "#7f93b0");
    txt("Educational only · not investment advice", PAD, y + 224, 20, "#7f93b0");
    return { url: c.toDataURL("image/jpeg", 0.9), n: rows.length, pl: tPl };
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
      try { await logEvalStocks(); } catch (e) {}
      const meta = { day, at: Date.now() };
      for (const w of ["fno", "intra"]) {
        const L = logLoad(w); let ch = false;   // calls logged before 18-Dec's update have no lot yet
        if (w === "fno") for (const e of L.filter(e => e.day === day && inSum(w, e) && !(e.lot > 0))) { const l = await lotOf(e.sym).catch(() => null); if (l) { e.lot = l; ch = true; } }
        if (ch) logSave(w, L);
        const rows = sumRows(w, day);
        if (!rows.length) { meta[w] = { day, n: 0 }; continue; }
        const j = await sumJpg(w, day, rows);
        await putJpg(`callsum_${w}.jpg`, j.url);
        meta[w] = { day, n: j.n, pl: Math.round(j.pl * 100) / 100, at: meta.at };   // at: the bots send each making once
      }
      try { localStorage.setItem(SUM.META, JSON.stringify(meta)); localStorage.setItem(SUM.KEY, day); } catch (e) {}
      sumNote(`made: F&O ${meta.fno.n} · Intraday ${meta.intra.n} ⭐ call(s)${meta.fno.n || meta.intra.n ? " - sent to OneDrive" : " - no ⭐ call today, nothing to send"}`);
      return meta;
    } catch (e) { sumNote("⚠️ " + String(e && e.message || e)); throw e; }
    finally { sumBusy = false; }
  }
  async function sumSendNow() {   // the "📊 Send now" button: make it again and ping the bots
    try { const m = await eodSummary(true); if (m) { await relayPush(); await botPing().catch(() => {}); } }
    catch (e) { mzErrAdd("Day-end summary", String(e && e.message || e)); }
    renderLog("intra"); renderLog("fno");
  }
  function sumBox() {
    let n = null; try { n = JSON.parse(localStorage.getItem("callSumNote") || "null"); } catch (e) {}
    const when = n && n.at ? new Date(n.at).toLocaleString("en-GB", { timeZone: FNO_CFG.TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    return `<div class="fBar"><span class="fStatus"><span>📊 Day-end summary: ${n ? esc(when + " · " + n.t) : "not made yet (made after " + SUM.AT + ")"}</span></span>
      <button type="button" data-act="sumsend" class="scrGo" ${sumBusy ? "disabled" : ""}>${sumBusy ? "…" : "📊 Send now"}</button></div>`;
  }

  // ================= SCREENERS =================
  // F&O: all F&O stocks → option calls only (BUY CE on the up side, BUY PE on the down side, ATM premium levels).
  // Intraday: NIFTY 500 → share calls only (BUY / SELL with share levels).
  // Both: the 10 checks of the V5 PRO Intraday dashboard on Yahoo 15-min candles (mirrored for the down side).
  const SCR_CFG = {
    SIGNAL_SCORE: 6, RSI_UP: [55, 75], RSI_DN: [25, 45], RSI_MAX: 80, RSI_MIN: 20, RVOL_MIN: 1.5, ATR_MULT: 1.5, ENTRY_BUFFER: 0.0005,
    WINDOW: ["09:30", "14:45"], RESCAN_MIN: 15, PARALLEL: 4, TF: 900, NOTIFY_SCORE: 10
  };
  const SCRS = {
    fno: { name: "F&O", index: "SECURITIES IN F&O", per: 20, optTop: 8, mk: "in", lists: [["SECURITIES IN F&O"]] },
    // USA: Yahoo's live movers of the day (Most Active + Day Gainers + Day Losers), shares of $5 and above
    us: { name: "USA", index: "Yahoo US movers", per: 25, mk: "us", parallel: 6 },
    // 03-Dec-2026: NSE gave no NIFTY 500 list (nor Multicap / 100 + Midcap 150 + Smallcap 250) - then the F&O shares are scanned;
    // NIFTY 500 is tried once a day only (each try costs time)
    intra: { name: "Intraday", index: "NIFTY 500", per: 25, mk: "in", lists: [["NIFTY 500"], ["SECURITIES IN F&O"]], onceADay: "NIFTY 500" }
  };
  const mkScr = w => ({ w, busy: false, at: 0, done: 0, total: 0, universe: 0, list: [], idx: [], nifty: null, err: "", timer: 0, bg: false, evalP: null, view: null });
  const SC = { fno: mkScr("fno"), intra: mkScr("intra"), us: mkScr("us") };
  const rawV = v => v && typeof v === "object" ? num(v.raw) : num(v);
  async function usList(S) {
    const all = new Map(), errs = [];
    for (const id of ["most_actives", "day_gainers", "day_losers"]) {
      S.loading = "Yahoo " + id.replace("_", " "); renderScrProgress(S);
      const r = await call("httpGet", `https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=${id}&count=100&formatted=false&lang=en-US&region=US`);
      const j = json(r), q = j && j.finance && j.finance.result && j.finance.result[0] && j.finance.result[0].quotes;
      if (!Array.isArray(q)) { errs.push(id + ": " + (r && r.s ? "HTTP " + r.s : (r && r.t) || "no answer")); continue; }
      q.forEach(x => {
        const v = k => rawV(x[k]);
        if (!x.symbol || /\^|=/.test(x.symbol) || (x.quoteType && x.quoteType !== "EQUITY") || !(v("regularMarketPrice") >= 5)) return;
        all.set(x.symbol, { symbol: x.symbol, lastPrice: v("regularMarketPrice"), open: v("regularMarketOpen"), dayHigh: v("regularMarketDayHigh"), dayLow: v("regularMarketDayLow"),
          previousClose: v("regularMarketPreviousClose"), pChange: v("regularMarketChangePercent") });
      });
    }
    if (all.size >= 10) { S.src = "US movers"; return [...all.values()]; }
    throw new Error("Yahoo US list NOT FOUND" + (errs.length ? " - " + errs.join(" · ") : ""));
  }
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
    if (S.w === "us") return usList(S);
    const C = SCRS[S.w], day = istDate(), skipKey = S.w + "ListSkip";
    let skip = ""; try { skip = localStorage.getItem(skipKey) || ""; } catch (e) {}
    for (const set of C.lists) {
      if (C.onceADay && set.includes(C.onceADay) && skip === day + "|" + C.onceADay) continue;
      const all = new Map(), got = [];
      for (const ix of set) {
        S.loading = ix; renderScrProgress(S);
        try { (await listOf(ix)).forEach(q => all.set(q.symbol, q)); got.push(ix); } catch (e) { errs.push(e.message); }
      }
      if (all.size > 20) { S.src = got.join(" + "); return [...all.values()]; }
      if (C.onceADay && set.includes(C.onceADay)) { try { localStorage.setItem(skipKey, day + "|" + C.onceADay); } catch (e) {} mzErrAdd(C.name + " Screener", errs.join(" · ")); }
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
  const istDay = t => istDate(new Date(t * 1000));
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
  function niftyBias(bars, mk) {
    if (!bars) return { up: null, dn: null, txt: NF };
    const B = bars.filter(b => b.t + SCR_CFG.TF <= Date.now() / 1000); if (B.length < 25) return { up: null, dn: null, txt: NF };
    const c = B.map(b => b.c), L = c.length - 1, e9 = ema(c, 9)[L], e21 = ema(c, 21)[L], D = days(B, mk), pdc = D.length > 1 ? D[D.length - 2].c : null;
    const up = c[L] > e21 && e9 > e21 && (pdc === null || c[L] > pdc), dn = c[L] < e21 && e9 < e21 && (pdc === null || c[L] < pdc);
    return { up, dn, txt: `${c[L].toFixed(2)} → ${up ? "UP" : dn ? "DOWN" : "MIXED"}` };
  }
  // the 10 checks for one side (1 = up / long, -1 = down / short) on finished 15-min candles
  function intra(bars, nb, side, m) {
    if (!bars) return null;
    m = m || MK.in;
    const s = side === -1 ? -1 : 1, up = s > 0, C = SCR_CFG;
    const B = bars.filter(b => b.t + C.TF <= Date.now() / 1000 && b.o != null);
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
    const score = chk.filter(x => x.ok === true).length, must = ["vwap", "ema", "st"].every(k => chk.find(x => x.k === k).ok === true);
    const hm = mHM(m), today = T.d === mDate(m), inWin = today && mOpen(m) && hm >= m.win[0] && hm <= m.win[1];
    const out = { side: s, chk, score, last: last.c, at: mSlot(m, last.t + C.TF), t: last.t + C.TF, today, rsi, rv, hv, go: null };
    const extreme = rsi !== null && (up ? rsi > C.RSI_MAX : rsi < C.RSI_MIN);
    if (score >= C.SIGNAL_SCORE && must && !extreme) {
      out.go = inWin ? "now" : "later";
      out.signal = (up ? "BUY" : "SELL") + (inWin ? "" : " setup (outside entry time)");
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
    const C = lotLoad(); if (C.csv || lotCsvTried === C.mon) return;
    lotCsvTried = C.mon;
    if (!(window.MoltrixApp && typeof MoltrixApp.webGet === "function")) return;   // the background page has it from the 18-Dec-2026 app
    const r = await call("webGet", "https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv");
    if (!r || r.s !== 200 || !r.t) return;
    const rows = String(r.t).split(/\r?\n/).map(l => l.split(",").map(x => x.replace(/"/g, "").trim()));
    let n = 0;
    rows.forEach(c => {
      if (c.length < 3 || !/^[A-Z0-9&\-]+$/.test(c[1] || "") || c[1] === "SYMBOL") return;
      const lot = c.slice(2).map(Number).find(x => x > 0);
      if (lot) { C.l[c[1]] = lot; n++; }
    });
    if (n) { C.csv = true; try { localStorage.setItem(LOT_KEY, JSON.stringify(C)); } catch (e) {} }
  }
  async function lotOf(sym) {
    let C = lotLoad(); if (C.l[sym] > 0) return C.l[sym];
    try { await lotCsv(); } catch (e) {}
    C = lotLoad(); if (C.l[sym] > 0) return C.l[sym];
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
      lotKeep(sym, findLot(ci, 0));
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
    const ch = await chainOnly(sym, exp), an = analyse(ch); if (!an) throw new Error("empty option chain");
    const row = ch.rows[an.atmI], type = side === -1 ? "PE" : "CE", leg = type === "PE" ? row.pe : row.ce, p = ltp(leg);
    const iv = leg ? num(leg.impliedVolatility) : null, g = p ? greeks(type, ch.spot, row.k, exp, iv) : null;
    const bid = leg ? num(leg.bidprice != null ? leg.bidprice : leg.bidPrice) : null, ask = leg ? num(leg.askPrice != null ? leg.askPrice : leg.askprice) : null;
    const o = { exp, k: row.k, type, p, oi: oi(leg), iv: iv > 0 ? iv : null, spot: ch.spot, spr: bid > 0 && ask >= bid && p ? (ask - bid) / p * 100 : null, lv: "fixed" };
    if (g) Object.assign(o, { dl: g.delta, gm: g.gamma, th: g.theta, vg: g.vega, thp: -g.theta / p * 100 });
    if (!p) return Object.assign(o, { sl: null, t1: null, t2: null });
    let drop = FNO_CFG.SL_PCT;
    if (g && a && a.sl && ch.spot) {
      const dS = a.sl - ch.spot, est = p + g.delta * dS + 0.5 * g.gamma * dS * dS, d = (p - est) / p * 100;
      if (isFinite(d)) { drop = Math.min(PICK.SL_MAX, Math.max(PICK.SL_MIN, d)); o.lv = "greeks"; }
    }
    const sl = tick(p * (1 - drop / 100)), r = p - sl;
    return Object.assign(o, { sl, t1: tick(p + r), t2: tick(p + 2 * r) });
  }
  // ---------- ⭐ Pick (18-Dec-2026): the F&O calls that pass every check ----------
  // The user wants few calls a day, the surest ones. Starting values below are Claude's proposal (not from a study) -
  // the 📊 Study table "⭐ Pick" shows whether they work. Every other call is still made and logged as before.
  // 18-Dec-2026 (user): no daily limit - every call passing all checks is a ⭐ Pick (was at most 4 a day).
  const PICK = { SCORE_MIN: 8, THETA_MAX_PCT: 5, IV_HV_MAX: 1.3, SPREAD_MAX_PCT: 3, SL_MIN: 10, SL_MAX: 35, FROM_DAY: "2026-12-18" };
  const PK_SHORT = { ag: "A", tm: "TIME", sc: "8+", all: "ALL", room: "ROOM", th: "Θ", iv: "IV", spr: "B/A", lv: "SL" };
  function pickChecks(S, r) {
    const a = r.a, o = r.opt, dn = r.q.side === -1, chk = [], add = (k, name, ok, txt) => chk.push({ k, name, ok, txt });
    add("ag", `A-grade (${AG.FNO_FROM}–${AG.FNO_TO}, RSI ✓)`, rowA(S, r), istHM(new Date(S.at || Date.now())));
    add("sc", `Score ≥ ${PICK.SCORE_MIN}/10`, a.score >= PICK.SCORE_MIN, a.score + "/10");
    add("room", `No ${dn ? "support" : "resistance"} before the share's T1`, !a.block, a.block ? f2(a.block) : "clear");
    return optChecks(chk, add, a, o);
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
    add("spr", `Bid–ask spread ≤ ${PICK.SPREAD_MAX_PCT} % (not counted when NSE gives no bid / ask)`, o.spr == null ? null : o.spr <= PICK.SPREAD_MAX_PCT, o.spr == null ? NF : o.spr.toFixed(1) + " %");
    add("lv", "SL from the share's / index's SL (Greeks)", o.lv === "greeks", o.lv === "greeks" ? "yes" : NF);
    return { chk, ok: chk.every(x => x.ok !== false) };
  }
  // ---------- index calls in the Screener + 🔔 Background scan (18-Dec-2026) ----------
  // NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY: the Option chain screen's checklist on the expiry chosen like the shares' (nearest; the next
  // when it expires today / tomorrow); all ✓ = BUY CE / PE. Option = optFor (ATM, theta rule, Greeks); the index's SL for the premium
  // SL = spot ∓ ATR_MULT × ATR(14) of finished 15-min candles. Notification + Moltrix Edge only when it is a ⭐ Pick.
  async function scanIndices(S) {
    const out = [];
    for (const x of FNO_CFG.INDICES) {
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
  const PK_BADGE = ' <b class="fOk agB" title="⭐ Pick">⭐</b>';
  const callName = (w, r) => w === "fno" ? "BUY " + (r.q.side === -1 ? "PE" : "CE") : r.q.side === -1 ? "SELL" : "BUY";
  // a phone notification for every NEW A-grade call (USA: scored 10/10) - once per stock per day; every call still goes in the Log
  function scrNotify(S, calls) {
    // 18-Dec-2026: F&O → only ⭐ Pick calls (was every A-grade call)
    calls = calls.filter(x => x.a && (S.w === "us" ? x.a.score >= SCR_CFG.NOTIFY_SCORE : S.w === "fno" ? x.isPick : ipRow(S, x) && x.logPk));
    if (!calls.length || !(window.MoltrixApp && MoltrixApp.notify)) return;
    const key = S.w + "ScrNotified";
    let seen = {}; try { seen = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) {}
    const day = istDate(); if (seen.day !== day) seen = { day, syms: [] };
    const fresh = calls.filter(x => !seen.syms.includes(x.q.symbol));
    if (!fresh.length) return;
    fresh.forEach(x => seen.syms.push(x.q.symbol));
    try { localStorage.setItem(key, JSON.stringify(seen)); } catch (e) {}
    const one = S.w === "fno" ? x => `${x.q.symbol} ${x.opt.k} ${x.opt.type} · ${f2(x.opt.p)} · SL ${f2(x.opt.sl)} · T1 ${f2(x.opt.t1)} · T2 ${f2(x.opt.t2)}`
      : x => `${callName("intra", x)} ${x.q.symbol}${S.w === "us" ? " (US)" : ""} · Entry ${f2(x.a.entry)} · SL ${f2(x.a.sl)} · T1 ${f2(x.a.t1)} · T2 ${f2(x.a.t2)}`;
    const ic = S.w === "fno" ? "📋" : "⚡";
    try { MoltrixApp.notify(fresh.length === 1 ? `${ic} ${S.w === "fno" ? `BUY ${fresh[0].q.symbol} ${fresh[0].opt.k} ${fresh[0].opt.type}` : `${callName("intra", fresh[0])} ${fresh[0].q.symbol}${S.w === "us" ? " (US)" : ""}`} (${S.w === "us" ? fresh[0].a.score + "/10" : S.w === "fno" ? "⭐ Pick" : "⭐ Pick"})`
      : `${ic} ${fresh.length} new ${SCRS[S.w].name} calls`, fresh.slice(0, 6).map(one).join("\n")); } catch (e) {}
  }
  // the Market home-screen widget (Android app): PCR / signal / expiry of the indices + the last F&O Screener calls
  function widgetPush() {
    if (!(window.MoltrixApp && typeof MoltrixApp.widgetSet === "function")) return;
    try {
      const idx = FNO_CFG.INDICES.map(x => { const d = state.data[x.s]; return d ? { s: x.s, spot: d.ch.spot, pcr: d.a.pcr, sig: d.sig.signal, exp: d.exp, dte: dte(d.exp), at: d.at } : { s: x.s }; });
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
    S.busy = true; S.err = ""; S.done = 0; S.total = 0; renderScr(S);
    try { localStorage.setItem(S.w + "ScanAt", String(Date.now())); } catch (e) {}
    try {
      const all = await universe(S); S.universe = all.length;
      const cands = prefilter(all, C.per); S.total = cands.length; renderScr(S);
      const m = MK[C.mk];
      S.nifty = niftyBias(await yahoo(m.bias, "15m", "1mo"), m);
      const out = []; let i = 0;
      await Promise.all(Array.from({ length: C.parallel || SCR_CFG.PARALLEL }, async () => {
        while (i < cands.length) {
          const q = cands[i++]; let a = null;
          try { a = intra(await yahoo(q.symbol + m.sfx, "15m", "1mo"), S.nifty, q.side, m); } catch (e) { a = null; }
          out.push({ q, a }); S.done++; renderScrProgress(S);
        }
      }));
      out.sort((x, y) => (RANK(y.a) - RANK(x.a)) || ((y.a ? y.a.score : -1) - (x.a ? x.a.score : -1)) || (Math.abs(y.q.ch) - Math.abs(x.q.ch)));
      S.list = out; S.at = Date.now(); renderScr(S);
      if (S.w !== "fno") {
        const go = out.filter(x => x.a && x.a.go === "now" && x.a.entry);
        for (const x of go) {
          logAdd({ kind: "stock", mkt: C.mk, side: x.q.side, sym: x.q.symbol, t: x.a.t, entry: x.a.entry, sl: x.a.sl, t1: x.a.t1, t2: x.a.t2, score: x.a.score, ck: ckOf(x.a.chk), rsi: x.a.rsi, rv: x.a.rv, ch: x.q.ch, risk: x.a.riskPct });
        }
        // 18-Dec-2026: the Log keeps only a stock's FIRST call of the day, and Moltrix Pulse posts from the Log. A later ⭐ signal of a
        // stock already logged (non-⭐) used to notify on the phone but never reach Pulse - now ⭐ = the logged call of the day is ⭐
        const L1 = logLoad("intra");
        go.forEach(x => { const e = L1.find(l => l.key === `${mDay(MK[C.mk], x.a.t)}|stock|${C.mk === "us" ? "us|" : ""}${x.q.symbol}`); x.logPk = !!(e && e.t === x.a.t && e.side === x.q.side && ipick(e)); });
        scrNotify(S, go);
        S.evalP = logEvalStocks().catch(() => {});
      } else {
        // the option of each call (the background scan: only calls inside the entry time)
        const want = out.filter(x => x.a && (S.bg ? x.a.go === "now" : x.a.go)).slice(0, C.optTop);
        for (const r of want) {
          try { r.opt = await optFor(r.q.symbol, r.q.side, r.a); } catch (e) { r.opt = { err: e.message }; }
          if (r.a.go === "now" && r.opt && r.opt.p) r.pick = pickChecks(S, r);
          renderScr(S);
        }
        // the 4 indices (18-Dec-2026)
        try { await scanIndices(S); } catch (e) { mzErrAdd("F&O Screener · indices", String(e && e.message || e)); }
        renderScr(S);
        // ⭐ Pick: every call passing all its checks (no daily limit); a call already in today's log keeps what it was when logged
        const L0 = logLoad("fno"), today = istDate(), keyOf = r => `${today}|opt|${r.q.symbol}|${r.opt.k}${r.opt.type}`;
        const ok = r => r.a && r.a.go === "now" && r.opt && r.opt.p && r.opt.sl;
        const live = want.filter(ok).concat((S.idx || []).filter(ok));
        live.forEach(r => { const old = L0.find(e => e.key === keyOf(r)); r.isPick = old ? !!old.pk : !!(r.pick && r.pick.ok); });
        for (const r of live) { const o = r.opt, lot = r.isPick ? await lotOf(r.q.symbol).catch(() => null) : null;
          logAdd({ kind: "opt", src: "scr", sym: r.q.symbol, idx: r.q.idx || undefined, lot: lot || undefined, exp: o.exp, strike: o.k, type: o.type, t: Math.floor(Date.now() / 1000), entry: o.p, sl: o.sl, t1: o.t1, t2: o.t2,
            score: r.a.score, of: r.a.of, ck: ckOf(r.a.chk), rsi: r.a.rsi, rv: r.a.rv, ch: r.q.ch, dte: dte(o.exp),
            pk: !!r.isPick, pc: r.pick ? ckOf(r.pick.chk) : null, iv: o.iv, hv: r.a.hv, dl: o.dl, gm: o.gm, th: o.th, thp: o.thp, lv: o.lv }); }
        renderScr(S);
        scrNotify(S, live);
        S.evalP = logRefreshOptions().catch(() => {});
      }
    } catch (e) { S.err = e.message || String(e); mzErrAdd(C.name + " Screener", S.err); }
    finally { S.busy = false; renderScr(S); scheduleScr(S); if (!S.bg && S.w === "fno") widgetPush(); if (!S.bg) { if (S.evalP) S.evalP.then(relayQueue); else relayQueue(); } }
  }
  // background scan (Android app: ScrAlarm + ScrService open scr-bg.html every 15 min, 09:30-14:45 on weekdays): F&O, then Intraday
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
    setTimeout(() => { renderScr(SC.fno); renderScr(SC.intra); }, 300);
  }
  async function bgScan() {
    try { await agWeekly(); } catch (e) {}
    const hm = istHM();
    // 18-Dec-2026: the 15:45 wake-up (Android app) makes the day-end summary JPGs for Moltrix Pulse / Moltrix Edge
    if (hm >= SUM.AT) {
      try { const m = await eodSummary(); if (!m) return { skip: "after the market" }; await relayPush(); await botPing().catch(() => {}); return { skip: "day-end summary: F&O " + m.fno.n + " · Intraday " + m.intra.n + " ⭐ call(s)" }; }
      catch (e) { mzErrAdd("Day-end summary", String(e && e.message || e)); return { err: "day-end summary: " + String(e && e.message || e) }; }
    }
    if (!marketOpen() || hm < SCR_CFG.WINDOW[0] || hm > SCR_CFG.WINDOW[1]) return { skip: "outside " + SCR_CFG.WINDOW.join("–") };
    let checked = 0, calls = 0; const errs = [], skips = [];
    for (const w of ["fno", "intra"]) {
      const S = SC[w], name = SCRS[w].name;
      let last = 0; try { last = +localStorage.getItem(w + "ScanAt") || 0; } catch (e) {}
      if (Date.now() - last < 10 * 60000) { skips.push(name + ": scanned in the app at " + istHM(new Date(last))); continue; }
      S.bg = true;
      await scan(S);
      // 18-Dec-2026: the new calls go to OneDrive right after each screener (was only after both + result checks), so the
      // Moltrix Pulse / Edge bots get them a few minutes sooner
      relayPush().then(botPing).catch(e => mzErrAdd("Screener → website", String(e && e.message || e)));   // + ping: new calls to the bots at once
      if (S.evalP) await S.evalP;
      if (S.err) errs.push(name + ": " + S.err);
      checked += S.total;
      calls += w === "fno" ? S.list.concat(S.idx || []).filter(x => x.a && x.a.go === "now" && x.opt && x.opt.p).length : S.list.filter(x => x.a && x.a.go === "now" && x.a.entry).length;
    }
    if (!checked && !errs.length && skips.length) return { skip: skips.join(" · ") };
    let web = "ok"; try { await relayPush(); } catch (e) { web = String(e && e.message || e); mzErrAdd("Screener → website", web); }   // the website's copy
    return { checked, buy: calls, err: errs.join(" · "), web };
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
  const scrOpen = S => { if (Date.now() - S.at > SCR_CFG.RESCAN_MIN * 60000) scan(S); else { renderScr(S); scheduleScr(S); } };
  const q1 = (S, k) => S.view && S.view.querySelector(`[data-k="${k}"]`);
  function renderScrProgress(S) {
    const p = q1(S, "prog"); if (p) p.style.width = (S.total ? S.done / S.total * 100 : 5) + "%";
    const t = q1(S, "stat"); if (t && S.busy) t.textContent = S.total ? `Scanning ${S.done} / ${S.total}…` : `Loading the ${S.loading || SCRS[S.w].index} list…`;
  }
  const SHORT = { vwap: "VWAP", ema: "EMA", st: "ST", rsi: "RSI", macd: "MACD", orb: "ORB", piv: "PIV", rvol: "VOL", d20: "D20", nifty: "NIFTY" };
  function renderScr(S) {
    const v = S.view; if (!v || v.classList.contains("hidden")) return;
    if (!v.dataset.built) {
      v.dataset.built = "1";
      v.innerHTML = `<div class="fBar"><button type="button" data-act="scan" class="scrGo">🔎 Scan now</button><span class="fStatus scrStat"><span data-k="stat"></span><span class="mzInfoNote fRules" data-info-for="#${v.id} .scrStat">${esc(scrRules(S.w))}</span></span></div>
        <div class="gwRow scrBgRow" data-k="bg"></div><div class="scrProgW"><i data-k="prog"></i></div><div data-k="list"></div>`;
      if (window.mzInfoAttach) window.mzInfoAttach(v);
    }
    const fno = S.w === "fno";
    const sb = v.querySelector('[data-act="scan"]');
    sb.disabled = relayMode() ? relay.busy : S.busy;
    if (relayMode()) sb.textContent = relay.busy ? "…" : "⟳ Reload";
    q1(S, "bg").innerHTML = scrBgHtml();
    q1(S, "prog").parentNode.classList.toggle("hidden", !S.busy);
    renderScrProgress(S);
    const calls = S.list.filter(x => x.a && x.a.go).sort((x, y) => (y.isPick ? 1 : 0) - (x.isPick ? 1 : 0)), watch = S.list.filter(x => x.a && x.a.signal === "WATCH");   // ⭐ Pick first
    const nUp = calls.filter(x => x.q.side === 1 && x.a.go === "now").length, nDn = calls.filter(x => x.q.side === -1 && x.a.go === "now").length;
    const mk = MK[SCRS[S.w].mk];
    if (!S.busy) q1(S, "stat").textContent = S.err ? "⚠️ " + S.err : S.at ? `${istHM(new Date(S.at))}${mk.id === "us" ? " IST (" + mHM(mk, new Date(S.at)) + " ET)" : ""} · ${S.universe} ${fno || S.src === "SECURITIES IN F&O" ? "F&O" : S.src || "NIFTY 500"} · ${S.total} checked · ${nUp} ${fno ? "BUY CE" : "BUY"} · ${nDn} ${fno ? "BUY PE" : "SELL"} · ${mk.biasName} ${S.nifty ? S.nifty.txt : NF}${mOpen(mk) ? "" : " · market closed"}` : "";
    const card = r => {
      const a = r.a, q = r.q, o = r.opt, dn = q.side === -1;
      const chips = a.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${SHORT[x.k]}</span>`).join("");
      const tag = a.go ? callName(S.w, r) + (a.go === "now" ? "" : " setup (outside entry time)") : fno ? `WATCH (${dn ? "PE" : "CE"})` : `WATCH (${dn ? "SELL" : "BUY"})`;
      const tagCls = a.go ? (dn ? "fSell" : "fBuy") : "fWatch";
      let lv = "";
      if (fno) {
        if (a.go) lv = !o ? `<div class="sMiss">${S.busy ? "Option loading…" : ""}</div>` : o.err ? `<div class="sMiss">${esc(o.err)}</div>`
          : `<div class="fLv sCe"><span>${o.k} ${o.type} · ${esc(o.exp)}</span><span>${f2(o.p)}</span><span class="fNo">SL ${f2(o.sl)}</span><span class="fOk">T1 ${f2(o.t1)}</span><span class="fOk">T2 ${f2(o.t2)}</span></div>` +
            `<div class="sMiss">Δ ${o.dl == null ? NF : o.dl.toFixed(2)} · Γ ${o.gm == null ? NF : o.gm.toFixed(4)} · Θ ${o.th == null ? NF : o.th.toFixed(2) + " (" + o.thp.toFixed(1) + " %/day)"} · IV ${o.iv == null ? NF : o.iv.toFixed(1)} · HV ${a.hv == null ? NF : a.hv.toFixed(1)}` +
            `${o.lv === "greeks" ? "" : " · SL fixed −" + FNO_CFG.SL_PCT + " %"}${o.thFrom ? ` · ${esc(o.thFrom.exp)} skipped (Θ ${o.thFrom.thp.toFixed(1)} %/day)` : ""}</div>` +
            (r.pick ? `<div class="sChips">${r.pick.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${PK_SHORT[x.k]}</span>`).join("")}</div>` : "");
      } else if (a.entry) {
        lv = `<div class="fLv"><span>Entry ${f2(a.entry)}</span><span class="fNo">SL ${f2(a.sl)}</span><span class="fOk">T1 ${f2(a.t1)}</span><span class="fOk">T2 ${f2(a.t2)}</span><small>risk ${a.riskPct.toFixed(2)} %</small></div>`
          + (a.block ? `<div class="sWarn">⚠ ${dn ? "support" : "resistance"} ${f2(a.block)} before T1</div>` : "");
      }
      return `<div class="sCard"${fno ? ` data-scrsym="${esc(q.symbol)}"` : ""}><div class="sTop"><b>${esc(q.symbol)}</b><span>${q.lp.toFixed(2)} <small class="${q.ch >= 0 ? "fOk" : "fNo"}">${q.ch >= 0 ? "+" : ""}${q.ch.toFixed(2)} %</small></span>
          <i class="${tagCls}">${esc(tag)} · ${a.score}/10${rowA(S, r) ? AG_BADGE : ""}${(fno && r.isPick) || (ipRow(S, r) && r.logPk !== false) ? PK_BADGE : ""}</i></div>
        <div class="sChips">${chips}</div>${lv}
        ${a.miss ? `<div class="sMiss">missing: ${esc(a.miss.join(", "))}</div>` : ""}</div>`;
    };
    // 18-Dec-2026: the 4 indices on top of the F&O Screener
    const chipsOf = P => P ? `<div class="sChips">${P.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${PK_SHORT[x.k]}</span>`).join("")}</div>` : "";
    const gkLine = (o, hv) => `<div class="sMiss">Δ ${o.dl == null ? NF : o.dl.toFixed(2)} · Γ ${o.gm == null ? NF : o.gm.toFixed(4)} · Θ ${o.th == null ? NF : o.th.toFixed(2) + " (" + o.thp.toFixed(1) + " %/day)"} · IV ${o.iv == null ? NF : o.iv.toFixed(1)} · HV ${hv == null ? NF : hv.toFixed(1)}` +
      `${o.lv === "greeks" ? "" : " · SL fixed −" + FNO_CFG.SL_PCT + " %"}${o.thFrom ? ` · ${esc(o.thFrom.exp)} skipped (Θ ${o.thFrom.thp.toFixed(1)} %/day)` : ""}</div>`;
    const idxCard = r => {
      if (r.err || !r.a) return `<div class="sCard"><div class="sTop"><b>${esc(r.q.symbol)}</b><i class="fNone">${esc(r.err || NF)}</i></div></div>`;
      const a = r.a, o = r.opt, go = a.go === "now", tagCls = go ? (r.q.side === -1 ? "fSell" : "fBuy") : /WATCH/.test(a.signal) ? "fWatch" : "fNone";
      const chips = a.chk.map(x => `<span class="sChip ${x.ok === true ? "y" : x.ok === false ? "n" : "u"}" title="${esc(x.name + ": " + x.txt)}">${esc(x.name.split(/[\s(]/)[0])}</span>`).join("");
      const lv = !go ? "" : !o ? `<div class="sMiss">${S.busy ? "Option loading…" : ""}</div>` : o.err ? `<div class="sMiss">${esc(o.err)}</div>` : !o.p ? `<div class="sMiss">premium ${NF}</div>`
        : `<div class="fLv sCe"><span>${o.k} ${o.type} · ${esc(o.exp)}</span><span>${f2(o.p)}</span><span class="fNo">SL ${f2(o.sl)}</span><span class="fOk">T1 ${f2(o.t1)}</span><span class="fOk">T2 ${f2(o.t2)}</span></div>` + gkLine(o, a.hv) + chipsOf(r.pick);
      return `<div class="sCard"${fno ? ` data-scrsym="${esc(r.q.symbol)}"` : ""}><div class="sTop"><b>${esc(r.q.symbol)}</b><span>${r.q.lp == null ? NF : r.q.lp.toFixed(2)} <small>${esc(r.exp || "")}</small></span>
          <i class="${tagCls}">${esc(a.signal)} · ${a.score}/${a.of}${r.isPick ? PK_BADGE : ""}</i></div><div class="sChips">${chips}</div>${lv}</div>`;
    };
    const idxHtml = fno && S.idx && S.idx.length ? `<div class="sHead">INDICES</div>` + S.idx.map(idxCard).join("") + `<div class="sHead">SHARES</div>` : "";
    const L = q1(S, "list");
    if (!S.at) { L.innerHTML = S.busy ? "" : `<div class="fnoMsg">${native() ? "🔎 Scan now" : relay.busy ? "…" : "📱 No scan from the phone yet" + (relay.err && !relay.data ? "" : " for this screener")}</div>`; return; }
    L.innerHTML = idxHtml + (calls.length ? calls.map(card).join("") : `<div class="fnoMsg">No ${fno ? "F&O" : S.w === "us" ? "USA" : "intraday"} call right now</div>`) +
      (watch.length ? `<div class="sHead">WATCH (${watch.length})</div>` + watch.map(card).join("") : "");
  }
  function scrRules(w) {
    if (w === "us") return usRules();
    const c = SCR_CFG, C = SCRS[w], fno = w === "fno";
    return `Step 1 (NSE list, ${fno ? "all F&O stocks" : "NIFTY 500; when NSE does not give that list (tried once a day), all F&O stocks"}): up side = up today, above today's open, in the upper 40 % of today's range; down side = down today, below today's open, in the lower 40 %; the best ${C.per} of each side go on. ` +
      `Step 2 (Yahoo 15-min candles, 1 month): the 10 checks of the V5 PRO Intraday dashboard - VWAP, EMA 9/21, Supertrend 10,3 (these 3 are a must), RSI ${c.RSI_UP[0]}–${c.RSI_UP[1]}, MACD histogram positive and rising, above the opening-range high, above pivot, last candle volume ≥ ${c.RVOL_MIN}× the same time on earlier days (green candle), above the daily EMA 20, Nifty UP; the down side uses the mirror (below, RSI ${c.RSI_DN[0]}–${c.RSI_DN[1]}, red candle, Nifty DOWN). ` +
      `Call = ≥ ${c.SIGNAL_SCORE}/10 with the 3 musts (RSI not above ${c.RSI_MAX} / not below ${c.RSI_MIN}), ${c.WINDOW[0]}–${c.WINDOW[1]}; WATCH = 4–5. ` +
      (fno ? `F&O calls only: up side = BUY CE, down side = BUY PE - the ATM option of the nearest expiry (the next one when it expires today or tomorrow, or when its theta eats more than ${PICK.THETA_MAX_PCT} % of the premium a day), entry = its last price. ` +
          `Greeks (Δ delta, Γ gamma, Θ theta a day): Black-Scholes on NSE's IV of that strike, interest ${(RISK_FREE * 100).toFixed(2)} % (RBI repo rate, 04-Dec-2026), no dividend; HV 20 = the share's own yearly volatility from its last 20 days. ` +
          `SL = the share's SL (${c.ATR_MULT} × ATR below / above the entry) turned into premium with delta + gamma, kept between −${PICK.SL_MIN} % and −${PICK.SL_MAX} %; T1 / T2 = 1R / 2R (fixed SL −${FNO_CFG.SL_PCT} % only when NSE gives no IV). Options are read for the first ${C.optTop} calls. Tap a call for its option chain. ` +
          `Indices (NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY) are checked in every scan too: the Option chain checklist all ✓ = BUY CE / PE on the ATM option (expiry and theta rule as above); the index's SL = spot ∓ ${c.ATR_MULT} × ATR(14) of 15-min candles. ` +
          `⭐ Pick (no daily limit): shares = A-grade + score ≥ ${PICK.SCORE_MIN}/10 + no resistance / support before the share's T1 + theta ≤ ${PICK.THETA_MAX_PCT} % a day + IV ≤ ${PICK.IV_HV_MAX}× HV 20 + bid–ask ≤ ${PICK.SPREAD_MAX_PCT} % (when NSE gives bid / ask) + SL from the Greeks; indices = time ${AG.FNO_FROM}–${AG.FNO_TO} + checklist all ✓ + the same theta / IV / bid–ask / SL checks. ⭐ calls get the phone notification and go to Moltrix Edge. These limits are a starting proposal, to be checked in the 📊 Study. `
        : `Intraday share calls only: BUY = last candle high + 0.05 %, SL = ${c.ATR_MULT} × ATR(14) below; SELL (short) = last candle low − 0.05 %, SL = ${c.ATR_MULT} × ATR(14) above; T1 / T2 = 1R / 2R; square off by ${MK.in.sq}. A SELL needs intraday short selling (MIS) allowed for that share at your broker. `) +
      `Scan again every ${c.RESCAN_MIN} min while this tab is open; with 🔔 Background scan ON the app scans F&O and Intraday every ${c.RESCAN_MIN} min ${c.WINDOW[0]}–${c.WINDOW[1]} on weekdays with the app closed (each skipped when its tab scanned in the last 10 min) and adds the calls to their Log; a phone notification only for a new ⭐ Pick call (once per stock per day). ` +
      (fno ? `A-grade (marked A): signal ${AG.FNO_FROM}–${AG.FNO_TO} and RSI ✓. ` : `A-grade (marked A): last candle volume below ${AG.RV_MAX}× the usual; BUY only from ${AG.SPLIT} with Nifty UP; SELL only before ${AG.SPLIT}. ` +
        `⭐ Pick (India, 18-Dec-2026, from the Study of 03–17 Dec): SL distance ≥ ${IPK.RISK_MIN} %, score ${IPK.SCORES.join(" or ")}/10, signal ${IPK.SLOTS.map(x => x.join("–")).join(" or ")}, BUY only with RSI ≤ ${IPK.BUY_RSI_MAX}; phone notification and Moltrix Pulse only for these. `) +
      `Delay of Yahoo data: NOT FOUND. A checklist, not a prediction; not investment advice.`;
  }
  function usRules() {
    const c = SCR_CFG, u = MK.us, C = SCRS.us;
    return `USA, all times New York (ET); the market is open ${u.open}–${u.close} ET (in India about 20:00–02:30 IST in winter, 19:00–01:30 IST in summer). ` +
      `Step 1 (Yahoo, live): the day's Most Active + Day Gainers + Day Losers lists, shares of $5 and above; up side = up today, above today's open, in the upper 40 % of today's range; down side = the mirror; the best ${C.per} of each side go on. ` +
      `Step 2 (Yahoo 15-min candles, 1 month): the same 10 checks as India, with the S&P 500 in place of Nifty (UP for BUY, DOWN for SELL). Call = ≥ ${c.SIGNAL_SCORE}/10 with VWAP, EMA 9/21, Supertrend (RSI not above ${c.RSI_MAX} / not below ${c.RSI_MIN}), ${u.win[0]}–${u.win[1]} ET; WATCH = 4–5. ` +
      `BUY = last candle high + 0.05 %, SELL (short) = last candle low − 0.05 %; SL = ${c.ATR_MULT} × ATR(14); T1 / T2 = 1R / 2R; square off by ${u.sq} ET; prices in US $. A SELL needs short selling allowed at your broker. ` +
      `Scan again every ${c.RESCAN_MIN} min while this tab is open; the 🔔 Background scan does not scan the USA (its alarm runs ${c.WINDOW[0]}–${c.WINDOW[1]} IST). Calls go in the Intraday Log; a phone notification only for a new call scored 10/10. Market holidays: NOT FOUND (not checked). Delay of Yahoo data: NOT FOUND. A checklist, not a prediction; not investment advice.`;
  }
  // buttons inside a Screener / Log view
  function actClick(w, e) {
    const b = e.target.closest("[data-act]"); if (!b) return false;
    const a = b.dataset.act, lw = w === "us" ? "intra" : w;
    if (relayMode()) { if (a === "scan" || a === "logupd") relayLoad(true); return true; }   // website: only Reload
    if (a === "scan") scan(SC[w]); else if (a === "bg") scrBgToggle(); else if (a === "logupd") logUpdate(lw); else if (a === "logclr") logClear(lw); else if (a === "sumsend") { sumSendNow(); renderLog(lw); }
    return true;
  }

  // ================= INTRADAY (Market → Intraday): Screener + Log =================
  const ist = { open: false, tab: (() => { try { const t = localStorage.getItem("intraTab"); return t === "log" || t === "us" ? t : "scr"; } catch (e) { return "scr"; } })() };
  function intraRoot() {
    let r = $("intraRoot"); if (r) return r;
    const wrap = document.querySelector("#marketSubContent .mdWrap"); if (!wrap) return null;
    r = document.createElement("div"); r.id = "intraRoot"; r.className = "fnoRoot hidden";
    wrap.parentNode.insertBefore(r, wrap.nextSibling);
    r.addEventListener("click", e => {
      const tab = e.target.closest("[data-itab]");
      if (tab) { ist.tab = tab.dataset.itab; try { localStorage.setItem("intraTab", ist.tab); } catch (x) {} intraRender(); intraTabOpened(); return; }
      actClick(e.target.closest("#usScrView") ? "us" : "intra", e);
    });
    return r;
  }
  function intraRender() {
    const r = intraRoot(); if (!r) return;
    if (nativeOld()) { r.innerHTML = `<div class="fnoMsg">📲 Update the Moltrix app: ☰ → Download Android App</div>`; return; }
    if (!r.dataset.built) {
      r.dataset.built = "1";
      r.innerHTML = (relayMode() ? `<div class="fnoMsg relayNote" data-k="relay"></div>` : "") + `<div class="fTabs"><button type="button" data-itab="scr">🇮🇳 India</button><button type="button" data-itab="us">🇺🇸 USA</button><button type="button" data-itab="log">📒 Log</button></div>
        <div id="intraScrView" class="hidden"></div><div id="usScrView" class="hidden"></div><div id="intraLogView" class="hidden"></div>`;
      SC.intra.view = $("intraScrView"); SC.us.view = $("usScrView"); LV.intra.view = $("intraLogView");
    }
    const rn = r.querySelector('[data-k="relay"]'); if (rn) rn.textContent = relayNote();
    r.querySelectorAll("[data-itab]").forEach(b => b.classList.toggle("on", b.dataset.itab === ist.tab));
    SC.intra.view.classList.toggle("hidden", ist.tab !== "scr");
    SC.us.view.classList.toggle("hidden", ist.tab !== "us");
    LV.intra.view.classList.toggle("hidden", ist.tab !== "log");
    if (ist.tab === "scr") renderScr(SC.intra); else if (ist.tab === "us") renderScr(SC.us); else renderLog("intra");
  }
  function intraTabOpened() {
    if (relayMode()) { relayLoad(false); return; }
    if (!native()) return;
    if (ist.tab !== "scr") clearTimeout(SC.intra.timer);
    if (ist.tab !== "us") clearTimeout(SC.us.timer);
    if (ist.tab === "scr") scrOpen(SC.intra); else if (ist.tab === "us") scrOpen(SC.us); else logUpdate("intra");
  }
  window.mzIntra = {
    show() { const r = intraRoot(); if (!r) return; ist.open = true; r.classList.remove("hidden"); intraRender(); intraTabOpened(); },
    hide() { ist.open = false; clearTimeout(SC.intra.timer); clearTimeout(SC.us.timer); if (!state.open) clearTimeout(relay.timer); const r = $("intraRoot"); if (r) r.classList.add("hidden"); },
    refresh() { if (relayMode()) { relayLoad(true); return; } if (ist.tab === "log") logUpdate("intra"); else scan(ist.tab === "us" ? SC.us : SC.intra); },
    _test: { scr: SC.intra, usScr: SC.us, logLoad: () => logLoad("intra"), logSave: L => logSave("intra", L) }
  };

  // 12-Dec-2026: shared with Market → Order Block (js/order-block.js) - the same phone bridge, NSE / Yahoo readers and OneDrive sign-in
  window.mzMkt = { native, nativeOld, relayToken, nse, nseText, yahoo, listOf, marketOpen };

  window.mzFno = {
    bgWatch, watchCount: () => watchList().length,
    show() { const r = ensureRoot(); if (!r) return; state.open = true; r.classList.remove("hidden"); renderAll();
      if (relayMode()) { relayLoad(false); return; }
      if (!native()) return;
      if (state.tab === "scr") scrOpen(SC.fno);
      else if (state.tab === "log") logUpdate("fno"); else refresh(!Object.keys(state.data).length); },
    hide() { state.open = false; clearTimeout(state.timer); clearTimeout(SC.fno.timer); if (!ist.open) clearTimeout(relay.timer); const r = $("fnoRoot"); if (r) r.classList.add("hidden"); },
    refresh() { if (relayMode()) { relayLoad(true); return; } if (state.tab === "scr") scan(SC.fno); else if (state.tab === "log") logUpdate("fno"); else refresh(true); },
    bgScan,
    _test: { hdISO, optFor, idxPickChecks, sumRows, sumJpg, eodSummary, findLot, agWeek, agWeekHtml, agWeekly, scrNotify: list => scrNotify(SC.fno, list), logLoad: () => logLoad("fno"), logSave: L => logSave("fno", L), logEvalStock: evalStock, scr: SC.fno, intraScr: SC.intra,
      intraScan: (bars, nb, side, mk) => intra(bars, nb, side, mk ? MK[mk] : MK.in), niftyBias, prefilter, parseChain, analyse, signal, sellSetup, trendOf, gamma, expISO, dte, FNO_CFG, state }
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.open && state.tab === "chain") refresh(false); });
  if (native()) setTimeout(() => agWeekly().catch(() => {}), 30000);
})();
