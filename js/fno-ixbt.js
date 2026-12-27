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
  const IX2 = [["BANKNIFTY", "25", 25000, 110000, "I25", "Bank Nifty", "2021-12-01", "2024-11-13"], ["FINNIFTY", "27", 12000, 60000, "I27", "Fin Nifty", "2021-12-01", "2024-11-19"]], G2 = {};
  // 26-Dec-2026 (user): only Nifty 50 is shown and updated; what the phone has of the other indexes stays there
  const ONE = !window.__allShares, ALL = ONE ? [IX[0]] : [IX[0], IX2[0], IX2[1], IX[1]];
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
  function signals(sym, B, nifty, sess, from, to, h0, h1) {      // h0, h1 = other hours than the live ones, for a study
    h0 = h0 || F.AG.FNO_FROM; h1 = h1 || F.AG.FNO_TO;
    const by = new Map(), nb = new Map(), out = []; B.forEach((b, i) => { const d = day(b.t), r = by.get(d); if (r) r[1] = i; else by.set(d, [i, i]); }); nifty.forEach((b, i) => nb.set(b.t, i)); const n0 = new Map(); nifty.forEach((b, i) => { const d = day(b.t); if (!n0.has(d)) n0.set(d, i); });
    sess.forEach((d, n) => { if (n < 21 || d < from || d > to || !by.has(d)) return; const d0 = sess[n - 21], a0 = (by.get(d0) || [0])[0], [i0, i1] = by.get(d); if (!i0) return; const pc = B[i0 - 1].c; let hi = -Infinity, lo = Infinity;
      for (let i = i0; i <= i1; i++) { const b = B[i], h = hm(b.t); if (i > i0 && h >= h0 && h < h1 && nb.has(b.t)) {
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
  async function expDays() { if (!EXP) { const r = await fetch("data/fno-index-expiries.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Expiry days: HTTP " + r.status); const j = await r.json(); if (!j || !j.m || !["NIFTY", "BANKNIFTY", "FINNIFTY"].every(s => j.m[s] && j.m[s].length >= (s === "NIFTY" ? 200 : 100))) throw new Error("The expiry days are not complete"); EXP = Object.assign({ next: j.next }, j.m); } return EXP; }
  const run = () => K.job("x", "errX", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; await load(); K.say("Nifty…"); const today = day(Date.now() / 1000), from = add(today, -5 * 365 + 5);
    await expDays();
    const lots = await F.lots().catch(() => ({})), C = {}; let sess = null;
    for (const [set, H, key] of ONE ? [[[IX[0]], G, "xw"]] : [[IX, G, "xw"], [IX2, G2, "xb"]]) {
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
      const sg = Object.fromEntries(set.map(x => [x[0], L.filter(c => c.s === x[0]).length])); const old = ONE && had ? had.rows.filter(x => x.s !== "NIFTY") : [];      /* what is there of the Sensex stays */ H[q] = { v: 1, days: T, sig: L.length, sg, why, fit: fit.length ? fit[Math.floor(fit.length / 2)] : null, lot: Object.assign({}, old.length ? had.lot : {}, lot), rows: R.concat(old) }; await dbPut(key + "|" + q, H[q]); await dbDel((await dbKeys("5o|I")).concat(await dbKeys("5o|B"), await dbKeys("5o|M"))); F.redraw();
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
  const PER = ONE ? [["6", "6 months", 183], ["1", "1 year", 365]] : [["6", "6 months", 183], ["5", "5 years", 0]], okP = v => PER.some(x => x[0] === v), SEL = { s: "NIFTY", p: PER[1][0] };      // 26-Dec-2026 (user): 6 months and 1 year (before: 5 years); the 5 years stay saved on the phone try { const v = JSON.parse(localStorage.getItem("ixSel1") || "{}"); if (ALL.some(x => x[0] === v.s)) SEL.s = v.s; if (okP(v.p)) SEL.p = v.p; } catch (e) {}
  const setOf = s => IX2.some(x => x[0] === s) ? G2 : G;
  function pick(a) { const [, k, v] = a.split("~"); if (k === "s" && ALL.some(x => x[0] === v)) SEL.s = v; if (k === "p" && okP(v)) SEL.p = v; try { localStorage.setItem("ixSel1", JSON.stringify(SEL)); } catch (e) {} F.redraw(); }
  const chips = (k, L) => `<div class="fBar" style="flex-wrap:wrap">${L.map(([v, n]) => `<button type="button" data-act="dhsel~${k}~${v}" class="scrGo ${SEL[k] === v ? "on" : ""}" style="${SEL[k] === v ? "" : "background:transparent!important;border:1px solid rgba(148,163,184,.45)!important;color:inherit!important"}" aria-pressed="${SEL[k] === v}">${n}</button>`).join("")}</div>`, pickS = () => ONE ? "" : chips("s", ALL.map(x => [x[0], x[5]]));
  function tile(rd) { if (rd || !F.native()) return ""; if (S.busy === "x") return "<span>Running…</span><small>keep the app open</small>"; const n = Object.keys(G).length + (ONE ? 0 : Object.keys(G2).length), all = S.ixAll ? S.ixAll + (ONE ? 0 : S.xbAll || S.ixAll) : 0; return `<span>${n ? (all && n < all ? `${n}/${all} parts` : PER.map(x => x[1]).join(" · ")) : "Not run yet"}</span><small>${ONE ? "the strategy on real premiums" : "Nifty · Bank · Fin · Sensex"}</small>`; }
  // the calls of one index in the chosen time. 6 months = the last 183 days of the saved 5 years, nothing is asked for them
  // way "g" (26-Dec-2026, user) = the Nifty strategy: only the calls that pass its filter (js/fno-find.js), the SL by the market (nxSl of js/fno.js, 5-15 %) and never moved, all booked at 1:2
  function from2(x) { if (!x.w2) { const sl = F.nxSl(x.e, x.u), g = Q3.play(false, { e: x.e, sl }, x.P, 1, 2); x.w2 = { sl, o: g.p, l: g.k, z: g.why === "SL" ? 1 : 0, m: g.why === "15:15" ? SQM : min0(x.P) + g.m, nf: gaps(g, x.P) }; } return x.w2; }
  const back = per => ({ 6: 183, 1: 365 })[per] || 0;      // days looked back; 0 = everything
  const min0 = P => X.PMIN - P.length / 3 + 1;
  function view(sym, per, way) {
    const H = setOf(sym), A = data(H), end = A.days[A.days.length - 1]; if (!end) return null; const from = back(per) ? add(end, -back(per)) : A.days[0], D = A.days.filter(d => d >= from), on = x => x.s === sym && x.d >= from, P = A.P.filter(p => p.days.some(d => d >= from)), all = H === G2 ? S.xbAll : S.ixAll;
    const w = k => P.reduce((n, p) => n + (p.why[k + "|" + sym] != null ? p.why[k + "|" + sym] : p.sg ? 0 : NaN), 0), rows = A.P.flatMap(p => p.rows).filter(on);
    if (way === "g") {
      if (!(window.mzFind && mzFind.marked())) return { wait: 1, err: window.mzFind ? mzFind.markErr() : "not loaded" }; const Y = rows.filter(x => x.f2 === 1), bad = x => x.nf || from2(x).nf, nf = Y.filter(bad).length, nc = rows.filter(x => x.f2 == null && !x.nf).length;
      return { from, days: D, short: A.days[0] > from, full: !!all && A.P.length >= all, parts: A.P.length, all, lot: A.lot[sym], odd: P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)).length, L: A.L.filter(x => on(x) && x.f2 === 1 && !bad(x)).map(x => { const y = Object.assign({}, x, from2(x)); y.tr = money(y, A.lot[sym]); y.out = y.o; return y; }), nf, nc, rows: Y.length + nc, no: { nf: 0, ex: 0, iv: 0 } };
    }
    return { from, days: D, short: A.days[0] > from, full: !!all && A.P.length >= all, parts: A.P.length, all, lot: A.lot[sym], odd: P.filter(p => p.fit != null && (p.fit < 0.8 || p.fit > 1.25)).length, L: A.L.filter(on).map(x => Object.assign({}, x, { out: x.o })), nf: rows.filter(x => x.nf).length, rows: rows.length, no: { nf: w("nf"), ex: w("ex"), iv: w("iv") } };
  }
  // the strategy's calls with as many lots as "💰 My money" buys (js/fno.js MNY.sim): a call for which the money is not enough is left out and counted
  function funded(Z) { if (!Z || Z.wait || !(Z.lot > 0)) return Z; const M = F.MNY.get(), L = Z.L.slice().sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0), N = F.MNY.sim(L, M.m, M.s, M.r), Q = L.map((x, i) => { const y = Object.assign({}, x, { lot: x.lot * N[i], n: N[i], out: x.o }); if (N[i]) y.tr = money(y, y.lot); return y; }).filter(x => x.n), n = Q.map(x => x.n); return Object.assign({}, Z, { L: Q, no1: L.length - Q.length, M, n0: n.length ? Math.min(...n) : 0, n1: n.length ? Math.max(...n) : 0 }); }
  const strat = (kind, per) => funded(kind === "S" ? window.mzStBt ? mzStBt.view(per) : null : view("NIFTY", per, "g"));
  function fixed(kind, per) { const V = strat(kind, per); if (!V || V.wait || !V.L.length || (back(per) ? V.short : !V.full)) return null; const R = Q3.report(V.L); return { n: V.L.length, win: V.L.filter(x => x.tr[1] > 0).length, tot: R.tot, dd: R.dd }; }
  function page(kind) {
    const ST = kind === "S";
    const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], dm = d => `${d.slice(8)}-${MN[+d.slice(5, 7) - 1]}-${d.slice(2, 4)}`, me = ST ? ["STOCKS", "", 0, 0, "", "Stocks"] : ALL.find(x => x[0] === SEL.s), six = SEL.p !== "5", pn = PER.find(x => x[0] === SEL.p)[1], wy = ONE ? "g" : "", Z = ONE ? strat(kind, SEL.p) : view(SEL.s, SEL.p, wy), done = (ONE ? [G] : [G, G2]).every((H, i) => { const a = i ? S.xbAll : S.ixAll; return a && Object.keys(H).length >= a; });
    const top = K.CSS + `<div class="fBox"><div class="fHead">${ST ? "📊 Stocks backtest" : ONE ? "📊 Nifty backtest" : "📊 Index backtest"} <small>${me[5]} · ${pn}</small></div>${pickS()}${chips("p", PER)}${ST ? Z && Z.full ? "" : K.barD(true) : K.barD(false, false, done ? "6" : true)}`; if (!Z) return top + `<div class="fWarn">${me[5]}: not run yet</div></div>`; if (Z.wait) return top + (Z.err ? `<div class="fWarn">NOT FOUND: ${K.esc(Z.err)}</div></div>` : '<div class="fSub">Reading the calls…</div></div>');
    const L = Z.L, c = v => `<td class="${cls(v)}">${inr(v)}</td>`, na = n => "<td>-</td>".repeat(n), tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`, li = R => R.map(([n, v, k]) => `<div class="btR"><span>${n}</span><b class="${k == null ? "" : cls(k)}">${v}</b></div>`).join(""), rs = (n, v) => [n, inr(v), v];
    const warn = `<div class="fSub">${dm(Z.days[0])} → ${dm(Z.days[Z.days.length - 1])} · ${Z.days.length} days</div>${!six && !Z.full ? `<div class="fWarn">⏳ ${Z.parts}/${Z.all || "?"} parts - no verdict yet</div>` : six && Z.short ? `<div class="fWarn">⏳ Only from ${dm(Z.days[0])} on the phone so far</div>` : ""}${Z.odd ? `<div class="fWarn">⚠️ The premiums do not fit the expected expiry in ${Z.odd} part(s) - send this to Claude before using the result</div>` : ""}`;
    const cmp = () => ONE ? "" : `<div class="fSub">All indexes · ${pn}</div>${tb(["Calls", "Profit", "R / call", "₹ / call", "₹ total", "t"], ALL.map(x => { const V = view(x[0], SEL.p); if (!V) return [x[5], '<td colspan="6">not run yet</td>']; if (!(V.lot > 0)) return [x[5], '<td colspan="6">Lot size NOT FOUND</td>']; const s = Q3.sum(V.L.map(y => y.tr)); return [x[5] + (V.full ? "" : " ⏳"), s.n ? `<td>${s.n}</td><td>${Math.round(s.w)} %</td><td class="${cls(s.r)}">${(s.r > 0 ? "+" : s.r < 0 ? "−" : "") + Math.abs(s.r).toFixed(2)}</td>${c(s.m)}${c(V.L.reduce((a, y) => a + y.tr[1], 0))}<td>${s.t.toFixed(1)}</td>` : "<td>0</td>" + na(5)]; }))}`;
    if (!(Z.lot > 0)) return top + warn + `<div class="fWarn">⚠️ Lot size NOT FOUND: ${SEL.s}</div></div>`; if (!L.length) return top + warn + '<div class="fWarn">No calls in these days</div>' + cmp() + "</div>";
    const s = Q3.sum(L.map(x => x.tr)), T = Q3.traded(L), R = Q3.report(L), dear = p => L.reduce((a, x) => a + money(x, x.lot, p)[1], 0) / L.length, U = six ? 7 : 4, Mo = [...new Set(Z.days.map(d => d.slice(0, U)))], tot = M => M.reduce((a, x) => a + x.tr[1], 0), win = M => M.length ? Math.round(M.filter(x => x.tr[1] > 0).length / M.length * 100) + " %" : "-";
    const END = x => x.z ? "SL" : x.l ? "1:" + x.l : "15:15", ends = [["SL", x => x.z], [wy === "g" ? "15:15, below 1:2" : "15:15, below 1:1", x => !x.z && !x.l]].concat(wy === "g" ? [["1:2, all booked", x => x.l === 2]] : [["1:1", x => x.l === 1], ["1:2", x => x.l === 2], ["1:3", x => x.l === 3], ["1:4, all booked", x => x.l === 4]]), V5 = { yes: "✅ In profit before 2025 and since 2025", weak: "⚠️ In profit, but it can be luck", no: "❌ A loss after charges", few: "⚠️ Too few calls" };
    const v = wy === "g" ? "⚠️ Chosen on these same days: the live calls must confirm it" : !six ? (Z.full ? V5[judge(L)] : "") : s.n < 30 ? "⚠️ Too few calls" : s.m <= 0 ? "❌ A loss after charges" : s.t >= 2 ? "✅ In profit after charges" : "⚠️ In profit, but it can be luck", wk = me[7] && !six ? [["Weekly options · till " + dm(me[7]), x => x.d <= me[7]], ["Monthly options · since then", x => x.d > me[7]]] : [], row = M => M.length ? `<td>${M.length}</td><td>${(M.length / Z.days.length * 5).toFixed(1)}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}` : "<td>0</td>" + na(4), miss = Z.nf + (Z.no.nf || 0) + (Z.no.ex || 0);
    return top + warn + `${v ? `<div class="${v[0] === "✅" ? "fSub" : "fWarn"}">${v}</div>` : ""}<div class="fSub">After charges · ${Z.M ? `₹${Z.M.m.toLocaleString("en-IN")}, ${Z.M.r ? `risk ${Z.M.r} % in one call` : `${Z.M.s} % in one call`}` : `1 lot (${Z.lot})`}</div>${Z.M ? li([["Lots a call", Z.n0 === Z.n1 ? Z.n0 : `${Z.n0} to ${Z.n1}`], ["Profit on the money", (tot(L) < 0 ? "−" : "") + Math.abs(tot(L) / Z.M.m * 100).toFixed(0) + " %", tot(L)], ["Biggest fall", `${inr(-R.dd)} · ${(R.dd / Z.M.m * 100).toFixed(0)} % of the money`, -R.dd]].concat(Z.no1 ? [[Z.M.r ? "1 lot too big for the risk, not bought" : "Money not enough, not bought", Z.no1]] : [])) : ""}${tb(["Calls", "a week", "Profit", "₹ / call", "₹ total"], [[me[5], row(L)]].concat([["CE", "CALL (CE)"], ["PE", "PUT (PE)"]].map(([y, n]) => [n, row(L.filter(x => x.y === y))])))}
      ${ST && Z.one ? `<div class="fSub">Number of the day · 1 lot each</div>` + tb(["Calls", "Profit", "₹ / call", "₹ total"], [[`🥇🥈 First ${F.stDay}, taken`, x => x.nr <= F.stDay], ["Later, not taken", x => x.nr > F.stDay]].map(([n, f]) => { const v = Z.one.filter(f).map(x => money(x, x.lot, 0)[1]), t = v.reduce((a, x) => a + x, 0); return [n, v.length ? `<td>${v.length}</td><td>${Math.round(v.filter(x => x > 0).length / v.length * 100)} %</td>${c(t / v.length)}${c(t)}` : "<td>0</td>" + na(3)]; })) : ""}
      ${wk.length ? tb(["Calls", "Profit", "₹ / call", "₹ total"], wk.map(([n, f]) => { const M = L.filter(f); return [n, M.length ? `<td>${M.length}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}` : "<td>0</td>" + na(3)]; })) : ""}${cmp()}
      <div class="fSub">${six ? "Month by month" : "Year by year"}</div>${tb(["Calls", "Profit", "₹ / call", "₹ total"], Mo.map(m => { const M = L.filter(x => x.d.slice(0, U) === m); return [six ? `${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}` : m, M.length ? `<td>${M.length}</td><td>${win(M)}</td>${c(tot(M) / M.length)}${c(tot(M))}` : "<td>0</td>" + na(3)]; }))}
      <div class="fSub">Total trade</div>${li([["Bought", inr(T.b)], ["Sold", inr(T.s)], ["Total trade (bought + sold)", inr(T.t)], rs("Before charges", T.g), ["Charges", inr(T.x)], ["Profit, % of the money bought", (T.m < 0 ? "−" : "") + Math.abs(T.m / T.b * 100).toFixed(2) + " %", T.m]])}
      <div class="fSub">What it asks of you</div>${li([rs("₹ / call, bought 0.5 % dearer", dear(0.5)), rs("… 1 % dearer", dear(1)), rs("… 2 % dearer", dear(2)), rs("Biggest fall", -R.dd), rs("Worst day", R.worst), ["Losing days in a row", R.ld], ["Losing calls in a row", R.lc], ["Money for a day's calls, average", inr(R.pay)], ["… the most", inr(R.payMost)]])}
      <div class="fSub">How the calls ended</div>${li(ends.map(([n, f]) => { const k = L.filter(f).length; return [n, `${k} · ${(k / L.length * 100).toFixed(1)} %`]; }))}
      ${six ? `<details class="btD"><summary>Every call · ${L.length}</summary><div class="btT">${tb(["Option", "Bought", "Sold", "End", "₹"], L.slice().reverse().map(x => [`${dm(x.d).slice(0, 6)} ${x.h}`, `<td style="white-space:normal">${ST ? (x.nr <= F.stDay ? ["🥇 ", "🥈 "][x.nr - 1] : "") + x.s + " " : ""}${x.k} ${x.y}${x.n ? " ×" + x.n : ""}</td><td>${x.e.toFixed(2)}</td><td>${x.o.toFixed(2)}</td><td>${END(x)}</td>${c(x.tr[1])}`]))}</div></details>` : ""}
      ${window.mzSend && !ST ? mzSend.bar() : ""}${miss / (Z.rows + (Z.no.nf || 0) + (Z.no.ex || 0)) > 0.05 ? `<div class="fWarn">⚠️ ${miss} call(s) without a full premium: the result can be off</div>` : ""}
      <small>${ST ? "Stocks strategy: all 10 checks, Nifty 0.5 % or more with the call, the share's index not against it, only the first 2 calls of a day; SL 10–15 % by the share's candles, not moved, all booked at 1:2." : wy === "g" ? "Nifty strategy: INDEX call, yesterday closed with it, 60 % or more of a usual day\'s range used today; SL 5–15 % by the market (¾ of what a usual 15-minute candle moves the premium), not moved, all booked at 1:2." : "One rule for every index, fixed before the first run."}${Z.nc ? ` Filter NOT FOUND: ${Z.nc} call(s).` : ""} ${ONE ? "" : "The best of four indexes on old data looks better than it will be."}${six ? ONE ? " Both times are a part of the 5 years the strategy was chosen on, not a new proof." : " The 6 months are a part of the 5 years, not a new proof." : ""} ${me[7] ? `${me[5]}: weekly options till ${dm(me[7])}, monthly since then.` : SEL.s === "SENSEX" ? "Weekly options, from 15-May-23." : ST ? "Monthly options." : "Weekly options."} The next expiry when it expires today or tomorrow.${ONE ? " Profits are put aside, losses make the next call smaller. Big lots cannot always be bought at one price." : " With today's lot."} Not checked: bid–ask. NOT FOUND: ${isNaN(Z.no.nf) ? Z.nf + " with minutes missing" : `${Z.nf} with minutes missing, ${Z.no.nf} without a premium${me[7] ? `, ${Z.no.ex} of another expiry` : ""}`}.${Z.no.iv > 0 ? ` IV too dear: ${Z.no.iv}.` : ""}</small></div>`;
  }
  (async () => { await null; try { await load(); if (Object.keys(G).length) F.redraw(); } catch (e) {} })();
  window.mzIxBt = { run, tile, page, pick, fixed, _test: { expDays, min0, funded, strat, back, gaps, view, series, G2, IX2, SEL, expiries, signals, result, money, data, judge, G, IX, setExp: x => { EXP = x; }, load } };
})();
