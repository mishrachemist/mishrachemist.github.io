"use strict";
/* 📊 Index backtest (25-Dec-2026, user): only the indices with a WEEKLY expiry - NIFTY (NSE) and SENSEX (BSE) - on real 1-minute premiums (Dhan).
   Since 20-Nov-2024 every exchange may have weekly options on one index only. Sensex weeklies started again on 15-May-2023, so its test is shorter.
   The live index checklist needs the open interest of all strikes at that moment; Dhan has the past only near the money, so that rule cannot be tested.
   Tested is the rule of the ⭐ share calls, fixed before the first run and not changed by its result:
   - 15-minute candles of the index, looked at every 15 minutes from 10:00 to 13:45, up or down by the Screener's own first look;
   - an index has no volume: of the ten checks VWAP and Volume fall away, at least 7 of the other 8 must be ✓ (share: 8 of 10), EMA, Supertrend and RSI always;
   - no resistance / support before 1:1, IV at most 1.3 × HV 20, SL from the index's SL by the Greeks (10 - 35 % of the premium);
   - the nearest WEEKLY ATM option, the next one when it expires today / tomorrow; a strike once a day. The theta limit of the shares (5 % a day) is not used:
     a weekly ATM option is always above it, and the call is closed the same day (what the time costs till then is in the real premiums);
   - the SL of the ⭐⭐⭐ calls: at 1:1 to 1:1, at 1:2 to 1:2, at 1:3 to 1:3, all booked at 1:4, out at 15:15.
   Nothing was chosen on this data, so every year is a test. Kept on the phone: "xw|<quarter>" (calls and their minutes).
   26-Dec-2026 (user): BANKNIFTY and FINNIFTY too, by the very same rule, in parts of their own ("xb|<quarter>"), so nothing saved is asked again. Their weekly
   options ended on 13-11-2024 / 19-11-2024 (NSE); since then the nearest option is the monthly one. The expiry days are NSE's real ones. One page for all, index and
   time (6 months / 5 years) are chosen on it. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test; if (!K || !X || !Q3) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, esc, inr, cls } = K, SPLIT = "2025-01-01", MIN = 7, SQM = 15 * 60 + 15;
  // [name, Dhan's id, lowest and highest value it can have (to be sure it is this index), key of its options, shown as, first day of weekly options]
  const IX = [["NIFTY", "13", 12000, 45000, "I13", "Nifty 50", "2021-12-01"], ["SENSEX", "51", 40000, 150000, "B51", "Sensex", "2023-05-15"]];
  // … and the last day of their weekly options
  const IX2 = [["BANKNIFTY", "25", 25000, 110000, "I25", "Bank Nifty", "2021-12-01", "2024-11-13"], ["FINNIFTY", "27", 12000, 60000, "I27", "Fin Nifty", "2021-12-01", "2024-11-19"]], ALL = [IX[0], IX2[0], IX2[1], IX[1]], G2 = {};
  const LOT_BSE = { SENSEX: 25 };      // contracts from January 2027 on (BSE notice 20260930-58; till December 2026: 20). NSE's lots are read from its own file
  const qOf = d => `${d.slice(0, 4)}-Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`, G = {}; let loaded = false, EXP = null;
  // the next two weekly expiries from day d on. NIFTY: NSE's real days (data/fno-index-expiries.json), after that list every Tuesday. SENSEX: Friday, from
  // 4-Jan-2025 Tuesday, from September 2025 Thursday (BSE's notices). No trading that day = the trading day before
  function expiries(E, s, sess, d) {
    const mo = IX2.some(x => x[0] === s), L = (E[s] || []).concat(mo && E.next && E.next[s] || []).filter(x => x >= d).slice(0, 2), set = new Set(sess), last = sess[sess.length - 1], wd = x => s === "SENSEX" ? x <= "2025-01-03" ? 5 : x < "2025-09-01" ? 2 : 4 : 2, K0 = mo && E.next && E.next[s] && E.next[s].length ? E.next[s] : E[s], after = K0 && K0.length ? K0[K0.length - 1] : "";
    for (let x = d > after ? d : add(after, 1), n = 0; L.length < 2 && n < (mo ? 80 : 40); x = add(x, 1), n++) { if (new Date(x + "T00:00:00Z").getUTCDay() !== wd(x) || mo && add(x, 7).slice(0, 7) === x.slice(0, 7)) continue; /* monthly only: the last Tuesday */ let y = x; while (y <= last && !set.has(y)) y = add(y, -1); if (y >= d && y > after && !L.includes(y)) L.push(y); }
    return L;
  }
  const dte = (x, d) => Math.round((Date.parse(x) - Date.parse(d)) / 864e5);
  // where Dhan has the option of a call: [key of its options, expiries for it], the surest series first. An expiry that is the last one of its month is in the
  // monthly series for certain, so it is asked there; the others in the weekly series, counted with and without the month's last expiry (it is not said whether Dhan
  // counts it there). The premium must fit the expiry (0.8 - 1.25 of its worth by its own IV), else the next way is tried, and none = left out, counted
  function series(x, E, sess, d) {
    const L = expiries(E, x[0], sess, d); if (!x[7]) return [[x[4], L]]; const t = L[dte(L[0], d) <= 1 ? 1 : 0]; if (!t) return [];
    const A = (E[x[0]] || []).concat(E.next && E.next[x[0]] || [], L), M = [...new Set(A.map(y => y.slice(0, 7)))].sort().map(m => A.filter(y => y.slice(0, 7) === m).sort().pop()).filter(y => y >= d).slice(0, 2), mon = M.includes(t) && M[dte(M[0], d) <= 1 ? 1 : 0] === t ? [["M" + x[1], M]] : [];
    const W = A.filter(y => !A.some(z => z > y && z.slice(0, 7) === y.slice(0, 7))), pure = L.filter(y => !W.includes(y));
    return t > x[7] ? mon : mon.concat([[x[4], L]], pure.length && pure.length < L.length && pure[dte(pure[0], d) <= 1 ? 1 : 0] === t ? [[x[4], pure]] : []);
  }
  const FIT = f => f > 0.8 && f < 1.25;
  // every call of one index: T = start of a 15-minute candle, only the candles finished by then are seen
  function signals(sym, B, nifty, sess, from, to) {
    const by = new Map(), nb = new Map(), out = []; B.forEach((b, i) => { const d = day(b.t), r = by.get(d); if (r) r[1] = i; else by.set(d, [i, i]); }); nifty.forEach((b, i) => nb.set(b.t, i)); const n0 = new Map(); nifty.forEach((b, i) => { const d = day(b.t); if (!n0.has(d)) n0.set(d, i); });
    sess.forEach((d, n) => { if (n < 21 || d < from || d > to || !by.has(d)) return; const d0 = sess[n - 21], a0 = (by.get(d0) || [0])[0], [i0, i1] = by.get(d); if (!i0) return; const pc = B[i0 - 1].c; let hi = -Infinity, lo = Infinity;
      for (let i = i0; i <= i1; i++) { const b = B[i], h = hm(b.t); if (i > i0 && h >= F.AG.FNO_FROM && h < F.AG.FNO_TO && nb.has(b.t)) {
          const lp = b.o, c = F.prefilter([{ symbol: sym, lastPrice: lp, open: B[i0].o, dayHigh: Math.max(hi, lp), dayLow: Math.min(lo, lp), previousClose: pc, pChange: (lp / pc - 1) * 100 }], 1)[0];
          if (c) { const a = F.at(b.t, () => F.indexChecks(B.slice(a0, i), F.niftyBias(nifty.slice(n0.get(d0) || 0, nb.get(b.t))), c.side)), rsi = a && a.chk.find(x => x.k === "rsi");
            if (a && a.go === "now" && a.score >= MIN && rsi.ok === true && !a.block && a.hv > 0 && a.sl) out.push({ d, t: b.t, h, s: sym, side: c.side, lp, a, f: { sc: a.score } }); } }
        hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); } });
    return out;
  }
  // the end of a call by the ⭐⭐⭐ rule; more than 10 minutes without a premium before it, or none after 15:00 = NOT FOUND
  function result(o, bars) {
    const P = X.premPath(o, bars), g = Q3.play(true, { e: o.p, sl: o.sl }, P, 1);
    return { P, nf: gaps(g, P), p: g.p, k: g.k, sl: g.k === 0 && g.why === "SL" ? 1 : 0 };
  }
  function gaps(g, P) {
    const m0 = X.PMIN - P.length / 3 + 1, end = g.why === "15:15" ? SQM - m0 : g.m; let lost = 0, last = 0; for (let m = 0; m < end; m++) if (P[m * 3]) last = m; else lost++;
    return lost > 10 || (g.why === "15:15" && m0 + last < 15 * 60) ? 1 : 0;
  }
  const run = () => K.job("x", "errX", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; await load(); K.say("Nifty, Sensex…"); const today = day(Date.now() / 1000), from = add(today, -5 * 365 + 5);
    if (!EXP) { const r = await fetch("data/fno-index-expiries.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Expiry days: HTTP " + r.status); const j = await r.json(); if (!j || !j.m || !["NIFTY", "BANKNIFTY", "FINNIFTY"].every(s => j.m[s] && j.m[s].length >= (s === "NIFTY" ? 200 : 100))) throw new Error("The expiry days are not complete"); EXP = Object.assign({ next: j.next }, j.m); }
    const lots = await F.lots().catch(() => ({})), C = {}; let sess = null;
    for (const [set, H, key] of [[IX, G, "xw"], [IX2, G2, "xb"]]) {
    S.pre = ""; const lot = Object.fromEntries(set.map(([s]) => [s, LOT_BSE[s] || (lots[s] > 0 ? lots[s] : null)]));
    for (const [s, id, lo, hi, , nm] of set) { K.say(nm + "…"); const A = await K.candles(id, "IDX_I", "INDEX", from, today); C[s] = Array.from(A[0], (_, i) => ({ t: A[0][i], o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: 0 })).filter(b => day(b.t) < today); const z = C[s][C[s].length - 1]; if (!z) throw new Error("Dhan gave no candles of " + s); if (z.c < lo || z.c > hi) throw new Error(`Dhan's candles are not ${s} (${z.c})`); if (set === IX2) await same(id, s, C[s]); }
    if (!sess) sess = [...new Set(C.NIFTY.map(b => day(b.t)))]; if (sess.length < 250) throw new Error("Dhan gave only " + sess.length + " days of Nifty candles");
    const test = sess.slice(21), QS = [...new Set(test.map(qOf))].reverse(); await dbPut(key + "all", S[key + "All"] = QS.length); if (key === "xw") S.ixAll = QS.length;
    for (let n = 0; n < QS.length; n++) { const q = QS[n], T = test.filter(d => qOf(d) === q), had = H[q]; if (had && had.v === 1 && had.days[had.days.length - 1] >= T[T.length - 1]) continue;
      S.pre = `${key === "xb" ? "Bank + Fin · " : ""}Part ${n + 1}/${QS.length} · ${q} · `; K.say("checking…"); await new Promise(r => setTimeout(r, 0));
      const L = set.flatMap(([s, , , , , , f]) => signals(s, C[s], C.NIFTY, sess, T[0] > f ? T[0] : f, T[T.length - 1])), by = Object.fromEntries(set.map(x => [x[0], x])), rows = [], fit = [], why = {}; let k = 0; const no = (w, s) => { why[w] = (why[w] || 0) + 1; why[w + "|" + s] = (why[w + "|" + s] || 0) + 1; };
      await K.pool(L, 4, async c => { c.wk = 1; const x = by[c.s]; let o = null, id = "", ex = false; for (const [i, e] of series(x, EXP, sess, c.d)) { const y = await X.realOption(c, i, e); if (!y || !y.sl) continue; if (x[7] && !FIT(y.fit)) { ex = true; continue; } o = y; id = i; break; } K.say(`Premiums ${++k}/${L.length}`); if (!o) return no(ex ? "ex" : "nf", c.s); fit.push(o.fit);
        if (o.lv !== "greeks") return no("nf", c.s); if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) return no("iv", c.s);
        const b = await X.strikeBars(o, id, c.d, null, 10), r = result(o, b); rows.push({ d: c.d, h: c.h, s: c.s, k: o.k, y: o.type, x: o.exp, e: o.p, sl: o.sl, sc: c.a.score, th: Math.round((o.thp || 0) * 100) / 100, nf: r.nf, o: r.p, l: r.k, z: r.sl, P: r.P }); });
      // the newest part is made first: an index without a single premium there = something is wrong (nothing is saved, so it can be tried again)
      if (n === 0) set.forEach(x => { const m = L.filter(c => c.s === x[0]).length; if (m >= 5 && !rows.some(r => r.s === x[0]) && !why["iv|" + x[0]]) throw new Error(`Dhan gave no usable premium of ${x[5]} (${m} signals, ${why["ex|" + x[0]] || 0} of another expiry) - send this to Claude`); });
      const seen = new Set(), R = rows.sort((a, b) => a.d + a.h + a.s < b.d + b.h + b.s ? -1 : 1).filter(x => { const u = `${x.d}|${x.s}|${x.k}${x.y}`; return seen.has(u) ? false : seen.add(u); }); fit.sort((a, b) => a - b);
      const sg = Object.fromEntries(set.map(x => [x[0], L.filter(c => c.s === x[0]).length])); H[q] = { v: 1, days: T, sig: L.length, sg, why, fit: fit.length ? fit[Math.floor(fit.length / 2)] : null, lot, rows: R }; await dbPut(key + "|" + q, H[q]); await dbDel((await dbKeys("5o|I")).concat(await dbKeys("5o|B"), await dbKeys("5o|M"))); F.redraw();
    } }
  });
  // Dhan's candles against NSE's own closes of some days (data/fno-index.json): is it really this index?
  async function same(id, s, B) {
    let j = null; try { const r = await fetch("data/fno-index.json", { cache: "no-cache" }); j = r.ok ? await r.json() : null; } catch (e) {} const i = j && j.ix ? j.ix.findIndex(x => x.id === id) : -1; if (i < 0) return; const last = new Map(); B.forEach(b => last.set(day(b.t), b.c));
    const g = Object.entries(j.close).filter(([d, v]) => last.has(d) && v[i] > 0).map(([d, v]) => Math.abs(last.get(d) / v[i] - 1)); if (g.length && Math.max(...g) > 0.012) throw new Error(`Dhan's candles are not ${s} (${(Math.max(...g) * 100).toFixed(1)} % from NSE's close)`);
  }
  async function load() { if (loaded || !F.native()) return; await window.mzFnoBt.ready; for (const k of await dbKeys("xw|")) G[k.slice(3)] = await dbGet(k); for (const k of await dbKeys("xb|")) G2[k.slice(3)] = await dbGet(k); S.ixAll = await dbGet("xwall") || 0; S.xbAll = await dbGet("xball") || 0; loaded = true; }
  // [day, ₹ after charges on 1 lot of today, R]; p = bought so many % dearer than the call's price
  const money = (x, lot, p) => { const e = x.e * (1 + (p || 0) / 100), m = (x.o - e) * lot - X.cost(e, x.o, lot); return [x.d, m, m / ((x.e - x.sl) * lot)]; };
  function data(H) { H = H || G; const set = H === G2 ? IX2 : IX, P = Object.values(H), lot = (Object.keys(H).sort().map(q => H[q].lot).pop()) || {}, all = P.flatMap(p => p.rows), L = all.filter(x => !x.nf && lot[x.s] > 0).sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0); L.forEach(x => { x.tr = money(x, lot[x.s]); x.lot = lot[x.s]; });
    const w = k => P.reduce((n, p) => n + (p.why[k] || 0), 0), days = P.flatMap(p => p.days).sort(); return { P, lot, L, days, rows: all.length + w("nf"), nf: w("nf") + all.filter(x => x.nf).length, iv: w("iv"), sig: P.reduce((n, p) => n + p.sig, 0), odd: P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)).length, nolot: set.filter(x => !(lot[x[0]] > 0)).map(x => x[0]) }; }
  function judge(L) { const s = f => Q3.sum(L.filter(f).map(x => x.tr)), a = s(() => true), o = s(x => x.d < SPLIT), n = s(x => x.d >= SPLIT); return a.n < 100 || o.n < 30 || n.n < 30 ? "few" : a.m <= 0 || a.r <= 0 ? "no" : o.m > 0 && n.m > 0 && a.t >= 2 ? "yes" : "weak"; }
  // what is looked at: index and time; kept on this phone
  const SEL = { s: "NIFTY", p: "6", w: "1" }; try { const v = JSON.parse(localStorage.getItem("ixSel1") || "{}"); if (ALL.some(x => x[0] === v.s)) SEL.s = v.s; if (/^[65]$/.test(v.p)) SEL.p = v.p; if (/^[12f]$/.test(v.w) && (v.w !== "f" || SEL.s === "NIFTY")) SEL.w = v.w; } catch (e) {}
  const setOf = s => IX2.some(x => x[0] === s) ? G2 : G;
  function pick(a) { const [, k, v] = a.split("~"); if (k === "s" && ALL.some(x => x[0] === v)) SEL.s = v; if (k === "p" && /^[65]$/.test(v)) SEL.p = v; if (k === "w" && /^[12f]$/.test(v)) { SEL.w = v; if (v === "f") SEL.s = "NIFTY"; } if (SEL.w === "f" && SEL.s !== "NIFTY") SEL.w = "2"; try { localStorage.setItem("ixSel1", JSON.stringify(SEL)); } catch (e) {} F.redraw(); }
  const chips = (k, L) => `<div class="fBar" style="flex-wrap:wrap">${L.map(([v, n]) => `<button type="button" data-act="dhsel~${k}~${v}" class="scrGo ${SEL[k] === v ? "on" : ""}" style="${SEL[k] === v ? "" : "background:transparent!important;border:1px solid rgba(148,163,184,.45)!important;color:inherit!important"}" aria-pressed="${SEL[k] === v}">${n}</button>`).join("")}</div>`, pickS = () => chips("s", ALL.map(x => [x[0], x[5]]));
  function tile(rd) { if (rd || !F.native()) return ""; if (S.busy === "x") return "<span>Running…</span><small>keep the app open</small>"; const n = Object.keys(G).length + Object.keys(G2).length, all = S.ixAll ? S.ixAll + (S.xbAll || S.ixAll) : 0; return `<span>${n ? (all && n < all ? `${n}/${all} parts` : "6 months · 5 years") : "Not run yet"}</span><small>Nifty · Bank · Fin · Sensex</small>`; }
  // the calls of one index in the chosen time. 6 months = the last 183 days of the saved 5 years, nothing is asked for them
  // way (26-Dec-2026, user): "1" = the SL goes up from 1:1 on (live INDEX calls), "2" = it stays till 1:2 is touched and goes up from there, "f" = as "2", only the calls of the 🧭 1:2 screener (Nifty)
  const WAYS = [["1", "SL trails from 1:1"], ["2", "1:2 + trail"], ["f", "🧭 1:2 screener"]];
  function from2(x) { if (!x.w2) { const g = Q3.play(true, x, x.P, 2); x.w2 = { o: g.p, l: g.k, z: g.k === 0 && g.why === "SL" ? 1 : 0, nf: gaps(g, x.P) }; } return x.w2; }
  function view(sym, per, way) {
    const H = setOf(sym), A = data(H), end = A.days[A.days.length - 1]; if (!end) return null; const from = per === "6" ? add(end, -183) : A.days[0], D = A.days.filter(d => d >= from), on = x => x.s === sym && x.d >= from, P = A.P.filter(p => p.days.some(d => d >= from)), all = H === G2 ? S.xbAll : S.ixAll;
    const w = k => P.reduce((n, p) => n + (p.why[k + "|" + sym] != null ? p.why[k + "|" + sym] : p.sg ? 0 : NaN), 0), rows = A.P.flatMap(p => p.rows).filter(on);
    if (way === "2" || way === "f") { const lot = A.lot[sym]; if (way === "f" && !(window.mzFind && mzFind.marked())) return { wait: 1, err: window.mzFind ? mzFind.markErr() : "not loaded" }; let nf = 0, nc = 0; const L = [];
      rows.forEach(x => { if (way === "f") { if (x.f2 == null) { if (!x.nf) nc++; return; } if (!x.f2) return; } if (x.nf || from2(x).nf) { nf++; return; } if (!(lot > 0)) return; const y = Object.assign({}, x, x.w2, { nf: 0, lot }); y.tr = money(y, lot); y.out = y.o; L.push(y); }); L.sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0);
      return { from, days: D, short: A.days[0] > from, full: !!all && A.P.length >= all, parts: A.P.length, all, lot, odd: P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)).length, L, nf, nc, rows: way === "f" ? L.length + nf + nc : rows.length, no: way === "f" ? { nf: 0, ex: 0, iv: 0 } : { nf: w("nf"), ex: w("ex"), iv: w("iv") } }; }
    return { from, days: D, short: A.days[0] > from, full: !!all && A.P.length >= all, parts: A.P.length, all, lot: A.lot[sym], odd: P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)).length, L: A.L.filter(on).map(x => Object.assign({}, x, { out: x.o })), nf: rows.filter(x => x.nf).length, rows: rows.length, no: { nf: w("nf"), ex: w("ex"), iv: w("iv") } };
  }
  function page() {
    const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], dm = d => `${d.slice(8)}-${MN[+d.slice(5, 7) - 1]}-${d.slice(2, 4)}`, me = ALL.find(x => x[0] === SEL.s), six = SEL.p === "6", wy = SEL.w, Z = view(SEL.s, SEL.p, wy), done = [G, G2].every((H, i) => { const a = i ? S.xbAll : S.ixAll; return a && Object.keys(H).length >= a; });
    const top = K.CSS + `<div class="fBox"><div class="fHead">📊 Index backtest <small>${me[5]} · ${six ? "6 months" : "5 years"}</small></div>${pickS()}${chips("p", [["6", "6 months"], ["5", "5 years"]])}${chips("w", WAYS)}${K.barD(false, false, done ? "6" : true)}`; if (!Z) return top + `<div class="fWarn">${me[5]}: not run yet</div></div>`; if (Z.wait) return top + (Z.err ? `<div class="fWarn">NOT FOUND: ${K.esc(Z.err)}</div></div>` : '<div class="fSub">Looking at Nifty\'s candles…</div></div>');
    const L = Z.L, c = v => `<td class="${cls(v)}">${inr(v)}</td>`, na = n => "<td>-</td>".repeat(n), tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`, li = R => R.map(([n, v, k]) => `<div class="btR"><span>${n}</span><b class="${k == null ? "" : cls(k)}">${v}</b></div>`).join(""), rs = (n, v) => [n, inr(v), v];
    const warn = `<div class="fSub">${dm(Z.days[0])} → ${dm(Z.days[Z.days.length - 1])} · ${Z.days.length} days</div>${!six && !Z.full ? `<div class="fWarn">⏳ ${Z.parts}/${Z.all || "?"} parts - no verdict yet</div>` : six && Z.short ? `<div class="fWarn">⏳ Only from ${dm(Z.days[0])} on the phone so far</div>` : ""}${Z.odd ? `<div class="fWarn">⚠️ The premiums do not fit the expected expiry in ${Z.odd} part(s) - send this to Claude before using the result</div>` : ""}`;
    const cmp = () => wy === "f" ? "" : `<div class="fSub">All indexes · ${six ? "6 months" : "5 years"}</div>${tb(["Calls", "Profit", "R / call", "₹ / call", "₹ total", "t"], ALL.map(x => { const V = view(x[0], SEL.p, wy); if (!V) return [x[5], '<td colspan="6">not run yet</td>']; if (!(V.lot > 0)) return [x[5], '<td colspan="6">Lot size NOT FOUND</td>']; const s = Q3.sum(V.L.map(y => y.tr)); return [x[5] + (V.full ? "" : " ⏳"), s.n ? `<td>${s.n}</td><td>${Math.round(s.w)} %</td><td class="${cls(s.r)}">${(s.r > 0 ? "+" : s.r < 0 ? "−" : "") + Math.abs(s.r).toFixed(2)}</td>${c(s.m)}${c(V.L.reduce((a, y) => a + y.tr[1], 0))}<td>${s.t.toFixed(1)}</td>` : "<td>0</td>" + na(5)]; }))}`;
    if (!(Z.lot > 0)) return top + warn + `<div class="fWarn">⚠️ Lot size NOT FOUND: ${SEL.s}</div></div>`; if (!L.length) return top + warn + '<div class="fWarn">No calls in these days</div>' + cmp() + "</div>";
    const s = Q3.sum(L.map(x => x.tr)), T = Q3.traded(L), R = Q3.report(L), dear = p => L.reduce((a, x) => a + money(x, x.lot, p)[1], 0) / L.length, U = six ? 7 : 4, Mo = [...new Set(Z.days.map(d => d.slice(0, U)))], tot = M => M.reduce((a, x) => a + x.tr[1], 0), win = M => M.length ? Math.round(M.filter(x => x.tr[1] > 0).length / M.length * 100) + " %" : "-";
    const END = x => x.z ? "SL" : x.l ? "1:" + x.l : "15:15", ends = [["SL", x => x.z], [wy === "1" ? "15:15, below 1:1" : "15:15, below 1:2", x => !x.z && !x.l]].concat(wy === "1" ? [["1:1", x => x.l === 1]] : [], [ ["1:2", x => x.l === 2], ["1:3", x => x.l === 3], ["1:4, all booked", x => x.l === 4]]), V5 = { yes: "✅ In profit before 2025 and since 2025", weak: "⚠️ In profit, but it can be luck", no: "❌ A loss after charges", few: "⚠️ Too few calls" };
    const side = () => `<div class="fSub">Nifty 50 · every way · ${six ? "6 months" : "5 years"}</div>${tb(["Calls", "Profit", "₹ / call", "₹ total", "Biggest fall"], WAYS.map(([k, n]) => { const V = view("NIFTY", SEL.p, k); if (!V || V.wait) return [n, V && V.wait && !V.err ? '<td colspan="5">…</td>' : '<td colspan="5">NOT FOUND</td>']; const M = V.L; return [n + (k === wy ? " ◀" : ""), M.length ? `<td>${M.length}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}${c(-Q3.report(M).dd)}` : "<td>0</td>" + na(4)]; }))}`;
    const v = wy === "f" ? "⚠️ The filter was chosen on these same years: only new calls can prove it" : !six ? (Z.full ? V5[judge(L)] : "") : s.n < 30 ? "⚠️ Too few calls" : s.m <= 0 ? "❌ A loss after charges" : s.t >= 2 ? "✅ In profit after charges" : "⚠️ In profit, but it can be luck", wk = me[7] && !six ? [["Weekly options · till " + dm(me[7]), x => x.d <= me[7]], ["Monthly options · since then", x => x.d > me[7]]] : [], row = M => M.length ? `<td>${M.length}</td><td>${(M.length / Z.days.length * 5).toFixed(1)}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}` : "<td>0</td>" + na(4), miss = Z.nf + (Z.no.nf || 0) + (Z.no.ex || 0);
    return top + warn + `${v ? `<div class="${v[0] === "✅" ? "fSub" : "fWarn"}">${v}</div>` : ""}<div class="fSub">After charges · 1 lot (${Z.lot})</div>${tb(["Calls", "a week", "Profit", "₹ / call", "₹ total"], [[me[5], row(L)]].concat([["CE", "CALL (CE)"], ["PE", "PUT (PE)"]].map(([y, n]) => [n, row(L.filter(x => x.y === y))])))}${SEL.s === "NIFTY" ? side() : ""}
      ${wk.length ? tb(["Calls", "Profit", "₹ / call", "₹ total"], wk.map(([n, f]) => { const M = L.filter(f); return [n, M.length ? `<td>${M.length}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}` : "<td>0</td>" + na(3)]; })) : ""}${cmp()}
      <div class="fSub">${six ? "Month by month" : "Year by year"}</div>${tb(["Calls", "Profit", "₹ / call", "₹ total"], Mo.map(m => { const M = L.filter(x => x.d.slice(0, U) === m); return [six ? `${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}` : m, M.length ? `<td>${M.length}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}` : "<td>0</td>" + na(3)]; }))}
      <div class="fSub">Total trade</div>${li([["Bought", inr(T.b)], ["Sold", inr(T.s)], ["Total trade (bought + sold)", inr(T.t)], rs("Before charges", T.g), ["Charges", inr(T.x)], ["Profit, % of the money bought", (T.m < 0 ? "−" : "") + Math.abs(T.m / T.b * 100).toFixed(2) + " %", T.m]])}
      <div class="fSub">What it asks of you</div>${li([rs("₹ / call, bought 0.5 % dearer", dear(0.5)), rs("… 1 % dearer", dear(1)), rs("… 2 % dearer", dear(2)), rs("Biggest fall", -R.dd), rs("Worst day", R.worst), ["Losing days in a row", R.ld], ["Losing calls in a row", R.lc], ["Money for a day's calls, average", inr(R.pay)], ["… the most", inr(R.payMost)]])}
      <div class="fSub">How the calls ended</div>${li(ends.map(([n, f]) => { const k = L.filter(f).length; return [n, `${k} · ${(k / L.length * 100).toFixed(1)} %`]; }))}
      ${six ? `<details class="btD"><summary>Every call · ${L.length}</summary><div class="btT">${tb(["Option", "Bought", "Sold", "End", "₹"], L.slice().reverse().map(x => [`${dm(x.d).slice(0, 6)} ${x.h}`, `<td>${x.k} ${x.y}</td><td>${x.e.toFixed(2)}</td><td>${x.o.toFixed(2)}</td><td>${END(x)}</td>${c(x.tr[1])}`]))}</div></details>` : ""}
      ${miss / (Z.rows + (Z.no.nf || 0) + (Z.no.ex || 0)) > 0.05 ? `<div class="fWarn">⚠️ ${miss} call(s) without a full premium: the result can be off</div>` : ""}
      <small>${wy === "1" ? "One rule for every index, fixed before the first run: the live INDEX calls (Nifty 50 only) use it." : `The same calls${wy === "f" ? ", only those after a day that closed with the call and with 60 % or more of a usual day's range used" : ""}: the SL stays till 1:2 is touched, then goes to 1:2, 1:3; 1:4 is booked. The live INDEX calls keep the SL from 1:1.`}${Z.nc ? ` Filter NOT FOUND: ${Z.nc} call(s).` : ""} The best of four indexes on old data looks better than it will be.${six ? " The 6 months are a part of the 5 years, not a new proof." : ""} ${me[7] ? `${me[5]}: weekly options till ${dm(me[7])}, monthly since then.` : SEL.s === "SENSEX" ? "Weekly options, from 15-May-23." : "Weekly options."} The next expiry when it expires today or tomorrow. With today's lot. Not checked: bid–ask. NOT FOUND: ${isNaN(Z.no.nf) ? Z.nf + " with minutes missing" : `${Z.nf} with minutes missing, ${Z.no.nf} without a premium${me[7] ? `, ${Z.no.ex} of another expiry` : ""}`}.${Z.no.iv > 0 ? ` IV too dear: ${Z.no.iv}.` : ""}</small></div>`;
  }
  // 🎯 Index 1:2 · 1:3 · 1:4 (25-Dec-2026, user): the same Nifty calls with the SL left where it was, all booked at 1:2, 1:3 or 1:4, else out at 15:15; beside
  // them the live way (SL trails). The minutes of the whole day are saved, so nothing is asked again. All rows have the same calls: one with minutes
  // missing for any of the four ways is in none of them. Only to look at: the live INDEX calls keep their rule
  const TO = [2, 3, 4], WAY = ["SL trails (live)", "1:2", "1:3", "1:4"];
  function fixed(sym) {
    sym = sym || "NIFTY"; const A = data(setOf(sym)), all = A.P.flatMap(p => p.rows).filter(x => x.s === sym), end = A.days[A.days.length - 1]; let nf = 0; if (!end) return null; const L = [];
    all.forEach(x => { if (!x.fx) x.fx = TO.map(k => { const g = Q3.play(false, x, x.P, 1, k); return { o: g.p, w: g.why === "SL" ? "SL" : g.why === "15:15" ? "15:15" : "T", nf: gaps(g, x.P) }; }); if (x.nf || x.fx.some(f => f.nf)) { nf++; return; } if (!(A.lot[sym] > 0)) return;
      const W = [{ o: x.o, w: x.z ? "SL" : x.l ? "T" : "15:15" }].concat(x.fx).map(f => ({ o: f.o, w: f.w, tr: money({ d: x.d, e: x.e, sl: x.sl, o: f.o }, A.lot[sym]) })); L.push({ d: x.d, h: x.h, k: x.k, y: x.y, e: x.e, sl: x.sl, lot: A.lot[sym], W }); });
    L.sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0); return { L, nf, days: A.days, from: add(end, -183), lot: A.lot[sym], odd: A.odd };
  }
  const tileT = () => S.busy === "x" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${Object.keys(G).length ? "SL not moved" : "Not run yet"}</span><small>6 months · 5 years</small>`;
  function pageT() {
    const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], dm = d => `${d.slice(8)}-${MN[+d.slice(5, 7) - 1]}-${d.slice(2, 4)}`, me = ALL.find(x => x[0] === SEL.s), H = setOf(SEL.s), ha = H === G2 ? S.xbAll : S.ixAll, Z = fixed(SEL.s), hd = K.CSS + `<div class="fBox"><div class="fHead">🎯 Booked at 1:2, 1:3 or 1:4 <small>${me[5]} · SL not moved · else out at 15:15</small></div>${pickS()}${K.barD(false, false, Object.keys(H).length ? "6" : true)}`; if (!Z) return hd + "</div>";
    const full = ha && Object.keys(H).length >= ha, warn = `${full ? "" : `<div class="fWarn">⏳ ${Object.keys(H).length}/${ha || "?"} parts - no verdict yet</div>`}${Z.odd ? '<div class="fWarn">⚠️ The premiums do not fit the expected expiry - send this to Claude before using the result</div>' : ""}`; if (!(Z.lot > 0)) return hd + warn + '<div class="fWarn">⚠️ Lot size NOT FOUND: ' + SEL.s + '</div></div>'; if (!Z.L.length) return hd + warn + '<div class="fWarn">No calls</div></div>';
    const c = v => `<td class="${cls(v)}">${inr(v)}</td>`, na = "<td>-</td>", tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`, of = (L, i) => L.map(x => Object.assign({}, x, { o: x.W[i].o, tr: x.W[i].tr })), H4 = ["Trails", "1:2", "1:3", "1:4"];
    const L6 = Z.L.filter(x => x.d >= Z.from), d0 = Z.days.find(d => d >= Z.from), dn = Z.days[Z.days.length - 1], main = L => tb(["Profit", "₹ / call", "₹ total", "Biggest fall", "t"], WAY.map((n, i) => { if (!L.length) return [n, na.repeat(5)]; const M = of(L, i), s = Q3.sum(M.map(x => x.tr)), R = Q3.report(M); return [n, `<td>${Math.round(s.w)} %</td>${c(s.m)}${c(R.tot)}${c(-R.dd)}<td>${s.t.toFixed(1)}</td>`]; }));
    const endT = L => tb(["Target", "SL", "15:15"], TO.map((k, j) => ["1:" + k, ["T", "SL", "15:15"].map(w => { const n = L.filter(x => x.W[j + 1].w === w).length; return L.length ? `<td>${n} · ${Math.round(n / L.length * 100)} %</td>` : na; }).join("")])), avg = (L, i, p) => L.reduce((a, x) => a + money({ d: x.d, e: x.e, sl: x.sl, o: x.W[i].o }, x.lot, p)[1], 0) / L.length, tot = (L, i) => L.reduce((a, x) => a + x.W[i].tr[1], 0);
    const V = { yes: "✅ In profit before 2025 and since 2025", weak: "⚠️ In profit, but it can be luck", no: "❌ A loss after charges", few: "⚠️ Too few calls" }, Y = [...new Set(Z.L.map(x => x.d.slice(0, 4)))], Mo = [...new Set(Z.days.filter(d => d >= Z.from).map(d => d.slice(0, 7)))];
    return hd + warn + `<div class="fSub">6 months · ${dm(d0)} → ${dm(dn)} · ${L6.length} calls</div>${main(L6)}
      <div class="fSub">${full ? "5 years" : "All so far"} · ${dm(Z.days[0])} → ${dm(dn)} · ${Z.L.length} calls</div>${main(Z.L)}${full ? WAY.map((n, i) => { const v = judge(of(Z.L, i)); return `<div class="${v === "yes" ? "fSub" : "fWarn"}">${n}: ${V[v]}</div>`; }).join("") : ""}
      <div class="fSub">Year by year · ₹ / call</div>${tb(H4, Y.map(y => { const M = Z.L.filter(x => x.d.slice(0, 4) === y); return [`${y} · ${M.length}`, H4.map((_, i) => c(tot(M, i) / M.length)).join("")]; }))}
      <div class="fSub">Last 6 months · ₹ total</div>${tb(H4, Mo.map(m => { const M = L6.filter(x => x.d.slice(0, 7) === m); return [`${MN[+m.slice(5) - 1]} ${m.slice(0, 4)} · ${M.length}`, H4.map((_, i) => c(tot(M, i))).join("")]; }))}
      <div class="fSub">How the calls ended · 6 months</div>${endT(L6)}<div class="fSub">… ${full ? "5 years" : "all so far"}</div>${endT(Z.L)}
      <div class="fSub">Bought dearer · ₹ / call · ${full ? "5 years" : "all so far"}</div>${tb(H4, [0, 0.5, 1, 2].map(p => [p ? p + " % dearer" : "At the call's price", H4.map((_, i) => c(avg(Z.L, i, p))).join("")]))}
      <details class="btD"><summary>Every call of 6 months · ${L6.length}</summary><div class="btT">${tb(["Option"].concat(H4), L6.slice().reverse().map(x => [`${dm(x.d).slice(0, 6)} ${x.h}`, `<td>${x.k} ${x.y}</td>${x.W.map(w => c(w.tr[1])).join("")}`]))}</div></details>
      <small>After charges, 1 lot (${Z.lot}). The same calls in every row. The best of several ways on old data looks better than it will be; the live INDEX calls (Nifty 50 only) keep their rule. Not checked: bid–ask.${Z.nf ? ` NOT FOUND: ${Z.nf} call(s) with minutes missing.` : ""}</small></div>`;
  }
  (async () => { await null; try { await load(); if (Object.keys(G).length) F.redraw(); } catch (e) {} })();
  window.mzIxBt = { run, tile, page, tileT, pageT, pick, _test: { gaps, view, fixed, series, G2, IX2, SEL, expiries, signals, result, money, data, judge, G, IX, setExp: x => { EXP = x; }, load } };
})();
