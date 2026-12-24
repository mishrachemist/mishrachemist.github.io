/* ===================== F&O → Log → 🕰️ Backtest (23-Dec-2026) =====================
   "How many ⭐ / ⭐⭐ calls would today's rules have made on every past day, and with what profit / loss on 1 lot?"
   Data: Yahoo 15-min candles of every F&O share (Yahoo keeps about 60 days), 5-min candles for what happened after the call.
   Runs in the phone app (a browser may not read Yahoo). The checks are the Screener's own functions (js/fno.js) with the clock set
   to the past moment and only the candles finished by then - nothing of the later day is seen.
   ESTIMATED: the option premium. No free source has the past premiums, so it is Black-Scholes with IV = the share's HV 20 x the
   usual IV / HV of the user's own logged calls. Strike = nearest usual strike step. Not checked: bid-ask, IV cost, index calls.
   Second source, "Dhan · 6 months": the real 1-minute premiums and IV of Dhan's Data API (paid plan, token kept by the Android app -
   DhanData.java). Everything downloaded stays in this phone's IndexedDB, so a run can go on where it stopped and be repeated later. */
(function fnoBacktest() {
  const F = window.mzFno && window.mzFno._bt; if (!F) return;
  const KEY = "fnoBt", KEYD = "fnoBtD", V = 2, SCAN_FROM = "09:30", SCAN_TO = "14:45", SQ = "15:15";
  const S = { busy: "", stop: false, msg: "", err: "", errD: "", chk: null, rule: 0, view: 0 };
  const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const r2 = v => Math.round(v * 100) / 100, zip = x => x && [x.nf ? null : x.u, x.at, x.both, x.t1hit ? 1 : 0];
  const nap = ms => new Promise(r => setTimeout(r, ms));
  // the last results (24-Dec-2026: in IndexedDB, 6 months of calls do not fit into localStorage); RES = the copy in memory
  const RES = {}, load = k => { const j = RES[k || KEY]; return j && j.v === V ? j : null; };
  const day = t => F.day(t), hm = t => F.hm(t);
  // usual strike steps by price (NSE's own steps per share are not in this data) - ESTIMATED
  const stepOf = p => p < 50 ? 1 : p < 250 ? 2.5 : p < 500 ? 5 : p < 1000 ? 10 : p < 2500 ? 20 : p < 5000 ? 50 : 100;
  function bs(type, s, k, T, v) {
    if (!(T > 0)) return Math.max(0, type === "CE" ? s - k : k - s);
    const q = Math.sqrt(T), d1 = (Math.log(s / k) + (F.RISK_FREE + v * v / 2) * T) / (v * q), d2 = d1 - v * q, disc = k * Math.exp(-F.RISK_FREE * T);
    return type === "CE" ? s * F.nCdf(d1) - disc * F.nCdf(d2) : disc * F.nCdf(-d2) - s * F.nCdf(-d1);
  }
  const iso = d => d.toISOString().slice(0, 10);
  // stock options expire on the last Tuesday of the month (till August 2025: the last Thursday); when the market was closed that day, the trading day before it
  function expiries(from, sessions) {
    const out = [], a = new Date(from + "T00:00:00Z"), last = sessions[sessions.length - 1], set = new Set(sessions);
    for (let i = 0; i < 4; i++) {
      const e = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + i + 1, 0)), wd = iso(e) < "2025-09-01" ? 4 : 2; while (e.getUTCDay() !== wd) e.setUTCDate(e.getUTCDate() - 1);
      while (iso(e) <= last && !set.has(iso(e)) && iso(e) > sessions[0]) e.setUTCDate(e.getUTCDate() - 1);
      if (iso(e) >= from) out.push(iso(e));
    }
    return out;
  }
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const nse = d => `${d.slice(8)}-${MON[+d.slice(5, 7) - 1]}-${d.slice(0, 4)}`;
  const yrs = (exp, t) => (Date.parse(exp + "T10:00:00Z") / 1000 - t) / (365 * 86400), dte = (exp, d) => Math.round((Date.parse(exp) - Date.parse(d)) / 86400000);

  function optionAt(side, a, spot, t, d, iv, exps) {
    const type = side === -1 ? "PE" : "CE", st = stepOf(spot), k = Math.round(spot / st) * st, first = dte(exps[0], d) <= 1 && exps[1] ? 1 : 0;
    const make = exp => { const T = yrs(exp, t), p = F.tick(bs(type, spot, k, T, iv / 100)); if (!(p > 0)) return null;
      const g = F.at(t, () => F.greeks(type, spot, k, nse(exp), iv)), o = { exp, k, type, p, thp: g ? -g.theta / p * 100 : null };
      return Object.assign(o, F.optLevels(p, g, a, spot)); };
    let o = make(exps[first]); if (o && o.thp > F.PICK.THETA_MAX_PCT && exps[first + 1]) o = make(exps[first + 1]) || o;
    return o;
  }
  // ---- what happened after the call, for three ways of trading it (23-Dec-2026, the user: a call that touches T1 and then falls to
  // SL is a loss for whoever waited for T2, yet it was counted as T1 - and calls that went on to T2 as T2: no one can have both) ----
  //   0 = everything booked at T1 · 1 = after T1 the SL moves to the entry, T2 awaited · 2 = SL stays, T2 awaited
  const RULES = ["Book at T1", "SL to entry, wait T2", "SL stays, wait T2"];
  function track(o, two) {
    const R = o.p - o.sl, n = two ? 1 : 0, t1 = two ? F.tick(o.p + 2 * R) : o.t1, t2 = two ? F.tick(o.p + 3 * R) : o.t2, u = [null, null, null]; let hit = false, both = 0;
    const set = (i, st, x, k) => { if (!u[i]) u[i] = [st, r2(k != null ? k : (x - o.p) / R), r2(x - o.p)]; };
    return {
      // one candle / minute (premium's low, high); true = nothing left open. The low is looked at first.
      // jump (25-Dec-2026): the premium can jump over a price between two minutes - a whole minute below the SL is sold at that minute's
      // high, a whole minute above the target at its low (before, both were taken at the very price: the SL looked better than it is)
      bar(lo, hi, jump) {
        const dn = x => jump && hi < x ? hi : x, up = x => jump && lo > x ? lo : x, K = (x, y, k) => x === y ? k : null, e0 = dn(o.p), s0 = dn(o.sl), a = up(t1), b = up(t2);
        if (lo <= o.sl) { if (hi >= (hit ? t2 : t1)) both = 1; if (hit) set(1, "ENTRY", e0, K(e0, o.p, 0)); [0, 1, 2].forEach(i => set(i, "SL", s0, K(s0, o.sl, -1))); return true; }
        if (hit && lo <= o.p) set(1, "ENTRY", e0, K(e0, o.p, 0));
        if (hi >= t1) { hit = true; set(0, "T1", a, K(a, t1, 1 + n)); }
        if (hi >= t2) { [1, 2].forEach(i => set(i, "T2", b, K(b, t2, 2 + n))); return true; }
        return false;
      },
      end(x, at) { if (x != null) [0, 1, 2].forEach(i => set(i, "15:15", x)); return { u, at, both, t1hit: hit }; }
    };
  }
  // premium worked out from the share's candles
  function follow(o, side, iv, t0, d, bars, two) {
    const T = track(o, two), sec = bars.sec, prem = (s, t) => bs(o.type, s, o.k, yrs(o.exp, t), iv / 100); let last = o.p;
    for (const b of bars) {
      if (b.t < t0) continue; if (day(b.t) !== d) break;
      if (hm(b.t) >= SQ) return T.end(prem(b.o != null ? b.o : b.c, b.t), SQ);
      const m = b.t + sec / 2; if (T.bar(prem(side === 1 ? b.l : b.h, m), prem(side === 1 ? b.h : b.l, m))) return T.end(null, hm(b.t + sec));
      last = prem(b.c, b.t + sec);
    }
    return T.end(last, SQ);
  }

  async function yah(sym, iv) {
    for (let k = 0; k < 3; k++) { if (S.stop) throw new Error("stopped"); const b = await F.yahoo(sym, iv, "60d").catch(() => null); if (b) return b; await nap(1200 * (k + 1)); }
    return null;
  }
  async function pool(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length && !S.stop) await fn(list[i++]); })); if (S.stop) throw new Error("stopped"); }
  const say = m => { m = (S.pre || "") + m; S.msg = m; const e = document.getElementById("fnoBtMsg"); if (e) e.textContent = m; };

  // ---------- every scan of every past day, with the Screener's own rules ----------
  // H: symbol -> { by: day -> { i0, i1 }, at(i), win(day, i0, j) }; one(c) gets every call the scan made (its first time that day)
  const num2 = v => v == null || !isFinite(v) ? null : r2(v);
  const wrap = b => { const by = new Map(); b.forEach((x, i) => { const d = day(x.t); let r = by.get(d); if (!r) by.set(d, r = { i0: i, i1: i }); r.i1 = i; }); return { by, at: i => b[i], win: (d, i0, j) => b.slice(i0, j) }; };
  function sessions(nifty) { const nd = new Map(); nifty.forEach((x, i) => { const d = day(x.t); if (!nd.has(d)) nd.set(d, i); }); return { nd, sess: [...nd.keys()] }; }
  async function scans(H, nifty, nd, sess, test, count, one, mem) {      // mem(share, day) = was it in F&O that day?
    let n = 0; const seen = new Set();
    for (const d of test) {
      const d0 = sess[Math.max(0, sess.indexOf(d) - 21)], ni0 = nd.get(d0), base = nd.get(d);
      for (let q = 0; q < 25; q++) {
        const nb = nifty[base + q]; if (!nb || day(nb.t) !== d) break;
        const T = nb.t, h = hm(T); if (h < SCAN_FROM || h > SCAN_TO) continue;
        // the share list as NSE would have shown it at that moment
        const list = [];
        H.forEach((x, s) => { if (mem && !mem(s, d)) return; const r = x.by.get(d); if (!r || r.i0 < 1) return; let j = r.i0, b = x.at(j), hi = -Infinity, lo = Infinity; const op = b.o;
          while (b.t < T) { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); if (++j > r.i1) return; b = x.at(j); }
          if (b.t !== T || j === r.i0) return;
          const p = x.at(j - 1), lp = b.o != null ? b.o : p.c, pc = x.at(r.i0 - 1).c;
          list.push({ symbol: s, lastPrice: lp, open: op, dayHigh: Math.max(hi, lp), dayLow: Math.min(lo, lp), previousClose: pc, pChange: (lp / pc - 1) * 100, j }); });
        const J = new Map(list.map(x => [x.symbol, x.j]));
        const out = F.at(T, () => { const nf = F.niftyBias(nifty.slice(ni0, base + q));
          return F.prefilter(list, F.PER).map(c => { const x = H.get(c.symbol), r0 = x.by.get(d0); return { q: c, a: F.tenChecks(x.win(d, r0 ? r0.i0 : 0, J.get(c.symbol)), nf, c.side) }; }); });
        const med = F.hvMedian(out);
        out.filter(x => x.a && x.a.go === "now").sort((x, y) => (y.a.score - x.a.score) || (Math.abs(y.q.ch) - Math.abs(x.q.ch))).slice(0, F.TOP).forEach(x => {
          if (!(x.a.hv > 0)) return;
          const lp = x.q.lp, st = stepOf(lp), key = `${d}|${x.q.symbol}|${Math.round(lp / st) * st}|${x.q.side}`; if (seen.has(key)) return; seen.add(key);      // decided at its first call, like the Log
          const rsi = x.a.chk.find(c => c.k === "rsi"), nfC = x.a.chk.find(c => c.k === "nifty");
          one({ d, t: T, h, s: x.q.symbol, side: x.q.side, lp, a: x.a, f: { sc: x.a.score, rs: num2(x.a.rsi), rv: num2(x.a.rv), hv: num2(x.a.hv), hm: num2(med > 0 ? x.a.hv / med : null), ch: num2(x.q.side * x.q.ch), nf: nfC && nfC.ok != null ? +nfC.ok : null }, two: med > 0 && x.a.hv >= med,
            pre: h >= F.AG.FNO_FROM && h < F.AG.FNO_TO && !!rsi && rsi.ok === true && x.a.score >= F.PICK.SCORE_MIN && !x.a.block });
        });
        if (++n % 4 === 0) { say(`Checking ${d.slice(8)}-${d.slice(5, 7)} · ${count()} ⭐ call(s) so far`); await nap(0); if (S.stop) throw new Error("stopped"); }
      }
    }
  }
  const lotOf = (lots, s, d) => (typeof lots === "function" ? lots(s, d) : lots[s]) || null;
  const rowOf = (c, lots, one, two) => ({ d: c.d, h: c.h, s: c.s, k: c.o.k, y: c.o.type, x: c.o.exp, e: c.o.p, sl: c.o.sl, t1: c.o.t1, t2: c.o.t2, lot: lotOf(lots, c.s, c.d), a: zip(one), b: zip(two), f: c.f });
  // the real ⭐ calls of the Log on the same days (R with everything booked at T1), to see how near the backtest is (shares only)
  function realLog(test) { const log = {}; F.logLoad().filter(e => e.src === "scr" && !e.idx && (e.pk || e.ds) && test.includes(e.day)).forEach(e => { const L = log[e.day] || (log[e.day] = [0, 0, 0, 0]), i = e.ds ? 2 : 0; L[i]++; if (e.r != null) L[i + 1] = r2(L[i + 1] + (e.t1hit || /^T[12]$/.test(e.status) ? (e.ds ? 2 : 1) : e.r)); }); return log; }
  const names = async () => (await F.listOf("SECURITIES IN F&O")).map(x => x.symbol);
  async function job(kind, ek, fn) {
    if (S.busy || !F.native()) return;
    Object.assign(S, { busy: kind, stop: false }); S[ek] = ""; say("…"); F.redraw();
    let lock = null; try { lock = await navigator.wakeLock.request("screen"); } catch (e) {}
    try { await fn(); } catch (e) { S[ek] = e.message === "stopped" ? "Stopped" : String(e && e.message || e); }
    finally { S.pre = ""; S.left = null; S.slow = 0; S.held = 0; px = ""; S.strict = false; S.busy = ""; S.msg = ""; if (lock) lock.release().catch(() => {}); F.redraw(); }
  }
  const keep = async (k, res, ek) => { RES[k] = res; try { await dbPut("r|" + k, res); localStorage.removeItem(k); } catch (e) { S[ek] = "not saved on the phone: " + (e && e.message || e); } F.saved(); };

  const run = () => job("y", "err", async () => {
    say("NSE's F&O list…");
    const syms = await names(), H = new Map(); let done = 0, miss = 0;
    const nifty = await yah("^NSEI", "15m"); if (!nifty) throw new Error("Yahoo gave no Nifty candles");
    await pool(syms, 3, async s => { const b = await yah(s + ".NS", "15m"); done++; say(`Candles ${done}/${syms.length}`); if (b) H.set(s, wrap(b)); else miss++; });
    const { nd, sess } = sessions(nifty), today = day(Date.now() / 1000), warm = sess.length >= 50 ? 20 : 12;      // the live scan reads one month of candles
    const test = sess.slice(warm).filter(d => d < today);
    if (!test.length) throw new Error("Yahoo gave only " + sess.length + " days of candles");
    // IV = HV 20 x the middle IV / HV of the real Screener calls in the Log
    const ra = F.logLoad().filter(e => e.src === "scr" && !e.ds && !e.idx && e.iv > 0 && e.hv > 0).map(e => e.iv / e.hv).sort((a, b) => a - b);
    const ivk = ra.length >= 5 ? ra[Math.floor(ra.length / 2)] : 1, calls = [], ex = new Map(test.map(d => [d, expiries(d, sess)]));
    await scans(H, nifty, nd, sess, test, () => calls.length, c => { if (!c.pre) return;
      c.iv = c.a.hv * ivk; c.o = optionAt(c.side, c.a, c.lp, c.t, c.d, c.iv, ex.get(c.d));
      if (c.o && c.o.sl && c.o.lv === "greeks" && c.o.thp != null && c.o.thp <= F.PICK.THETA_MAX_PCT) { delete c.a; calls.push(c); } });
    // after the call: 5-min candles of the shares that had one (else their 15-min candles)
    const cs = [...new Set(calls.map(c => c.s))], M = new Map(); let k5 = 0, no5 = 0;
    const b15 = s => { const x = H.get(s), b = []; x.by.forEach(r => { for (let i = r.i0; i <= r.i1; i++) b.push(x.at(i)); }); b.sec = 900; return b; };
    await pool(cs, 3, async s => { let b = await yah(s + ".NS", "5m"); k5++; say(`Results ${k5}/${cs.length}`); if (b) b.sec = 300; else { b = b15(s); no5++; } M.set(s, b); });
    const lots = await F.lots().catch(() => ({}));
    const rows = calls.map(c => { let b = M.get(c.s); if (b.sec === 300 && !b.some(x => x.t === c.t)) b = b15(c.s);
      return rowOf(c, lots, follow(c.o, c.side, c.iv, c.t, c.d, b, false), c.two ? follow(c.o, c.side, c.iv, c.t, c.d, b, true) : null); });
    await keep(KEY, { v: V, at: Date.now(), days: test, n: H.size, miss, ivk: r2(ivk), ivn: ra.length, no5, rows, log: realLog(test) }, "err");
  });

  // =============== Dhan · 6 months, real premiums ===============
  const DH_GAP = 230, DH_DAYS = 183;      // Dhan's limit: 5 requests a second; 6 months
  // ---- everything downloaded stays on the phone (IndexedDB "mzDhan") ----
  let dbP = null, px = "";      // px = "5" while the 5-year check runs: its downloads have their own names and are thrown away part by part
  const db = () => dbP || (dbP = new Promise((ok, no) => { const r = indexedDB.open("mzDhan", 1); r.onupgradeneeded = () => r.result.createObjectStore("d"); r.onsuccess = () => ok(r.result); r.onerror = () => { dbP = null; no(r.error); }; }));
  const dbGet = async k => { const d = await db(); return new Promise((ok, no) => { const q = d.transaction("d").objectStore("d").get(k); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
  const dbPut = async (k, v) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("d", "readwrite"); t.objectStore("d").put(v, k); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error("phone storage full")); }); };
  // results of an earlier run; one still in localStorage is moved over (that frees its space there)
  const ready = (async () => { await null; for (const k of F.native() ? [KEY, KEYD] : []) { try {
    const c = await dbGet("r|" + k); if (c && !RES[k]) RES[k] = c;
    const t = localStorage.getItem(k); if (t) { const j = JSON.parse(t); if (j && !RES[k]) { await dbPut("r|" + k, j); if (!RES[k]) RES[k] = j; } localStorage.removeItem(k); }
  } catch (e) {} } if (F.native()) { await load5().catch(() => {}); await rejumpAll().catch(() => {}); } if (RES[KEY] || RES[KEYD] || Object.keys(cur5()).length) F.redraw(); })();
  const dbKeys = async (a, b) => { const d = await db(); return new Promise((ok, no) => { const q = d.transaction("d").objectStore("d").getAllKeys(IDBKeyRange.bound(a, b || a + "\uffff")); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
  const dbDel = async L => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("d", "readwrite"), o = t.objectStore("d"); L.forEach(k => o.delete(k)); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); }); };
  // ---- requests: one every DH_GAP ms; "wait" answers are asked again ----
  let slot = 0;
  const turn = async () => { const w = Math.max(0, slot - Date.now()); slot = Date.now() + w + (S.gap == null ? DH_GAP + (S.slow || 0) : S.gap); if (w) await nap(w); };
  const FATAL = /DH-90[12]|DH-808|DH-809|DH-810|DH-806|no token/;
  const errOf = r => { let j = null; try { j = JSON.parse(r.t); } catch (e) {} const d = j && (j.errorCode ? j : j.data && typeof j.data === "object" ? j.data : null), code = d && d.errorCode || (j && j.data && Object.keys(j.data)[0]) || "";
    return `Dhan ${r.s ? "HTTP " + r.s : ""} ${/^\d{3}$/.test(code) ? "DH-" + code : code} ${d && (d.errorMessage || d[code]) || (r.s ? "" : r.t)}`.replace(/\s+/g, " ").trim(); };
  // 24-Dec-2026: in the 5-year check all requests wait together until it goes on (up to 2 hours); the real reason is shown
  let holdP = null;
  const hold = e => holdP || (holdP = (async () => { S.held = (S.held || 0) + 1; if (S.held > 240) throw Object.assign(new Error(e), { fatal: true });
    for (let w = 30; w > 0; w--) { if (S.stop) throw new Error("stopped"); say(`${/429|904|805/.test(e) ? "Dhan: too many requests" : "No answer (" + e.replace(/^Dhan\s*/, "").slice(0, 70) + ")"} · again in ${w} s`); await nap(S.gap == null ? 1000 : 0); } })().finally(() => { holdP = null; }));
  async function dh(what, body) {
    let e = "", net = false;
    for (let k = 0; k < 5; k++) {
      if (holdP) await holdP;
      if (S.stop) throw new Error("stopped");
      await turn(); const r = await F.callT(34000, "dhanGet", what, body ? JSON.stringify(body) : "");
      if (r && r.s === 200) { try { const j = JSON.parse(r.t); S.held = 0; S.bad5 = 0; return j; } catch (x) { e = "Dhan sent an unreadable answer"; continue; } }
      e = errOf(r || { s: 0, t: "no answer" }); net = !r || !r.s || r.s === 429 || /DH-904|DH-805/.test(e); if (S.strict && (r && r.s === 429 || /DH-904|DH-805/.test(e))) S.slow = Math.min(800, (S.slow || 0) + 20);
      const x = new Error(e); x.fatal = FATAL.test(e) || (r && r.s === 401); if (x.fatal) throw x;
      if (r && r.s && r.s !== 429 && r.s < 500 && !/DH-904|DH-805/.test(e)) throw x;      // a wrong request does not get better by asking again
      if (S.strict && net && k >= 2) { await hold(e); k = -1; continue; }
      await nap(1500 * (k + 1)); 
    }
    // the 5-year check runs for hours: a lost connection must stop it (it goes on later), not leave shares out
    const x = new Error(e); if (S.strict) { S.bad5 = (S.bad5 || 0) + 1; if (S.bad5 > 20) x.fatal = true; }      // 21 server errors in a row throw x;
  }
  const add = (d, n) => iso(new Date(Date.parse(d) + n * 86400000));
  // Dhan's id of every NSE share (its public list), kept for 7 days
  async function ids() {
    const c = await dbGet("ids").catch(() => null); if (c && Date.now() - c.at < 7 * 864e5) return c.m;
    say("Dhan's share list…"); const r = await F.callT(180000, "dhanGet", "list", ""); if (!r || r.s !== 200) throw new Error("Dhan's share list: " + (r && r.s ? "HTTP " + r.s : r && r.t || "no answer"));
    const L = r.t.split("\n"), H = L[0].split(",").map(x => x.trim()), iS = H.indexOf("SEM_SMST_SECURITY_ID"), iN = H.indexOf("SEM_TRADING_SYMBOL"), iR = H.indexOf("SEM_SERIES"); if (iS < 0 || iN < 0) throw new Error("Dhan's share list has a new layout");
    const m = {}; L.slice(1).forEach(l => { const f = l.split(","); if (f.length > Math.max(iS, iN) && (iR < 0 || f[iR].trim() === "EQ" || !m[f[iN].trim()])) m[f[iN].trim()] = f[iS].trim(); });
    if (Object.keys(m).length < 500) throw new Error("Dhan's share list is not complete"); await dbPut("ids", { at: Date.now(), m }); return m;
  }
  // 15-min candles, at most 90 days a request; a finished stretch is asked only once
  async function candles(id, seg, ins, from, to) {
    const parts = [];
    const N80 = 80 * 86400000, a0 = iso(new Date(Math.floor(Date.parse(from) / N80) * N80));      // fixed stretches, so a later run finds them again
    for (let a = a0; a < to; a = add(a, 80)) { const b = add(a, 80) < to ? add(a, 80) : to, k = `${px}c|${seg}|${id}|${a}|${b}`; let x = await dbGet(k);
      if (!x) { const j = await dh("intraday", { securityId: id, exchangeSegment: seg, instrument: ins, interval: "15", oi: false, fromDate: a, toDate: b }).catch(e => { if (px && !e.fatal && e.message !== "stopped") return {}; throw e; }), g = j.data && j.data.timestamp ? j.data : j;
        x = ["timestamp", "open", "high", "low", "close", "volume"].map(f => Float64Array.from(g[f] || [])); if (x[0].length) await dbPut(k, x); }
      parts.push(x); }
    const n = parts.reduce((s, p) => s + p[0].length, 0), A = Array.from({ length: 6 }, () => new Float64Array(n)); let i = 0, last = 0;
    parts.forEach(p => { for (let k = 0; k < p[0].length; k++) { if (p[0][k] <= last) continue; const h = hm(p[0][k]); if (h < "09:15" || h > "15:29") continue; last = p[0][k]; for (let f = 0; f < 6; f++) A[f][i] = p[f][k]; i++; } });
    return A.map(x => x.subarray(0, i));
  }
  const barAt = (A, i) => ({ t: A[0][i], o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: A[5][i] });
  function wrapT(A) {      // number arrays (small in memory); a day's window of candles is made once
    const by = new Map(); for (let i = 0; i < A[0].length; i++) { const d = day(A[0][i]); let r = by.get(d); if (!r) by.set(d, r = { i0: i, i1: i }); r.i1 = i; }
    let wd = "", w = null, w0 = 0;
    return { by, at: i => barAt(A, i), win(d, i0, j) { if (wd !== d || w0 !== i0) { const e = by.get(d).i1; w = []; for (let i = i0; i <= e; i++) w.push(barAt(A, i)); wd = d; w0 = i0; } return w.slice(0, j - i0); } };
  }
  // one day of 1-min premiums at a distance from the money ("ATM", "ATM-1"…): [timestamp, open, high, low, close, iv, strike, spot]
  const OF = ["timestamp", "open", "high", "low", "close", "iv", "strike", "spot"], cp = { ok: 0, bad: 0, last: "" };
  async function prem(id, d, type, code, off, fresh) {
    const k = `${px}o|${id}|${d}|${type}|${code}|${off}`, c = fresh ? null : await dbGet(k); if (c) return c;
    const b = { exchangeSegment: "NSE_FNO", interval: "1", securityId: id, instrument: "OPTSTK", expiryFlag: "MONTH", expiryCode: String(code), strike: off ? "ATM" + (off > 0 ? "+" : "") + off : "ATM", drvOptionType: type === "CE" ? "CALL" : "PUT",
      requiredData: ["open", "high", "low", "close", "iv", "volume", "strike", "spot"], fromDate: d, toDate: add(d, 1) };
    let j; try { j = await dh("rollingoption", b); } catch (e) { if (e.fatal || e.message === "stopped") throw e; cp.bad++; cp.last = e.message; if (!cp.ok && cp.bad >= (px ? 400 : 12)) throw new Error(e.message + " - on every option request"); return null; }
    const g = (j.data || j)[type.toLowerCase()] || {}, t = g.timestamp || [], ix = []; t.forEach((x, i) => { if (day(x) === d) ix.push(i); });
    const A = OF.map(f => Float64Array.from(ix, i => g[f] && g[f][i] != null ? g[f][i] : NaN)); cp.ok++;
    if (ix.length) await dbPut(k, A); return A;
  }
  // the option of one call: strike and premium at the scan time, SL / targets with the real IV, then the ⭐ checks the premium decides
  async function realOption(c, id, exps) {
    const type = c.side === -1 ? "PE" : "CE", first = dte(exps[0], c.d) <= 1 ? 2 : 1;
    const make = async code => { const A = await prem(id, c.d, type, code, 0); if (!A || !A[0].length) { c.why = A ? "empty" : "refused"; return null; }
      const i = A[0].findIndex(t => t >= c.t); if (i < 0 || A[0][i] > c.t + 300) { c.why = "notrade"; return null; }
      const p = A[1][i], k = A[6][i], spot = A[7][i] > 0 ? A[7][i] : c.lp, exp = exps[code - 1]; let iv = A[5][i]; if (iv > 0 && iv < 3) iv *= 100; if (!(p > 0 && k > 0 && iv > 0)) { c.why = "noiv"; return null; }
      const g = F.at(c.t, () => F.greeks(type, spot, k, nse(exp), iv)), sc = spot / c.lp;      // share candles and option data can differ after a split
      return Object.assign({ exp, code, k, type, p, iv, i, A, thp: g ? -g.theta / p * 100 : null, fit: p / bs(type, spot, k, yrs(exp, c.t), iv / 100) }, F.optLevels(p, g, { sl: c.a.sl * sc }, spot)); };
    let o = await make(first); if (o && o.thp > F.PICK.THETA_MAX_PCT && exps[first]) o = await make(first + 1) || o;
    return o;
  }
  // the same strike minute by minute; when the share moves on, its strike is found at ATM±1…3 (Dhan gives no more for shares)
  let flip = 1;      // set to -1 if Dhan counts ATM+1 downwards for puts
  async function strikeBars(o, id, d, over) {
    const m = new Map(), put = A => { for (let i = 0; i < A[0].length; i++) if (A[6][i] === o.k && !m.has(A[0][i])) m.set(A[0][i], [A[1][i], A[2][i], A[3][i], A[4][i]]); };
    put(o.A); const t0 = o.A[0][o.i], open = () => { const L = [], z = over ? over(m) : Infinity; for (let i = o.i; i < o.A[0].length; i++) if (hm(o.A[0][i]) <= SQ && o.A[0][i] <= z && !m.has(o.A[0][i])) L.push(o.A[6][i]); return L; };
    for (let n = 1; n <= 3; n++) for (const s of [-1, 1]) { const L = open(); if (!L.some(k => s < 0 ? k > o.k : k < o.k)) continue; 
      const f = o.type === "PE" ? flip : 1; let A = await prem(id, d, o.type, o.code, s * n * f);
      if (A && A[0].length && o.type === "PE") { const at = new Map(Array.from(o.A[0], (t, i) => [t, o.A[6][i]])), i = A[0].findIndex(t => at.has(t)); if (i >= 0 && (A[6][i] - at.get(A[0][i])) * s < 0) { flip = -f; put(A); A = await prem(id, d, o.type, o.code, s * n * flip); } }
      if (A) put(A); }
    const lost = []; for (let i = o.i; i < o.A[0].length; i++) if (!m.has(o.A[0][i]) && hm(o.A[0][i]) <= SQ) lost.push(o.A[0][i]);
    const b = [...m.entries()].filter(x => x[0] >= t0).sort((x, y) => x[0] - y[0]).map(([t, x]) => ({ t, o: x[0], h: x[1], l: x[2], c: x[3] })); b.lost = lost; return b;
  }
  // the minute after which nothing of the call is open any more, by the minutes known so far (more minutes can only make it earlier)
  const overAt = (o, two) => m => { const T = [track(o, false)].concat(two ? [track(o, true)] : []), on = T.map(() => true); for (const t of [...m.keys()].filter(t => t >= o.A[0][o.i]).sort((a, b) => a - b)) { if (hm(t) >= SQ) return t; const x = m.get(t); T.forEach((q, i) => { if (on[i] && q.bar(x[2], x[1])) on[i] = false; }); if (!on.some(Boolean)) return t; } return Infinity; };
  // real premium: SL looked at first in every minute; a long stretch without data before the end = NOT FOUND
  function walk(o, bars, two) {
    const T = track(o, two), nf = at => ({ nf: 1, at, both: 0 }), lost = t => bars.lost.filter(y => y < t).length > 10; let last = null;
    for (const b of bars) {
      if (hm(b.t) >= SQ) return lost(b.t) ? nf(hm(b.t)) : T.end(b.o, hm(b.t));
      if (T.bar(b.l, b.h, b !== bars[0])) return lost(b.t) ? nf(hm(b.t)) : T.end(null, hm(b.t));
      last = b;
    }
    return !last || hm(last.t) < "15:00" || lost(last.t) ? nf("") : T.end(last.c, hm(last.t));
  }
  const hasDhan = () => { try { return typeof MoltrixApp.dhanGet === "function"; } catch (e) { return false; } };
  const tok = () => { try { return JSON.parse(MoltrixApp.dhanStatus()); } catch (e) { return {}; } };

  // ---- 24-Dec-2026: the whole way of every call, for finding a set-up later ("7p|<first day>") ----
  // premium: Uint16, 3 a minute (high, low, close) from the entry minute to 15:20, in 1/1000 of the entry price; 0 = no trade known
  const PMIN = 15 * 60 + 20;
  function premPath(o, bars) { const m0 = +hm(bars[0].t).slice(0, 2) * 60 + +hm(bars[0].t).slice(3, 5), n = PMIN - m0 + 1, A = new Uint16Array(Math.max(0, n) * 3), q = x => Math.max(1, Math.min(65535, Math.round(x / o.p * 1000))); bars.forEach(b => { const i = Math.round((b.t - bars[0].t) / 60); if (i < n) { A[i * 3] = q(b.h); A[i * 3 + 1] = q(b.l); A[i * 3 + 2] = q(b.c); } }); return A; }
  // 25-Dec-2026: a part made before "jump" gets the same filling rule from its saved minutes; endings stay, only prices change
  function rejump(x, P) {
    const e = x.e, tol = e * 6e-4, n = P.length / 3, z = v => v * e / 1000, R = e - x.sl;
    [x.a, x.b].forEach((q, two) => { if (!q || !q[0]) return; const t1 = two ? F.tick(e + 2 * R) : x.t1, t2 = two ? F.tick(e + 3 * R) : x.t2;
      q[0].forEach(u => { if (!u || u[0] === "15:15") return; const dn = u[0] === "SL" || u[0] === "ENTRY", lv = u[0] === "SL" ? x.sl : u[0] === "ENTRY" ? e : u[0] === "T1" ? t1 : t2; let hit = u[0] !== "ENTRY";
        for (let m = 0; m < n; m++) { if (!P[m * 3]) continue; const h = z(P[m * 3]), l = z(P[m * 3 + 1]);
          if (hit && (dn ? l <= lv + tol : h >= lv - tol)) { const p = m > 0 && dn && h < lv - tol ? h : m > 0 && !dn && l > lv + tol ? l : lv; if (p !== lv) { u[1] = r2((p - e) / R); u[2] = r2(p - e); } break; }
          if (!hit && h >= t1 - tol) hit = true; } }); });
  }
  async function rejumpAll() { let n = 0; for (const a of Object.keys(G5.parts)) { const p = G5.parts[a]; if (p.j || !p.rows) continue; const W = await dbGet("7p|" + a); if (!W || W.prem.length !== p.rows.length) continue; p.rows.forEach((x, i) => { if (W.prem[i]) rejump(x, W.prem[i]); }); p.j = 1; await dbPut("7r|" + a, p); n++; } return n; }
  // share: Float32, SW a call = 24 × 15-min candles (open, high, low, close) from the call on, then open + close of the next 5 sessions; as a part of the call's price
  const SC = 24, SN = 5, SW = SC * 4 + SN * 2;
  function sharePath(H, sess, c, A, at) {
    A.fill(NaN, at, at + SW); const x = H.get(c.s), r = x.by.get(c.d); let j = r.i0; while (j <= r.i1 && x.at(j).t < c.t) j++;
    for (let i = 0; i < SC && j + i <= r.i1; i++) { const b = x.at(j + i), k = Math.round((b.t - c.t) / 900); if (k < SC) { A[at + k * 4] = b.o / c.lp; A[at + k * 4 + 1] = b.h / c.lp; A[at + k * 4 + 2] = b.l / c.lp; A[at + k * 4 + 3] = b.c / c.lp; } }
    const n = sess.indexOf(c.d); for (let i = 0; i < SN; i++) { const q = x.by.get(sess[n + 1 + i]); if (q) { A[at + SC * 4 + i * 2] = x.at(q.i0).o / c.lp; A[at + SC * 4 + i * 2 + 1] = x.at(q.i1).c / c.lp; } }
  }
  // all ⭐ calls of the days "test" with their real premiums; quick = no more requests for a call once it is over
  async function price(H, nifty, nd, sess, test, id, lots, quick, mem) {
    const C = [], all = [], ex = new Map(test.map(d => [d, expiries(d, sess)])), fit = [], ok = [], seen = new Set(), none = new Map(), why = {}; let k = 0, no = 0, ivx = 0;
    await scans(H, nifty, nd, sess, test, () => C.length, c => { if (c.pre) C.push(c); if (quick) all.push(c); }, mem);
    await pool(C, 4, async c => { const nd3 = none.get(c.s), skip = quick && nd3 && nd3.size >= 3 && (nd3.n = (nd3.n || 0) + 1) % 8 !== 0, o = skip ? null : await realOption(c, id[c.s], ex.get(c.d)); say(`Premiums ${++k}/${C.length} · ${ok.length} ⭐ call(s)`);
      if (quick && !skip) { if (o || !/^(empty|refused)$/.test(c.why)) none.set(c.s, new Set()); else { const D = none.get(c.s) || new Set(); D.add(c.d); none.set(c.s, D); } }      // three days in a row without any data: the share had no options then
      if (!o || !o.sl) { no++; c.st = "nf"; if (S.left && S.left.has(c.s)) why.left = (why.left || 0) + 1; const w = skip ? "skipped" : c.why || "other"; why[w] = (why[w] || 0) + 1; return; } fit.push(o.fit);
      if (o.lv !== "greeks" || o.thp == null || o.thp > F.PICK.THETA_MAX_PCT) { c.st = "th"; return; }
      if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) { ivx++; c.st = "iv"; return; } c.st = "ok";
      const b = await strikeBars(o, id[c.s], c.d, null); delete o.A; ok.push({ pp: quick ? premPath(o, b) : null, d: c.d, h: c.h, s: c.s, t: c.t, f: Object.assign(c.f, { iv: num2(o.iv / c.f.hv), th: num2(o.thp) }), o, one: walk(o, b, false), tw: c.two ? walk(o, b, true) : null }); });
    const L = ok.sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1)).filter(c => { const q = `${c.d}|${c.s}|${c.o.k}${c.o.type}`; return seen.has(q) ? false : seen.add(q); }), rows = L.map(c => rowOf(c, lots, c.one, c.tw)); let way = null;
    if (quick) { const A = new Float32Array(all.length * SW); all.forEach((c, i) => sharePath(H, sess, c, A, i * SW)); way = { v: 1, prem: L.map(c => c.pp), share: A, calls: all.map(c => ({ d: c.d, h: c.h, s: c.s, sd: c.side, lp: r2(c.lp), sl: c.a.sl ? Math.round(c.a.sl / c.lp * 1e5) / 1e5 : null, two: c.two ? 1 : 0, pre: c.pre ? 1 : 0, st: c.st || "", lot: lotOf(lots, c.s, c.d), left: S.left && S.left.has(c.s) ? 1 : 0, f: c.f })) }; }
    return { rows, fit, no, ivx, why, way };
  }
  const runD = () => job("d", "errD", async () => {
    Object.assign(cp, { ok: 0, bad: 0, last: "" });
    const today = day(Date.now() / 1000), from0 = add(today, -DH_DAYS), start = add(from0, -35); say("NSE's F&O list…");
    const syms = await names(), id = await ids(), H = new Map(); let done = 0, miss = 0;
    const N = await candles("13", "IDX_I", "INDEX", start, today), nifty = Array.from(N[0], (_, i) => barAt(N, i)); if (!nifty.length) throw new Error("Dhan gave no Nifty candles");
    await pool(syms, 4, async s => { let A = null; if (id[s]) A = await candles(id[s], "NSE_EQ", "EQUITY", start, today).catch(e => { if (e.fatal || e.message === "stopped") throw e; return null; }); done++; say(`Candles ${done}/${syms.length}`); if (A && A[0].length) H.set(s, wrapT(A)); else miss++; });
    const { nd, sess } = sessions(nifty), test = sess.slice(12).filter(d => d >= from0 && d < today); if (!test.length) throw new Error("Dhan gave only " + sess.length + " days of candles");
    const { rows, fit, no, ivx } = await price(H, nifty, nd, sess, test, id, await F.lots().catch(() => ({})), false);
    fit.sort((a, b) => a - b);
    await keep(KEYD, { v: V, real: 1, at: Date.now(), days: test, n: H.size, miss, no, ivx, fit: fit.length ? r2(fit[Math.floor(fit.length / 2)]) : null, rows, log: realLog(test) }, "errD");
  });
  // =============== Dhan · 5 years (24-Dec-2026): is the Study's rule true on days it was not made from? ===============
  // The rule was chosen on 24-Jun → 23-Oct-2026 and is FIXED here; only days before 24-Jun-2026 are used, newest part first.
  // A part = 80 days; its rows are kept ("5r|<first day>"), its candles and premiums are thrown away, so the phone does not fill up.
  const RULE5 = { txt: [["Theta % a day", "< 1.73"], ["SL % of premium", "≥ 10"]], k: "a", q: 1, on: x => x.f && x.f.th < 1.73 && r2((x.e - x.sl) / x.e * 100) >= 10 }, END5 = "2026-06-24", END7 = "2026-12-24";      // END7: the new run goes on to 23-Dec-2026
  const P80 = 80, al80 = d => iso(new Date(Math.floor(Date.parse(d) / (P80 * 864e5)) * P80 * 864e5)), G5 = { parts: {}, old: {}, all: 0 };
  function parts5() { const L = [], first = add(al80(add(day(Date.now() / 1000), -5 * 365 + 5)), 2 * P80); for (let a = al80(add(END7, -1)); a >= first; a = add(a, -P80)) L.push(a); return L; }
  const old5 = () => parts5().filter(a => a < END5), upto5 = p => Object.assign({}, p, { days: p.days.filter(d => d < END5), rows: p.rows.filter(x => x.d < END5) });
  // 24-Dec-2026: "7r|" = made with the shares that were really in F&O that month and their lots then (data/fno-lists.json, from NSE's
  // own daily files); "5r|" = the earlier run with today's list, shown till the new one is complete
  const load5 = async () => { for (const [q, o] of [["7r|", G5.parts], ["5r|", G5.old]]) for (const k of await dbKeys(q)) if (!o[k.slice(3)]) o[k.slice(3)] = await dbGet(k); };
  const cur5 = () => { const full = (o, L) => L.every(a => o[a]); return full(G5.parts, parts5()) || !full(G5.old, old5()) ? G5.parts : G5.old; };
  // a share's name then -> Dhan's name now (only names; a merged company has no candles any more)
  const NOWN = { CADILAHC: "ZYDUSLIFE", MOTHERSUMI: "MOTHERSON", LTI: "LTM", LTIM: "LTM", SRTRANSFIN: "SHRIRAMFIN", PVR: "PVRINOX", "L&TFH": "LTF", "MCDOWELL-N": "UNITDSPR", GMRINFRA: "GMRAIRPORT", ZOMATO: "ETERNAL", TATAMOTORS: "TMPV", ICICIPRULI: "ICICILIFE", IBULHSGFIN: "SAMMAANCAP", AMARAJABAT: "ARE&M", PEL: "PIRAMALFIN" };
  let LISTS = null; async function lists() { if (LISTS) return LISTS; const r = await fetch("data/fno-lists.json", { cache: "no-cache" }); if (!r.ok) throw new Error("F&O share lists: HTTP " + r.status); const j = await r.json(); if (!j || !j.m || Object.keys(j.m).length < 50) throw new Error("The F&O share lists are not complete"); return LISTS = j; }
  const run5 = () => job("5", "err5", async () => {
    px = "5"; S.strict = true; await dbDel(await dbKeys("6r|")); await load5(); const L = parts5(), id = await ids(); say("F&O share lists…"); const LM = (await lists()).m, mon = d => (LM[d.slice(0, 7)] || { s: {} }).s, idOf = x => id[NOWN[x]] || id[x], mem = (x, d) => x in mon(d), lots = (x, d) => mon(d)[x]; { const M = Object.keys(LM).sort(), now = LM[M[M.length - 1]].s; S.left = new Set(M.flatMap(m => Object.keys(LM[m].s)).filter(x => !(x in now) && !((NOWN[x] || "") in now))); }
    say("Nifty…"); const N = await candles("13", "IDX_I", "INDEX", add(L[L.length - 1], -P80), END7), nifty = Array.from(N[0], (_, i) => barAt(N, i)), { nd, sess } = sessions(nifty); if (sess.length < 250) throw new Error("Dhan gave only " + sess.length + " days of Nifty candles");
    const gap = sess.findIndex((d, i) => i && Date.parse(d) - Date.parse(sess[i - 1]) > 10 * 864e5); if (gap > 0) throw new Error(`Nifty candles missing after ${sess[gap - 1]}`);
    for (let i = 0; i < L.length; i++) { const a = L[i]; if (G5.parts[a]) continue;
      S.pre = `Part ${i + 1}/${L.length} · ${MON[+a.slice(5, 7) - 1]}-${a.slice(0, 4)} · `; S.bad5 = 0; Object.assign(cp, { ok: 0, bad: 0, last: "" });
      {
        const H = new Map(); let done = 0, miss = 0; const e80 = add(a, P80), end = e80 > END7 ? END7 : e80, test = sess.filter((d, n) => n >= 21 && d >= a && d < end);
        const syms = [...new Set(test.flatMap(d => Object.keys(mon(d))))].sort(), ids6 = Object.fromEntries(syms.map(x => [x, idOf(x)])); if (test.length && syms.length < 50) throw new Error("No F&O list for " + a);
        await pool(syms, 4, async s => { const A = ids6[s] ? await candles(ids6[s], "NSE_EQ", "EQUITY", add(a, -P80), end) : null; say(`Candles ${++done}/${syms.length}`); if (A && A[0].length) H.set(s, wrapT(A)); else miss++; });
        if (H.size < 50) throw Object.assign(new Error("candles of only " + H.size + " shares"), { fatal: true });
        const p = await price(H, nifty, nd, sess, test, ids6, lots, true, mem); p.fit.sort((x, y) => x - y);
        const res = { v: 1, j: 1, a, days: test, n: H.size, miss, no: p.no, why: p.why, ivx: p.ivx, fit: p.fit.length ? r2(p.fit[Math.floor(p.fit.length / 2)]) : null, rows: p.rows };
        p.way.a = a; await dbPut("7p|" + a, p.way); await dbPut("7r|" + a, res); G5.parts[a] = res; if (window.mzSetup) mzSetup.partDone();
        await dbDel((await dbKeys("5o|")).concat((await dbKeys("5c|NSE_EQ|")).filter(k => k.split("|")[3] >= a))); F.redraw();
      }
    }
  });
  // 🩺 how much of the old option data does Dhan have? 4 old days, the ATM call of every 4th share + shares that have left F&O
  const GONE = ["BATAINDIA", "PVRINOX", "UBL", "ABBOTINDIA", "MRF", "APOLLOTYRE", "DEEPAKNTR", "ESCORTS"], OLDD = ["2022-08-10", "2023-08-09", "2024-08-07", "2025-02-05"];
  const probe5 = () => job("5", "err5", async () => {
    px = "5"; S.strict = true; const id = await ids(), syms = (await dbGet("5syms")) || await names(), pick = syms.filter((x, i) => i % 4 === 0 && id[x]), gone = GONE.filter(x => id[x]), out = []; Object.assign(cp, { ok: 1, bad: 0, last: "" });
    let k = 0; const all = OLDD.length * (pick.length + gone.length);
    for (const d of OLDD) for (const [name, L] of [["today's list", pick], ["left F&O", gone]]) { const o = { d, name, n: L.length, data: 0, ref: 0, use: 0, of: 0 };
      await pool(L, 4, async s => { const A = await prem(id[s], d, "CE", 1, 0, true); say(`Old data ${++k}/${all}`); if (!A) { o.ref++; return; } if (!A[0].length) return; o.data++;
        for (const h of ["10:00", "11:00", "12:00", "13:00", "14:00"]) { o.of++; const i = A[0].findIndex(t => hm(t) >= h); if (i >= 0 && +hm(A[0][i]).replace(":", "") - +h.replace(":", "") <= 5 && A[1][i] > 0 && A[5][i] > 0) o.use++; } }); out.push(o); }
    await dbDel(await dbKeys("5o|")); S.probe = { out, last: cp.last };
  });
  const probeBox = () => { const Q = S.probe; if (!Q) return ""; const pc = (a, b) => b ? Math.round(a / b * 100) + " %" : "-";
    return `<div class="fSub">🩺 Old data</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Shares</th><th>With data</th><th>Refused</th><th>Usable</th></tr></thead><tbody>${Q.out.map(o => `<tr><td class="btN">${o.d.split("-").reverse().join("-")}<br><small>${o.name}</small></td><td>${o.n}</td><td>${o.data}</td><td>${o.ref}</td><td>${pc(o.use, o.of)}</td></tr>`).join("")}</tbody></table></div>${Q.last ? `<small>${esc(Q.last)}</small>` : ""}`; };
  function sum5(P) {      // P = the finished parts: per year and in all, after charges
    const X = P.flatMap(p => p.rows).filter(x => x.f && x.lot > 0 && x.e > x.sl), dy = X.map(x => x.d), Y = [...new Set(P.flatMap(p => p.days).map(d => d.slice(0, 4)))].sort().reverse(), nd = y => P.reduce((n, p) => n + p.days.filter(d => !y || d.slice(0, 4) === y).length, 0);
    const val = (k, q) => X.map(x => { const a = x[k]; if (!a || !a[0]) return null; const u = a[0][q], m = u[2] * x.lot - cost(x.e, x.e + u[2], x.lot); return [m, m / ((x.e - x.sl) * x.lot)]; });
    const V = val(RULE5.k, RULE5.q), W = val("a", 2), all = X.map((_, i) => i), rl = all.filter(i => RULE5.on(X[i])), f = (ix, v) => [["All", score(ix, v, dy), nd()]].concat(Y.map(y => [y, score(ix.filter(i => dy[i].slice(0, 4) === y), v, dy), nd(y)]));
    const w = rl.filter(i => V[i]), pv = w.reduce((n, i) => n + X[i].e * X[i].lot, 0) / (w.length || 1), rule = f(rl, V), t = rule[0][1];
    return { rule, now: f(all, W), room: pv ? t.m / pv * 100 : 0, ok: t.n < 100 ? "few" : t.r <= 0 ? "no" : t.t >= 2 ? "yes" : "weak", noLot: P.reduce((n, p) => n + p.rows.filter(x => !(x.lot > 0)).length, 0) };
  }
  function tile5(rd) { if (rd || !F.native()) return ""; const n = Object.keys(cur5()).length, m = (cur5() === G5.old ? old5() : parts5()).length; return S.busy === "5" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${n ? `${Math.min(n, m)}/${m} parts` : "Not run yet"}</span><small>rule check · real premium</small>`; }
  function page5() {
    const C = cur5(), old = C === G5.old, L = old ? old5() : parts5(), nn = parts5().filter(a => G5.parts[a]).length, P = L.filter(a => C[a] && a < END5).map(a => upto5(C[a])), full = L.every(a => C[a]), dm = d => d.split("-").reverse().join("-");
    const c = s => s.n ? `<td>${s.n}</td>` : "<td>0</td>", tab = (T, title) => `<div class="fSub">${title}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>a day</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${T.map(([n, s, d]) => `<tr><td>${n}</td>${c(s)}<td>${d ? (s.n / d).toFixed(1) : "-"}</td>${s.n ? `<td class="${cls(s.r)}">${sg2(s.r)}</td><td class="${cls(s.m)}">${inr(s.m)}</td><td>${s.t.toFixed(1)}</td>` : "<td>-</td><td>-</td><td>-</td>"}</tr>`).join("")}</tbody></table></div>`;
    const bar = barD(true) + (S.busy || !tok().has ? "" : `<button type="button" data-act="dhprobe" class="scrGo">🩺 Old data</button>`) + probeBox(); let h = "";
    if (P.length) { const Z = sum5(P), V = { yes: "✅ The rule held", weak: "⚠️ Profit, but it can be luck", no: "❌ The rule failed", few: "⚠️ Too few calls" }, days = P.flatMap(p => p.days).sort(), odd = P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)), n = k => P.reduce((x, p) => x + p[k], 0), nf = P.reduce((x, p) => x + p.rows.filter(y => !y.a || !y.a[0]).length, 0);
      const left = P.reduce((x, p) => x + ((p.why || {}).left || 0), 0);
      h = `${old ? `<div class="fWarn">Made with today's share list. Real lists: ${nn}/${parts5().length} parts</div>` : '<div class="fSub">Shares and lots of each month (NSE)</div>'}<div class="fSub">${days.length ? dm(days[0]) + " → " + dm(days[days.length - 1]) : ""} · ${days.length} days</div>${odd.length ? `<div class="fWarn">⚠️ The premiums do not fit the expected expiry in ${odd.length} part(s) (×${odd.map(p => p.fit).join(", ×")}) - send this to Claude before using the result.</div>` : ""}
        <div class="${full && Z.ok === "yes" ? "fSub" : "fWarn"}">${full ? V[Z.ok] : `⏳ ${P.length}/${L.length} parts - no verdict yet`}</div>
        ${RULE5.txt.map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}${tab(Z.rule, "The rule · ⭐ · " + RULES[RULE5.q])}${full && Z.room > 0 ? `<small>Room for bid–ask: ${Z.room.toFixed(1)} % of the premium</small>` : ""}${tab(Z.now, "All ⭐ · " + RULES[2] + " ✓")}
        <small>After charges (rates of today). ${old ? "Today's F&O list and lot sizes. " : ""}Not checked: bid–ask, index calls. ${n("ivx")} left out for a costly IV. NOT FOUND: ${n("no")} without a premium${left ? ` (${left} of shares that have left F&O)` : ""}, ${nf} with minutes missing.${Z.noLot ? ` ${Z.noLot} without a lot size.` : ""}</small>`; }
    return `${CSS}<div class="fBox"><div class="fHead">🕰️ Dhan 5 years <small>real premium</small></div>${bar}${h}</div>`;
  }
  // a try before the long run: is the token alive, does the plan give shares' candles and - separately - expired share options?
  const checkD = () => job("c", "errD", async () => {
    const L = []; S.chk = L; const step = async (n, f) => { try { L.push([n, true, await f()]); } catch (e) { L.push([n, false, e.message]); } F.redraw(); };
    await step("Token", async () => { const j = await dh("profile"); return "Data plan: " + (j.dataPlan || "NOT FOUND") + (j.dataValidity ? " · till " + String(j.dataValidity).slice(0, 10) : ""); });
    let d = add(day(Date.now() / 1000), -45); while ([0, 6].includes(new Date(d).getUTCDay())) d = add(d, -1);
    await step("Share candles", async () => { const j = await dh("intraday", { securityId: "2885", exchangeSegment: "NSE_EQ", instrument: "EQUITY", interval: "15", oi: false, fromDate: add(d, -7), toDate: d }), n = ((j.data || j).timestamp || []).length; if (!n) throw new Error("no candles in the answer"); return n + " candles"; });
    await step("Expired share options", async () => { cp.last = ""; for (let i = 0; i < 4; i++) { const A = await prem("2885", d, "CE", 1, 0, true); if (A && A[0].length) return `${A[0].length} minutes · ${d.split("-").reverse().join("-")}`; do d = add(d, -1); while ([0, 6].includes(new Date(d).getUTCDay())); } throw new Error(cp.last || "no premiums in the answer"); });
  });
  function dhan(a) {
    if (a === "dhkey") { if (hasDhan()) MoltrixApp.dhanAsk(); } else if (a === "dhchk") checkD(); else if (a === "dhrun") runD(); else if (a === "dhrun5") run5(); else if (a === "dhprobe") probe5(); else if (a === "dhgam" && window.mzGamma) mzGamma.run(); else if (a === "dhlive" && window.mzLive) mzLive.run(); else if (a === "dhidx" && window.mzIndex) mzIndex.run();
  }
  window.mzDhanSet = () => { S.chk = null; S.errD = ""; S.err5 = ""; S.errG = ""; S.errL = ""; S.errX = ""; F.redraw(); };

  // ---------- the table ----------
  const CSS = `<style>.btT{max-height:340px;overflow:auto}.btD{border-top:1px solid rgba(148,163,184,.25);padding:6px 0}.btD summary{cursor:pointer;font-weight:700}.btV{grid-template-columns:repeat(4,1fr)!important}.btV3{grid-template-columns:repeat(3,1fr)!important}.btH{color:#93c5fd;padding-top:8px!important}.btN{white-space:normal!important}.btR{display:flex;flex-wrap:wrap;gap:2px 12px;justify-content:space-between;font-size:12px;padding:5px 0;border-top:1px dashed rgba(148,163,184,.2)}</style>`;
  const inr = v => (v < 0 ? "−₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN"), cls = v => v > 0 ? "fOk" : v < 0 ? "fNo" : "", sg2 = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2), sg = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
  function sum(rows, k, q) {
    const o = { n: 0, w: 0, l: 0, r: 0, pl: 0, np: 0, nl: 0, nf: 0, both: 0, back: 0, nz: 0 };
    rows.forEach(x => { const a = x[k]; if (!a) return; o.n++; if (!a[0]) { o.nf++; return; } const u = a[0][q || 0]; o[u[1] > 0 ? "w" : u[1] < 0 ? "l" : "nz"]++; o.r += u[1]; o.both += a[2]; if (a[3] && a[0][2][0] === "SL") o.back++; if (x.lot > 0) { o.pl += u[2] * x.lot; o.np++; } else o.nl++; });
    return o;
  }
  // ---------- 📊 Study (24-Dec-2026): which calls earn after charges? ----------
  // Zerodha's option charges of Dec-2026: brokerage 20 an order, STT 0.15 % of the sale, NSE 0.03553 % both ways, SEBI 10 a crore,
  // stamp 0.003 % of the purchase, GST 18 % on brokerage + NSE + SEBI. The bid-ask gap is NOT in it (no source has its past).
  const cost = (e, x, lot) => { const b = e * lot, v = Math.max(0, x) * lot, tx = (b + v) * 0.0003553, se = (b + v) * 1e-6; return 40 + tx + se + (40 + tx + se) * 0.18 + v * 0.0015 + b * 0.00003; };
  const FEAT = [["Time", x => x.h, ["11:00", "12:00", "13:00"]], ["CE / PE", x => x.y], ["Score", x => x.f.sc + "/10"], ["Nifty", x => x.f.nf == null ? null : x.f.nf ? "with the call" : "not with it"],
    ["RSI strength", x => x.f.rs == null ? null : x.y === "PE" ? r2(100 - x.f.rs) : x.f.rs, 3], ["Volume ×", x => x.f.rv, 3], ["Share's move today %", x => x.f.ch, 3], ["HV ÷ middle HV", x => x.f.hm, 3], ["IV ÷ HV", x => x.f.iv, 3],
    ["Theta % a day", x => x.f.th, 3], ["SL % of premium", x => r2((x.e - x.sl) / x.e * 100), 3], ["Premium of 1 lot ₹", x => Math.round(x.e * x.lot), 3], ["Days to expiry", x => dte(x.x, x.d), 3]];
  // n, ₹ and R a call after charges, and t = how far the average is from zero, days taken as the unit (calls of one day move together)
  function score(ix, V, dy) {
    let n = 0, r = 0, m = 0; const D = new Map(); for (const i of ix) { const v = V[i]; if (!v) continue; n++; m += v[0]; r += v[1]; const q = D.get(dy[i]) || [0, 0]; q[0]++; q[1] += v[1]; D.set(dy[i], q); }
    if (!n) return { n: 0, m: 0, r: 0, t: 0, days: 0 }; const a = r / n; let z = 0; D.forEach(q => { z += (q[1] - q[0] * a) ** 2; }); return { n, m: m / n, r: a, t: z > 0 ? r / Math.sqrt(z) : 0, days: D.size };
  }
  let stC = null;
  function study(R) {
    if (stC && stC.R === R) return stC;
    const X = R.rows.filter(x => x.f && x.lot > 0 && x.e > x.sl), nT = Math.round(R.days.length * 2 / 3), split = R.days[nT], dy = X.map(x => x.d), tr = [], te = []; X.forEach((x, i) => (x.d < split ? tr : te).push(i));
    const val = (k, q) => X.map(x => { const a = x[k]; if (!a || !a[0]) return null; const u = a[0][q], m = u[2] * x.lot - cost(x.e, x.e + u[2], x.lot); return [m, m / ((x.e - x.sl) * x.lot)]; });
    const V = { a: [0, 1, 2].map(q => val("a", q)), b: [0, 1, 2].map(q => val("b", q)) };
    // groups of every feature; the limits come from the first 4 months only
    const G = FEAT.map(([name, f, cut]) => { const v = X.map(f); let c = cut, L;
      if (cut === 3) { const o = tr.map(i => v[i]).filter(z => z != null).sort((p, q) => p - q); c = o.length ? [...new Set([o[Math.floor(o.length / 3)], o[Math.floor(o.length * 2 / 3)]])] : []; }
      if (c) { const g = v.map(z => z == null ? -1 : c.filter(w => z >= w).length); L = [...Array(c.length + 1).keys()].map(j => ({ t: j === 0 ? "< " + c[0] : j === c.length ? "≥ " + c[j - 1] : c[j - 1] + " – " + c[j], on: g.map(z => z === j) }));
        const all = L.slice(); if (L.length > 2) for (let j = 1; j < c.length; j++) all.push({ t: "< " + c[j], on: g.map(z => z >= 0 && z <= j) }, { t: "≥ " + c[j - 1], on: g.map(z => z >= j) }); return { name, L, all }; }
      L = [...new Set(v)].filter(z => z != null).sort((p, q) => parseFloat(p) - parseFloat(q) || (p < q ? -1 : 1)).map(z => ({ t: String(z), on: v.map(w => w === z) })); return { name, L, all: L }; });
    // the rule: one or two conditions + one way of booking, chosen on the first 4 months alone (at least 1 call a day, on half of the days)
    let best = null, tried = 0; const test = (k, q, cs) => { const s = score(tr.filter(i => cs.every(c => c.on[i])), V[k][q], dy); tried++; if (s.n >= nT && s.days >= nT / 2 && s.r > 0 && (!best || s.t > best.tr.t)) best = { k, q, cs, tr: s }; };
    for (const k of ["a", "b"]) for (let q = 0; q < 3; q++) { test(k, q, []); G.forEach((g, i) => g.all.forEach(c => { const A = Object.assign({ name: g.name }, c); test(k, q, [A]); for (let j = i + 1; j < G.length; j++) G[j].all.forEach(d => test(k, q, [A, Object.assign({ name: G[j].name }, d)])); })); }
    // ... and only then looked at on the last 2 months, once
    if (best) { const ix = te.filter(i => best.cs.every(c => c.on[i])); best.te = score(ix, V[best.k][best.q], dy); const w = ix.filter(i => V[best.k][best.q][i]), pv = w.reduce((s, i) => s + X[i].e * X[i].lot, 0) / (w.length || 1); best.room = pv ? best.te.m / pv * 100 : 0; best.ok = best.te.n < 20 ? "few" : best.te.r <= 0 ? "no" : best.te.t >= 2 ? "yes" : "weak"; }
    return stC = { R, n: X.length, tr, te, nT, nE: R.days.length - nT, split, V, G, dy, best, tried };
  }
  function studyBox(R, q, dt) {
    if (!R.rows.some(x => x.f)) return `<div class="fWarn">▶ Run 6 months once more</div>`;
    const T = study(R), B = T.best, c2 = s => s.n ? `<td>${s.n}</td><td class="${cls(s.m)}">${inr(s.m)}</td>` : "<td>0</td><td>-</td>";
    const last = dt(R.days[R.days.length - 1]), h1 = `${dt(R.days[0])} → ${dt(R.days[T.nT - 1])}`, h2 = `${dt(T.split)} → ${last}`;
    const row = (t, on) => { const f = ix => score(on ? ix.filter(i => on[i]) : ix, T.V.a[q], T.dy); return `<tr><td class="btN">${esc(t)}</td>${c2(f(T.tr))}${c2(f(T.te))}</tr>`; };
    const V = { yes: "✅ Held in the last 2 months", weak: "⚠️ Profit in the last 2 months, but it can be luck", no: "❌ Failed in the last 2 months", few: "⚠️ Too few calls in the last 2 months" };
    const rule = B ? `<div class="fSub">${esc((B.k === "a" ? "⭐" : "⭐⭐") + " · " + RULES[B.q])}</div>${B.cs.map(c => `<div class="btR"><span>${esc(c.name)}</span><b>${esc(c.t)}</b></div>`).join("")}
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>a day</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${[["Chosen on " + h1, B.tr, T.nT], ["Tested on " + h2, B.te, T.nE]].map(([n, s, d]) => `<tr><td class="btN">${n}</td><td>${s.n}</td><td>${(s.n / d).toFixed(1)}</td><td class="${cls(s.r)}">${sg2(s.r)}</td><td class="${cls(s.m)}">${inr(s.m)}</td><td>${s.t.toFixed(1)}</td></tr>`).join("")}</tbody></table></div>
      <div class="${B.ok === "yes" ? "fSub" : "fWarn"}">${V[B.ok]}</div>${B.te.m > 0 ? `<small>Room for bid–ask: ${B.room.toFixed(1)} % of the premium</small>` : ""}` : `<div class="fWarn">❌ No rule made a profit in the first 4 months</div>`;
    return `<div class="fSub">Best rule of ${T.tried.toLocaleString("en-IN")}</div>${rule}<div class="fSub">⭐ · ${RULES[q]} · ₹ a call after charges</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th colspan="2">${h1}</th><th colspan="2">${h2}</th></tr></thead><tbody>${row("All ⭐")}${T.G.map(g => `<tr><td colspan="5" class="btH">${esc(g.name)}</td></tr>${g.L.map(l => row(l.t, l.on)).join("")}`).join("")}</tbody></table></div>`;
  }
  // 🕰️ Backtest: Yahoo's box and Dhan's box; the website shows the phone's last results
  // rd = the website's copy of the phone's results (null in the app)
  const got = (d, rd) => rd ? (x => x && x.v === V ? x : null)(d ? rd.btd : rd.bt) : load(d ? KEYD : KEY);
  // ---------- 📉 Why calls lose (24-Dec-2026): which calls are better left out? ----------
  // Up to 3 "leave out" filters, only from what is known when the call comes. Chosen on the calls before 2025, then looked at once on 2025-26.
  const LSPLIT = "2025-01-01"; let lsC = null;
  const lossRows = () => Object.values(cur5()).flatMap(p => p.rows).concat(cur5() === G5.old ? ((load(KEYD) || {}).rows || []).filter(x => x.d >= END5) : []).filter(x => x.f && x.lot > 0 && x.e > x.sl).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  function lossStudy(X) {
    let key = X.length; for (const x of X) { const u = x.a && x.a[0]; key = (key * 31 + Math.round(x.e * 100) + (x.f.rv || 0) * 1000 + (x.f.ch || 0) * 100 + (u ? u[1][1] * 7 + u[2][1] * 13 : 0)) % 2147483647; } if (lsC && lsC.key === key) return lsC;
    const dy = X.map(x => x.d), all = X.map((_, i) => i), tr = all.filter(i => dy[i] < LSPLIT), te = all.filter(i => dy[i] >= LSPLIT), nd = ix => new Set(ix.map(i => dy[i])).size;
    const V = [0, 1, 2].map(q => X.map(x => { const a = x.a; if (!a || !a[0]) return null; const u = a[0][q], m = u[2] * x.lot - cost(x.e, x.e + u[2], x.lot); return [m, m / ((x.e - x.sl) * x.lot)]; }));
    // groups: limits from the old calls only; the price of a lot is not used (old lot sizes are not known)
    const G = FEAT.filter(f => !/1 lot/.test(f[0])).concat([["Weekday", x => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(x.d + "T00:00:00Z").getUTCDay()]]]).flatMap(([name, f, cut]) => { const v = X.map(f); let c = cut;
      if (cut === 3) { const o = tr.map(i => v[i]).filter(z => z != null).sort((p, q) => p - q); c = o.length ? [...new Set([o[Math.floor(o.length / 3)], o[Math.floor(o.length * 2 / 3)]])] : []; }
      if (c) { const g = v.map(z => z == null ? -1 : c.filter(w => z >= w).length); return [...Array(c.length + 1).keys()].map(j => ({ name, t: j === 0 ? "< " + c[0] : j === c.length ? "≥ " + c[j - 1] : c[j - 1] + " – " + c[j], on: g.map(z => z === j) })); }
      return [...new Set(v)].filter(z => z != null).map(z => ({ name, t: String(z), on: v.map(w => w === z) })); });
    let tried = 0, best = null; const minN = tr.length / 4;
    for (let q = 0; q < 3; q++) { let keep = tr, cs = [], cur = score(tr, V[q], dy);
      while (cs.length < 3) { let b = null; for (const g of G) { if (cs.includes(g)) continue; const k = keep.filter(i => !g.on[i]); tried++; if (k.length < minN) continue; const z = score(k, V[q], dy); if (!b || z.t > b.z.t) b = { g, k, z }; }
        if (!b || b.z.t < cur.t + 0.5) break; cs = cs.concat(b.g); keep = b.k; cur = b.z; }
      if (!best || cur.t > best.tr.t) best = { q, cs, tr: cur }; }
    const v = V[best.q], cnt = (ix, f) => { let l = 0, w = 0, m = 0; ix.forEach(i => { if (!v[i] || !f(i)) return; m += v[i][0]; v[i][0] < 0 ? l++ : w++; }); return { l, w, m }; };
    const cut = i => best.cs.some(c => c.on[i]); best.te = score(te.filter(i => !cut(i)), v, dy); best.tr0 = score(tr, v, dy); best.te0 = score(te, v, dy);
    best.out = [cnt(tr, cut), cnt(te, cut)]; best.each = best.cs.map(c => ({ c, tr: cnt(tr, i => c.on[i]), te: cnt(te, i => c.on[i]), a: score(tr.filter(i => c.on[i]), v, dy), b: score(te.filter(i => c.on[i]), v, dy) }));
    best.ok = !best.cs.length ? "none" : best.te.n < 100 ? "few" : best.te.r > 0 ? best.te.t >= 2 ? "yes" : "weak" : best.te.r > best.te0.r ? "less" : "no";
    // how the losing calls ended, with the booking of now
    const mn = h => +h.slice(0, 2) * 60 + +h.slice(3, 5), L = {}; let nl = 0, nw = 0; X.forEach((x, i) => { if (!V[2][i]) return; if (V[2][i][0] >= 0) { nw++; return; } nl++; const u = x.a[0][2], d = x.a[1] ? mn(x.a[1]) - mn(x.h) : null;
      const k = u[0] === "15:15" ? "No SL, a loss at 15:15" : u[1] > 0 ? "Profit smaller than the charges" : x.a[3] ? "Touched T1, then SL" : d == null ? "SL" : d <= 15 ? "SL within 15 min" : d <= 60 ? "SL in 15 – 60 min" : "SL after an hour"; const o = L[k] || (L[k] = { n: 0, m: 0 }); o.n++; o.m += V[2][i][0]; });
    const same = G.map(g => [score(tr.filter(i => g.on[i]), V[2], dy), score(te.filter(i => g.on[i]), V[2], dy), g]);
    return lsC = { key, n: X.length, X, tr, te, ntr: nd(tr), nte: nd(te), best, tried, ends: Object.entries(L).sort((a, b) => b[1].n - a[1].n), nl, nw, same };
  }
  function lossTile(rd) { if (rd || !F.native() || !(cur5() === G5.old ? old5() : parts5()).every(a => cur5()[a])) return ""; return "<span>5 years</span><small>which calls to leave out</small>"; }
  function lossPage() {
    const T = lossStudy(lossRows()), B = T.best, dm = d => d.split("-").reverse().join("-"); if (T.tr.length < 200 || T.te.length < 200) return `${CSS}<div class="fBox"><div class="fWarn">Not enough calls</div></div>`;
    const V = { yes: "✅ Held in 2025-26", weak: "⚠️ Profit in 2025-26, but it can be luck", less: "⚠️ Less loss in 2025-26, but still a loss", no: "❌ Failed in 2025-26", few: "⚠️ Too few calls in 2025-26", none: "❌ No filter made the old calls better" };
    const h1 = "Before 2025", h2 = "2025-26", rw = (n, z, d) => `<tr><td class="btN">${n}</td><td>${z.n}</td><td>${(z.n / d).toFixed(1)}</td><td class="${cls(z.r)}">${sg2(z.r)}</td><td class="${cls(z.m)}">${inr(z.m)}</td><td>${z.t.toFixed(1)}</td></tr>`, c2 = z => z.n ? `<td>${z.n}</td><td class="${cls(z.r)}">${sg2(z.r)}</td>` : "<td>0</td><td>-</td>";
    const names = [...new Set(T.same.map(x => x[2].name))];
    return `${CSS}<div class="fBox"><div class="fHead">📉 Why calls lose <small>⭐ · ${T.n} calls</small></div><div class="fSub">${dm(T.X[0].d)} → ${dm(T.X[T.n - 1].d)}</div>
      <div class="fSub">How the ${T.nl} losing calls ended</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>%</th><th>₹ / call</th></tr></thead><tbody>${T.ends.map(([k, o]) => `<tr><td class="btN">${k}</td><td>${o.n}</td><td>${Math.round(o.n / T.nl * 100)} %</td><td class="${cls(o.m)}">${inr(o.m / o.n)}</td></tr>`).join("")}</tbody></table></div>
      <div class="fSub">Calls to leave out · best of ${T.tried}</div>${B.each.map(e => `<div class="btR"><span>${esc(e.c.name)}</span><b>${esc(e.c.t)}</b></div>`).join("")}
      <div class="${B.ok === "yes" ? "fSub" : "fWarn"}">${V[B.ok]}</div>
      <div class="fSub">${RULES[B.q]}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>a day</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${rw(h1 + " · all", B.tr0, T.ntr)}${rw(h1 + " · filtered", B.tr, T.ntr)}${rw(h2 + " · all", B.te0, T.nte)}${rw(h2 + " · filtered", B.te, T.nte)}</tbody></table></div>
      ${B.cs.length ? `<div class="fSub">Left out by the filters</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Losses avoided</th><th>Profits missed</th></tr></thead><tbody>${[h1, h2].map((h, i) => `<tr><td class="btN">${h}</td><td class="fOk">${B.out[i].l}</td><td class="fNo">${B.out[i].w}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <div class="fSub">${RULES[2]} · R a call after charges</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th colspan="2">${h1}</th><th colspan="2">${h2}</th></tr></thead><tbody>${names.map(n => `<tr><td colspan="5" class="btH">${esc(n)}</td></tr>${T.same.filter(x => x[2].name === n).map(x => `<tr><td class="btN">${esc(x[2].t)}</td>${c2(x[0])}${c2(x[1])}</tr>`).join("")}`).join("")}</tbody></table></div>
      <small>After charges. Not checked: bid–ask, index calls, shares that have left F&O (Dhan has no data of them).</small></div>`;
  }
  const page = (d, rd) => box(got(d, rd), !rd && F.native(), d);
  function tile(d, rd) {      // the line on the Log tab's tile; "" = no tile
    const R = got(d, rd), can = !rd && F.native(); if (!R && !can) return "";
    if (!rd && (d ? /^[dc]$/ : /^y$/).test(S.busy)) return "<span>Running…</span><small>keep the app open</small>";
    if (!R) return `<span>Not run yet</span><small>${d ? "real premium" : "60 days · estimated"}</small>`;
    const o = sum(R.rows, "a", 0); return `<span>${R.days.length} days</span><small>⭐ ${o.n} calls</small>`;
  }
  function barD(y5, g, l) {      // l = the live calls check (js/fno-live.js)
          // g = the gamma check (js/fno-gamma.js)
    const t = hasDhan() ? tok() : {}, left = t.exp ? t.exp - Date.now() / 1000 : null, b = (a, x, off) => `<button type="button" data-act="${a}" class="scrGo" ${off ? "disabled" : ""}>${x}</button>`;
    if (!hasDhan()) return `<div class="fBar"><span class="fStatus">⚠️ Update the Moltrix app (☰ → Download Android App)</span></div>`;
    const mine = S.busy === "c" || S.busy === (l ? "l" : g ? "g" : y5 ? "5" : "d"), er = (l ? S.errL : g ? S.errG : y5 && S.err5) || S.errD, ok = t.has && !(left != null && left <= 0);
    return `<div class="fBar">${b("dhkey", "🔑 Token", mine)}${b("dhchk", "✓ Check", !ok || S.busy)}${mine ? b("btstop", "■ Stop") : b(l ? "dhlive" : g ? "dhgam" : y5 ? "dhrun5" : "dhrun", l ? "▶ Compare" : y5 || g ? "▶ Run 5 years" : "▶ Run 6 months", !ok || S.busy)}</div>
      <div class="fBar"><span class="fStatus" ${mine ? 'id="fnoBtMsg"' : ""}>${esc(mine ? S.msg : er ? "⚠️ " + er : !t.has ? "No token" : left == null ? "Token saved" : left <= 0 ? "⚠️ Token expired" : "Token: " + Math.floor(left / 3600) + " h left")}</span></div>
      ${(S.chk || []).map(x => `<div class="btR"><span>${x[1] ? "✅" : "❌"} ${esc(x[0])}</span><span>${esc(x[2])}</span></div>`).join("")}`;
  }
  function box(R, can, dhn) {
    const src = dhn ? "Dhan · 6 months · real premium" : "about 60 days · premium ESTIMATED";
    const bar = can && dhn ? barD() : can ? `<div class="fBar"><button type="button" data-act="${S.busy === "y" ? "btstop" : "btrun"}" class="scrGo" ${S.busy && S.busy !== "y" ? "disabled" : ""}>${S.busy === "y" ? "■ Stop" : "▶ Run backtest"}</button><span class="fStatus" ${S.busy === "y" ? 'id="fnoBtMsg"' : ""}>${esc(S.busy === "y" ? S.msg : S.err ? "⚠️ " + S.err : "")}</span></div>` : "";
    if (!R) return can ? `${CSS}<div class="fBox"><div class="fHead">🕰️ Backtest <small>${src}</small></div>${bar}</div>` : "";
    const D = R.days.slice().reverse(), by = d => R.rows.filter(x => x.d === d), dt = d => `${d.slice(8)}-${MON[+d.slice(5, 7) - 1]}`;
    const q = S.rule, hasLog = q === 0 && Object.keys(R.log).length, rs = o => o.np ? inr(o.pl) + (o.nl ? "*" : "") : "NOT FOUND";
    const cell = o => o.n ? `<td>${o.n}</td><td class="fOk">${o.w}</td><td class="fNo">${o.l}</td><td class="${cls(o.r)}">${sg(o.r)}</td><td class="${cls(o.pl)}">${rs(o)}</td>` : `<td>0</td><td>-</td><td>-</td><td>-</td><td>-</td>`;
    const tot = k => { const c = sum(R.rows, k, 0); return `<tr><td colspan="6" class="btH">${k === "a" ? "⭐" : "⭐⭐"} ${c.n} calls · ${(c.n / D.length).toFixed(1)} a day</td></tr>` + RULES.map((name, i) => { const o = sum(R.rows, k, i);
      return `<tr><td class="btN">${name}${i === 2 ? " ✓" : ""}</td><td class="fOk">${o.w}</td><td class="fNo">${o.l}</td><td class="${cls(o.r)}">${sg(o.r)}</td><td class="${cls(o.pl)}">${rs(o)}</td><td class="${cls(o.pl)}">${o.np ? inr(o.pl / o.np) : "NOT FOUND"}</td></tr>`; }).join(""); };
    const th = "<th>Calls</th><th>Profit</th><th>Loss</th><th>R</th><th>₹ 1 lot</th>";
    const tbl = k => `<div class="fSub">${k === "a" ? "⭐ T1 1:1 · T2 1:2" : "⭐⭐ T1 1:2 · T2 1:3"} · ${RULES[q]}</div><div class="fChainWrap btT"><table class="fChain lStat"><thead><tr><th>Day</th>${th}${hasLog ? "<th>Real Log</th>" : ""}</tr></thead><tbody>${D.map(d => { const L = R.log[d], i = k === "a" ? 0 : 2;
      return `<tr><td>${dt(d)}</td>${cell(sum(by(d), k, q))}${hasLog ? `<td>${L && L[i] ? `${L[i]} · ${sg(L[i + 1])}R` : "-"}</td>` : ""}</tr>`; }).join("")}</tbody></table></div>`;
    const z = a => !a ? "" : !a[0] ? "NOT FOUND" : `<b class="${cls(a[0][q][1])}">${esc(a[0][q][0])} ${sg(a[0][q][1])}R</b>`;
    const list = D.map(d => { const L = by(d); return L.length ? `<details class="btD"><summary>${dt(d)} · ${L.length}</summary>${L.map(x => `<div class="btR"><span>${esc(x.h)} <b>${esc(x.s)} ${x.k} ${x.y}</b></span><span>${x.e.toFixed(2)} · SL ${x.sl.toFixed(2)}</span><span>⭐ ${z(x.a)}${x.b ? ` ⭐⭐ ${z(x.b)}` : ""}</span></div>`).join("")}</details>` : ""; }).join("");
    const nb = sum(R.rows, "a").both, nl = sum(R.rows, "a").nl, a = new Date(R.at);
    return `${CSS}
      <div class="fBox"><div class="fHead">🕰️ Backtest <small>${dhn ? "Dhan · " : ""}${dt(D[D.length - 1])} → ${dt(D[0])} · ${D.length} days · ${R.n} shares</small></div>${bar}
      ${R.real ? (R.fit != null && (R.fit < 0.8 || R.fit > 1.25) ? `<div class="fWarn">⚠️ The premiums do not fit the expected expiry (×${R.fit}) - send this to Claude before using the result.</div>` : "") : `<div class="fWarn">⚠️ ₹ and R are ESTIMATED: the premium is worked out (IV = HV × ${R.ivk}${R.ivn >= 5 ? ", from " + R.ivn + " real calls" : ", no real calls to go by"}), not the market's.</div>`}
      <div class="fTabs btV${R.real ? " btV3" : ""}">${["Total", "⭐ Days", "⭐⭐ Days", "Calls"].concat(R.real ? ["📊 Study"] : []).map((x, i) => `<button type="button" data-act="btview${i}" class="${i === S.view ? "on" : ""}">${x}</button>`).join("")}</div>
      ${S.view ? `<div class="fTabs">${RULES.map((x, i) => `<button type="button" data-act="btrule${i}" class="${i === q ? "on" : ""}">${x}</button>`).join("")}</div>` : ""}
      ${S.view === 1 ? tbl("a") : S.view === 2 ? tbl("b") : S.view === 3 ? list || "<small>-</small>" : S.view === 4 && R.real ? studyBox(R, q, dt) + "<br>" : `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Profit</th><th>Loss</th><th>R</th><th>₹ 1 lot</th><th>₹ / call</th></tr></thead><tbody>${tot("a")}${tot("b")}</tbody></table></div>
      <small>Touched T1, then fell to SL: ⭐ ${sum(R.rows, "a").back} · ⭐⭐ ${sum(R.rows, "b").back}. ✓ = the rule of the calls now.</small><br>`}
      <small>Not checked: bid–ask, ${R.real ? "" : "IV cost, "}index calls${R.real && S.view === 4 ? "" : ", charges"}. SL and target in one ${R.real ? "minute" : "candle"} = SL (${nb}).${R.real ? ` ${R.ivx} left out for a costly IV. NOT FOUND: ${R.no} without a premium, ${sum(R.rows, "a").nf} with minutes missing.` : ""}${nl ? ` * ${nl} call(s) without a lot size left out of ₹.` : ""}${R.miss ? ` ${R.miss} share(s) without candles.` : ""} Made ${esc(day(a / 1000).split("-").reverse().join("-"))} ${esc(hm(a / 1000))}</small></div>`;
  }
  window.mzFnoBt = { pick(k, i) { S[k] = i; F.redraw(); }, page, tile, page5, tile5, lossTile, lossPage, run, dhan, load, ready, stop() { S.stop = true; }, busy: () => !!S.busy, kit: { prem, ids, S, F, job, say, pool, dh, candles, sessions, dbGet, dbPut, dbKeys, dbDel, add, day, hm, iso, esc, r2, inr, cls, barD, CSS, setPx: v => { px = v; } }, _test: { track, rejump, rejumpAll, iso8: x => { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(x); return m ? `${m[3]}-${String(MON.findIndex(z => z.toLowerCase() === m[2].toLowerCase()) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : String(x).slice(0, 10); }, premPath, SW, SC, PMIN, old5, END5, cur5, setLists: x => { LISTS = x; }, lossStudy, lossRows, probe5, price, setPx: v => { px = v; }, dbPut, dbKeys, run5, parts5, G5, RULE5, sum5, overAt, study, cost, keep, RES, runD, checkD, walk, strikeBars, dbGet, bs, expiries, optionAt, follow, track, sum, S } };
})();
