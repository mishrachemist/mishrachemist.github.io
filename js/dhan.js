"use strict";
/* 📶 Dhan as the first source of the Indian market data (27-Dec-2026, user: "whatever Dhan can give comes from Dhan; if the plan is not renewed, all goes on from where
   it came before"). Loaded before js/fno.js, in the app and in its background page. js/fno.js asks here first; null or an error = Yahoo / NSE as always.
   - Candles (shares and NSE indices, 1 minute to 1 day): Dhan at once. In market hours the candle that has just ended must be there, else Yahoo.
   - Option chain, live prices of the F&O shares, India VIX: NSE stays till Dhan's numbers have been compared with NSE's in the live market and fit (CMP: 12 readings
     or more on 2 days or more, 9 of the last 10 good). Then Dhan is used by itself and compared again twice an hour; when it stops fitting, NSE is back.
   - No token, no plan, too many requests: a pause (OFF), everything goes the old way meanwhile.
   Only reading: the app has no other address of Dhan (DhanData.java). The token never comes to this page. */
(function () {
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), TZ = 19800, ist = t => new Date((t + TZ) * 1000).toISOString(), dayOf = t => ist(t).slice(0, 10), now = () => Date.now() / 1000, today = () => dayOf(now()), sod = t => (t + TZ) % 86400, add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const get = (k, z) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? z : v; } catch (e) { return z; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, nap = ms => new Promise(r => setTimeout(r, ms)), num = v => v == null || v === "" || !isFinite(+v) ? null : +v, med = a => { const s = a.filter(v => v != null && isFinite(v)).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
  const OPEN = 33300, SHUT = 55800, OFF = "dhOff", CMP = "dhCmp1", CNT = "dhCnt", LST = "dhFoList", IDK = "dhIds1", W = { wait: ms => nap(ms) };
  const isOpen = () => { const t = now(), w = new Date((t + TZ) * 1000).getUTCDay(), s = sod(t); return w > 0 && w < 6 && s >= OPEN && s < SHUT; };
  const has = () => !!(window.MoltrixApp && typeof MoltrixApp.dhanGet === "function" && typeof MoltrixApp.dhanVer === "function" && typeof window.mzNativeCall === "function");
  const ready = () => { if (!has()) return false; const o = get(OFF, null); return !(o && Date.now() < o.t); };
  const off = (why, min) => put(OFF, { t: Date.now() + min * 60000, why });

  // ---------- requests, one after the other: 5 a second for candles, 1 a second for prices, 1 in 3 seconds for an option chain ----------
  const GAP = { d: 230, q: 1100, c: 3200 }, SLOW = { d: 700, q: 3000, c: 6000 }, slot = { d: 0, q: 0, c: 0 };
  async function turn(k) { const w = Math.max(0, slot[k] - Date.now()); slot[k] = Date.now() + w + GAP[k]; if (w) await W.wait(w); }
  async function ask(what, body, k) {
    let r = null, t = "", c = "";
    // "too many requests" or no answer: this one is asked again and all the others wait with it; till 27-Dec-2026 noon the first refusal sent everything to Yahoo for a minute
    for (let i = 0; i < 5; i++) {
      await turn(k); if (!ready()) throw new Error("paused: " + ((get(OFF, null) || {}).why || "")); r = await window.mzNativeCall("dhanGet", what, body ? JSON.stringify(body) : ""); if (r && r.s === 200) { if (what === "list") return r.t; return JSON.parse(r.t); }
      t = String(r && r.t || ""); c = (t.match(/DH-\d{3}|"(8\d\d)"/) || [""])[0].replace(/"/g, ""); const many = r && r.s === 429 || /^(DH-904|805)$/.test(c), lost = !(r && r.s) && t !== "no token" && t !== "not allowed" || r && r.s >= 500; if (!many && !(lost && i < 1)) break;
      if (many) GAP[k] = Math.min(GAP[k] * 1.4, SLOW[k]); slot[k] = Math.max(slot[k], Date.now()) + (many ? 1500 * (i + 1) : 800);
    }
    if (t === "no token" || r && r.s === 401 || /^(DH-90[12]|80[6-9]|810)$/.test(c)) off(t === "no token" ? "no token" : "token expired or no data plan", 15); else if (r && r.s === 429 || /^(DH-904|805)$/.test(c)) off("too many requests", 1);
    throw new Error("Dhan " + (r && r.s ? "HTTP " + r.s : "no answer") + (c ? " " + c : ""));
  }

  // ---------- Dhan's numbers ----------
  const IX = { "^NSEI": 13, "^NSEBANK": 25, "NIFTY_FIN_SERVICE.NS": 27, "^CNXPSUBANK": 33, "NIFTY_PVT_BANK.NS": 15, "^CNXIT": 29, "^CNXAUTO": 14, "^CNXPHARMA": 32, "NIFTY_HEALTHCARE.NS": 447, "^CNXFMCG": 28, "^CNXMETAL": 31, "^CNXREALTY": 34, "^CNXMEDIA": 30, "NIFTY_OIL_AND_GAS.NS": 470, "^CNXENERGY": 42, "NIFTY_CONSR_DURBL.NS": 466, "^CNXINFRA": 43 }, VIX = 21;      // data/fno-index.json, compared there with NSE's closes
  let idP = null; const ids = () => idP || (idP = (async () => {
    const c = get(IDK, null); if (c && Date.now() - c.t < 7 * 864e5) return c.m; let t = ""; try { t = await ask("list", null, "d"); } catch (e) { if (c) return c.m; throw e; }
    const L = t.split("\n"), H = L[0].split(",").map(x => x.trim()), i = H.indexOf("SEM_SMST_SECURITY_ID"), n = H.indexOf("SEM_TRADING_SYMBOL"), r = H.indexOf("SEM_SERIES"), m = {}; if (i < 0 || n < 0) throw new Error("Dhan's share list has a new layout");
    L.slice(1).forEach(l => { const f = l.split(","); if (f.length > Math.max(i, n) && (r < 0 || f[r].trim() === "EQ" || !m[f[n].trim()])) m[f[n].trim()] = +f[i]; }); if (Object.keys(m).length < 500) throw new Error("Dhan's share list is not complete"); put(IDK, { t: Date.now(), m }); return m;
  })().finally(() => { idP = null; }));
  async function idOf(y) { if (IX[y]) return { id: IX[y], seg: "IDX_I", ins: "INDEX" }; if (!/\.NS$/.test(y)) return null; const id = (await ids())[y.slice(0, -3)]; return id > 0 ? { id, seg: "NSE_EQ", ins: "EQUITY" } : null; }

  // ---------- candles ----------
  const STEP = { "1m": 60, "5m": 300, "15m": 900, "25m": 1500, "60m": 3600, "1h": 3600, "1d": 86400 }; let incl = 0;      // incl = 1: Dhan does not count the last day in, so the next day is asked for
  function bars(j, step) {
    const g = j && j.data && j.data.timestamp ? j.data : j || {}, T = g.timestamp || [], o = []; let last = 0;
    for (let i = 0; i < T.length; i++) { const b = { t: +T[i], o: +g.open[i], h: +g.high[i], l: +g.low[i], c: +g.close[i], v: g.volume ? +g.volume[i] || 0 : 0 }, s = sod(b.t); if (!(b.t > last && b.o > 0 && b.l > 0 && b.c > 0 && b.h >= b.l)) continue; if (step < 86400 && (s < OPEN || s >= SHUT || (s - OPEN) % step)) continue; o.push(b); last = b.t; } return o;
  }
  // the finished candle that must be there now (its start), 0 = none is needed; s = seconds since it ended
  const due = step => { if (!isOpen() || step >= 86400) return null; const s = sod(now()), k = Math.floor((s - OPEN) / step); return k < 1 ? null : { t: Math.round(now() - s + OPEN + (k - 1) * step), s: s - OPEN - k * step }; };
  async function raw(x, step, days) {
    const d = today(), from = add(d, -days); if (step === 86400) return bars(await ask("historical", { securityId: String(x.id), exchangeSegment: x.seg, instrument: x.ins, expiryCode: 0, oi: false, fromDate: from, toDate: add(d, 1) }, "d"), step);
    return bars(await ask("intraday", { securityId: String(x.id), exchangeSegment: x.seg, instrument: x.ins, interval: String(step / 60), oi: false, fromDate: from, toDate: add(d, incl) }, "d"), step);
  }
  // y = Yahoo's name; sessions = how many trading days; null = ask Yahoo
  async function candles(y, tf, sessions) {
    const step = STEP[tf]; if (!step || !ready()) return null; const x = await idOf(y); if (!x) return null; let n = due(step); if (n && n.s < 15) { await W.wait((15 - n.s) * 1000); n = due(step) || n; }      // a candle is complete at Dhan some seconds after its end
    const cal = Math.min(step === 86400 ? 3650 : 88, Math.ceil(sessions * 1.45) + 6); let B = await raw(x, step, cal); const fits = () => B.length && (!n || B.some(b => b.t === n.t));
    if (!fits() && n) { if (!B.length || dayOf(B[B.length - 1].t) !== today()) incl = incl ? 0 : 1; await W.wait(4000); B = await raw(x, step, cal); } if (!fits()) return null;
    if (step < 86400) { const D = [...new Set(B.map(b => dayOf(b.t)))].slice(-sessions); B = B.filter(b => dayOf(b.t) >= D[0]); } return B;
  }
  const RANGE = { "1d": 1, "5d": 5, "1mo": 22, "3mo": 60 };
  const count = (k, why) => { const c = get(CNT, null), d = today(), o = c && c.d === d ? c : { d }; o[k] = (o[k] || 0) + 1; if (why) { o.w = o.w || {}; o.w[why] = (o.w[why] || 0) + 1; } put(CNT, o); };
  async function yahoo(y, tf, range) { let B = null, why = ""; try { const n = RANGE[range || "5d"]; if (n && (IX[y] || /\.NS$/.test(y))) B = await candles(y, tf || "5m", n); } catch (e) { B = null; why = String(e && e.message || e).replace(/^Dhan /, "").slice(0, 60); } if (has() && (IX[y] || /\.NS$/.test(y))) count(B ? "D" : "Y", B ? "" : why || (ready() ? "not in Dhan's list, or the last candle was late" : "paused: " + ((get(OFF, null) || {}).why || ""))); return B; }

  // ---------- option chain, prices, VIX: in NSE's form ----------
  async function chain(sym, exp, iso) {
    const ix = { NIFTY: 13, BANKNIFTY: 25, FINNIFTY: 27 }[sym], id = ix || (await ids())[sym]; if (!id || !iso) throw new Error("no number"); const j = await ask("optionchain", { UnderlyingScrip: id, UnderlyingSeg: ix ? "IDX_I" : "NSE_EQ", Expiry: iso }, "c"), d = j && j.data, sp = num(d && d.last_price), oc = d && d.oc; if (!(sp > 0) || !oc) throw new Error("empty");
    const K = scale(ix ? "cn" : "cs"), leg = (q, k) => { if (!q) return undefined; const o = num(q.oi) || 0, p = num(q.previous_oi) || 0; return { strikePrice: k, expiryDate: exp, underlyingValue: sp, lastPrice: num(q.last_price), buyPrice1: num(q.top_bid_price) || 0, sellPrice1: num(q.top_ask_price) || 0, impliedVolatility: num(q.implied_volatility) || 0, openInterest: Math.round(o / K), changeinOpenInterest: Math.round((o - p) / K), totalTradedVolume: num(q.volume) || 0, change: (num(q.last_price) || 0) - (num(q.previous_close_price) || 0) }; };
    const data = Object.keys(oc).map(k => ({ strikePrice: +k, expiryDate: exp, CE: leg(oc[k].ce, +k), PE: leg(oc[k].pe, +k) })).filter(r => r.strikePrice > 0 && (r.CE || r.PE)).sort((a, b) => a.strikePrice - b.strikePrice), at = data.reduce((a, r) => !a || Math.abs(r.strikePrice - sp) < Math.abs(a.strikePrice - sp) ? r : a, null);
    if (data.length < 8 || !at || !(at.CE && at.CE.lastPrice > 0) || !(at.PE && at.PE.lastPrice > 0)) throw new Error("not complete"); return { src: "Dhan", oiBy: K, records: { underlyingValue: sp, timestamp: "", data } };
  }
  async function prices(L) {      // L = NSE's own list of the day (who is in it); one request for all of them and the VIX
    const m = await ids(), I = L.map(x => m[x.symbol]).filter(v => v > 0); if (I.length < L.length * 0.97) throw new Error("numbers missing"); const j = await ask("quote", { NSE_EQ: I, IDX_I: [VIX] }, "q"), q = j && j.data && j.data.NSE_EQ || {}, v = j && j.data && j.data.IDX_I && j.data.IDX_I[VIX], out = [];
    L.forEach(x => { const r = q[m[x.symbol]], h = r && r.ohlc, p = num(r && r.last_price), n = num(r && r.net_change); if (!h || !(p > 0) || n == null || !(p - n > 0)) return; const pc = Math.round((p - n) * 100) / 100; out.push({ symbol: x.symbol, meta: x.meta, lastPrice: p, open: num(h.open), dayHigh: num(h.high), dayLow: num(h.low), previousClose: pc, change: n, pChange: Math.round((p / pc - 1) * 1e4) / 100, totalTradedVolume: num(r.volume) }); });
    if (out.length < L.length * 0.97) throw new Error("not complete"); return { rows: out, vix: num(v && v.last_price) };
  }

  // ---------- does Dhan fit NSE? ----------
  const NEED = 12, DAYS = 2, all = () => get(CMP, {}), of = k => all()[k] || { L: [], d: [], k: [], iv: [], n: 0 };
  function note(k, good, x) { const A = all(), o = A[k] || { L: [], d: [], k: [], iv: [], n: 0 }, d = today(); o.L = o.L.concat(good ? 1 : 0).slice(-20); if (good && !o.d.includes(d)) o.d = o.d.concat(d).slice(-10); o.n++; o.at = Date.now(); o.why = good ? "" : x && x.why || ""; if (x && x.k > 0) o.k = o.k.concat(x.k).slice(-20); if (x && x.iv != null) o.iv = o.iv.concat(x.iv).slice(-20); A[k] = o; put(CMP, A); }
  const fits = k => { const o = of(k), L = o.L.slice(-10); return o.L.length >= NEED && o.d.length >= DAYS && L.reduce((a, b) => a + b, 0) >= 9; }, scale = k => { if (k !== "cn") return 1; /* shares have different lots; for them only the proportions count */ const v = med(of(k).k); return v > 0 ? (Math.abs(v - 1) < 0.1 ? 1 : v) : 1; };
  const HEDGE = 6000, good = k => { const L = of(k).L; return L.length >= NEED && L.slice(-10).reduce((a, b) => a + b, 0) >= 9; };
  const time = k => isOpen() && Date.now() - (of(k).at || 0) > (fits(k) ? 30 : 4) * 60000;
  // the 5 strikes on each side of the money: last price within 2 % (or 1 rupee), best bid and ask within 3 % (or 1 rupee), IV within 1.5 points in the middle. The two answers are 1 - 3 seconds apart
  function likeChain(N, D) {
    const rn = N && (N.records || N).data || [], sp = num((D.records || {}).underlyingValue), by = new Map(rn.map(r => [num(r.strikePrice), r])), R = D.records.data.filter(r => by.has(r.strikePrice)), c = R.reduce((a, r, i) => Math.abs(r.strikePrice - sp) < Math.abs(R[a].strikePrice - sp) ? i : a, 0), near = (a, b, p) => a > 0 && b > 0 && Math.abs(a - b) <= Math.max(b * p, 1);
    let n = 0, p = 0, q = 0; const iv = [], k = []; R.slice(Math.max(0, c - 5), c + 6).forEach(r => ["CE", "PE"].forEach(y => { const a = r[y], b = by.get(r.strikePrice)[y]; if (!a || !b || !(num(b.totalTradedVolume) > 0) || !(num(b.lastPrice) > 0)) return; n++; if (near(a.lastPrice, num(b.lastPrice), 0.02)) p++; if (near(a.buyPrice1, num(b.buyPrice1), 0.03) && near(a.sellPrice1, num(b.sellPrice1), 0.03)) q++; if (num(b.impliedVolatility) > 0) iv.push(a.impliedVolatility - num(b.impliedVolatility)); if (num(b.openInterest) > 0) k.push(a.openInterest / num(b.openInterest)); }));
    if (n < 6) return { why: "too few traded strikes", skip: 1 }; const v = med(iv.map(Math.abs)), z = { n, k: (med(k) || 0) * (D.oiBy || 1), iv: med(iv) }; z.why = p < n * 0.8 ? `last price ${p}/${n}` : q < n * 0.8 ? `bid / ask ${q}/${n}` : v == null || v > 1.5 ? "IV " + (v == null ? "missing" : "off by " + v.toFixed(1)) : ""; return z;
  }
  function likePrices(N, D) { const m = new Map(D.map(r => [r.symbol, r])); let n = 0, a = 0, b = 0, c = 0; N.forEach(x => { const r = m.get(x.symbol), p = num(x.lastPrice), q = num(x.previousClose); if (!r || !(p > 0) || !(q > 0)) return; n++; if (Math.abs(r.lastPrice / p - 1) <= 0.004) a++; if (Math.abs(r.previousClose / q - 1) <= 0.001) b++; if (Math.abs(r.dayHigh / num(x.dayHigh) - 1) <= 0.003 && Math.abs(r.dayLow / num(x.dayLow) - 1) <= 0.003 && Math.abs(r.open / num(x.open) - 1) <= 0.002) c++; }); return n < 50 ? { why: "too few shares", skip: 1 } : { n, why: a < n * 0.95 ? `last price ${a}/${n}` : b < n * 0.98 ? `yesterday's close ${b}/${n}` : c < n * 0.95 ? `open / high / low ${c}/${n}` : "" }; }
  const busy = {}; async function weigh(k, f) { if (busy[k]) return; busy[k] = 1; try { const z = await f(); if (z && !z.skip) note(k, !z.why, z); } catch (e) { /* Dhan did not answer: no reading */ } finally { busy[k] = 0; } }

  // ---------- NSE's addresses that Dhan can answer; nse = the old way ----------
  const MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "), isoOf = e => { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(e || ""), i = m ? MON.indexOf(m[2][0].toUpperCase() + m[2].slice(1).toLowerCase()) : -1; return i >= 0 ? `${m[3]}-${String(i + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : /^\d{4}-\d\d-\d\d$/.test(e || "") ? e : ""; };
  async function first(k, dhan, old, like) {      // Dhan when it is known to fit, else NSE; now and then both
    if (!ready()) return old(); if (fits(k)) { let d = null; try { d = await dhan(); } catch (e) {} if (d) { if (time(k)) weigh(k, async () => like(await old(), d)); return d; } return old(); }
    const n = await old(); if (time(k)) weigh(k, async () => like(n, await dhan())); return n;
  }
  async function route(path, nse) {
    const u = new URL(path, "https://x"), q = x => u.searchParams.get(x) || "";
    if (/\/option-chain-v3$/.test(u.pathname)) { const s = q("symbol"), e = q("expiry"), i = q("type") === "Indices"; const view = q("view") === "1"; path = path.replace("&view=1", ""); if (!isoOf(e)) return nse(path); const k = i ? "cn" : "cs", dh = () => chain(s, e, isoOf(e)), old = () => nse(path);
      // 29-Dec-2026: the Option chain page itself (view) waits 3 s for NSE's website; then Dhan's chain, if every reading so far was good (3 at least). Calls and price checks keep the full comparison
      if (!view || !ready() || fits(k) || !(of(k).L.length >= 3 && of(k).L.slice(-10).every(x => x === 1))) return first(k, dh, old, likeChain);
      let n = null, ne = null; const N = first(k, dh, old, likeChain).then(x => { n = x; }, e => { ne = e || 1; }); await Promise.race([N, W.wait(3000)]); if (n) return n; try { return await dh(); } catch (e) { await N; if (n) return n; throw ne; } }
    if (/\/equity-stockIndex$/.test(u.pathname) && q("index") === "SECURITIES IN F&O") {
      const L = get(LST, null), age = L ? (Date.parse(today()) - Date.parse(L.d)) / 864e5 : 99, mine = L && age >= 0 && age <= 7 && (L.l || []).length > 20 ? L.l : null, keep = j => { const R = (j && j.data || []).filter(x => x && x.symbol && !/\s/.test(x.symbol) && x.priority !== 1); if (R.length > 20) put(LST, { d: today(), l: R.map(x => ({ symbol: x.symbol, meta: x.meta && x.meta.industry ? { industry: x.meta.industry } : undefined })) }); return j; }, rows = j => (j && j.data || []).filter(x => x && x.symbol && !/\s/.test(x.symbol) && x.priority !== 1);
      // 29-Dec-2026 (user: "takes very long to load"): the first list of a day waited for NSE's own website to open in the phone (up to 25 s a try, several tries). Who is in F&O changes rarely:
      // the saved list (7 days at most) is used at once and read new from NSE behind it. While Dhan is still being compared, NSE has 6 s; then Dhan's prices, if its last 10 readings were good
      const old = async () => keep(await nse(path)), dh = async () => ({ src: "Dhan", data: (await prices(mine)).rows }), like = (n, d) => likePrices(rows(n), d.data); if (!mine || !ready()) return old();
      if (fits("q")) { const r = await first("q", dh, old, like); if (age > 0 && r && r.src === "Dhan" && !busy.q) old().catch(() => {}); return r; }
      if (!good("q")) return first("q", dh, old, like); let n = null, ne = null; const N = first("q", dh, old, like).then(x => { n = x; }, e => { ne = e || 1; }); await Promise.race([N, W.wait(HEDGE)]); if (n) return n;
      try { return await dh(); } catch (e) { await N; if (n) return n; throw ne; }
    }
    if (/\/allIndices$/.test(u.pathname)) { const v = j => num(((j && j.data || []).find(x => /INDIA VIX/i.test(x.index || x.indexSymbol || "")) || {}).last); return first("v", async () => { const j = await ask("quote", { IDX_I: [VIX] }, "q"), p = num(j && j.data && j.data.IDX_I && j.data.IDX_I[VIX] && j.data.IDX_I[VIX].last_price); if (!(p > 0)) throw new Error("empty"); return { src: "Dhan", data: [{ index: "INDIA VIX", last: p }] }; }, () => nse(path), (n, d) => ({ why: v(n) > 0 && Math.abs(v(d) / v(n) - 1) <= 0.01 ? "" : "off", skip: v(n) > 0 ? 0 : 1 })); }
    return nse(path);
  }

  // ---------- what comes from where (F&O → Log) ----------
  function box() {
    if (!has()) return `<div class="fBox"><div class="fHead">📶 Data</div><div class="fBar"><span class="fStatus">Update the Moltrix app (☰ → App update): then the data comes from Dhan</span></div></div>`; const o = get(OFF, null), p = o && Date.now() < o.t ? o.why : "", c = get(CNT, {}), t = c.d === today() ? c : {}, li = (a, b, g) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:12px;border-top:1px dashed rgba(148,163,184,.2)"><span>${a}</span><b class="${g ? "fOk" : ""}" style="text-align:right">${b}</b></div>`;
    const row = (n, k) => { const x = of(k), f = fits(k); return li(n, p ? "NSE" : f ? "Dhan" : `NSE · comparing ${Math.min(x.L.length, NEED)}/${NEED}, day ${x.d.length}/${DAYS}${x.why ? " · " + x.why : ""}`, f && !p); };
    return `<div class="fBox"><div class="fHead">📶 Data <small>Dhan first, else NSE / Yahoo</small></div>${p ? `<div class="fWarn">Dhan: ${p}. All data comes the old way.</div>` : ""}${li("Candles today", `Dhan ${t.D || 0} · Yahoo ${t.Y || 0}`, !p && t.D > 0)}${t.w ? li("Why Yahoo", Object.entries(t.w).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => esc(x[0]) + " (" + x[1] + ")").join("<br>")) : ""}${row("Nifty option chain", "cn")}${row("Shares' option chain", "cs")}${row("F&O shares, live price", "q")}${row("India VIX", "v")}</div>`;
  }
  window.mzDhan = { ready, has, candles, yahoo, route, ids, box, on: () => { try { localStorage.removeItem(OFF); } catch (e) {} }, _test: { W, bars, due, chain, prices, likeChain, likePrices, note, fits, scale, isoOf, IX, first, ask, slot, CMP, OFF } };
})();
