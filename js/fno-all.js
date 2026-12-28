"use strict";
/* 🔬 All shares (27-Dec-2026, user): the scan reads all F&O shares but gives only the 20 strongest of each side to the ten checks. Would the stocks strategy earn more if EVERY share went
   through the ten checks? Both ways are played on the same days, the same candles and the same premiums: "now" = the live scan (F.PER = 20 a side), "all" = no limit in step 1. Everything
   else is the live rule in both: best 8 of a scan, ten checks, a strike's first signal of the day decides, Nifty 0.5 % with the call, the share's index not against it, 10:00-14:00, option
   checks, the first two calls of a day, SL 10-15 %, 1:2, out at 15:15. Calls already saved by the 5-year run ("7p|", "7r|") are taken from there; only the missing ones are asked from
   Dhan. Own downloads begin with "ac|" / "ao|" and are thrown away after their part; results are kept as "xs|<part>". Nothing saved before is changed. The live calls do not change.
   The verdict was fixed before the first run (good()): at least 40 new calls, and "all" makes more than "now" before 2025, since 2025, bought 1 % dearer, and without its best 5 calls. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test, I = window.mzIxBt && mzIxBt._test, W = window.mzFind && mzFind._test; if (!K || !X || !Q3 || !I || !W) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, inr, cls } = K, SPLIT = "2025-01-01", R = {}, PX = "a", P80 = 80; let loaded = null;
  const load = () => loaded || (loaded = (async () => { for (const k of await dbKeys("xs|")) R[k.slice(3)] = await dbGet(k); F.redraw(); })().catch(() => { loaded = null; }));
  const clean = async a => { await dbDel((await dbKeys("ao|")).concat((await dbKeys("ac|")).filter(k => a == null || k.split("|")[3] >= a))); };
  const nap = () => new Promise(r => setTimeout(r, 0)), at0 = (d, h) => Date.parse(`${d}T${h}:00+05:30`) / 1000;
  // the 15-min candles of the shares' own indices, saved by the 5-year run
  async function ixCandles(j) { const I = {}; for (const k of await dbKeys("ix|")) I[k.slice(3)] = await dbGet(k); if (j.ix.some(x => !I[x.id])) throw new Error("The index candles are NOT FOUND on this phone"); return I; }
  const run = () => K.job("a", "errA", async () => {
    K.setPx(PX); S.strict = true; S.bad5 = 0; await load(); const keys = (await dbKeys("7p|")).map(k => k.slice(3)).sort().reverse(); if (!keys.length) throw new Error("the 5 years of share calls are NOT FOUND on this phone");
    K.say("Nifty's candles…"); const B = await W.candles(); if (!B.length) throw new Error("Nifty's candles are NOT FOUND on this phone");
    const { nd, sess } = X.sessions(B), J = await Q3.list(), bias = Q3.maker(await ixCandles(J), sess), id = await K.ids(), LM = (await X.lists()).m, mon = d => (LM[d.slice(0, 7)] || { s: {} }).s, idOf = s => id[X.NOWN[s]] || id[s];
    for (let i = 0; i < keys.length; i++) { const a = keys[i]; if (R[a]) continue; S.pre = `Part ${i + 1}/${keys.length} · ${a.slice(5, 7)}-${a.slice(0, 4)} · `; S.bad5 = 0; Object.assign(X.cp, { ok: 1, bad: 0, last: "" });
      const V = await dbGet("7p|" + a), Q = await dbGet("7r|" + a); if (!V || !V.calls || !Q || V.prem.length !== Q.rows.length) throw new Error("the saved part " + a + " cannot be read");
      const pcOf = d => { const b = B[nd.get(d) - 1]; return b ? b.c : null; }, days = Q.days.filter(d => nd.has(d) && sess.indexOf(d) >= 21), dayBars = d => { const o = []; for (let q = nd.get(d); q < B.length && day(B[q].t) === d; q++) o.push(B[q]); return o; };
      // only days on which Nifty was 0.5 % with a call at some scan of 10:00-13:45 can have a call; the last such scan ends the day
      const go = []; days.forEach(d => { const c = pcOf(d), L = dayBars(d).filter(b => hm(b.t) >= F.AG.FNO_FROM && hm(b.t) < F.AG.FNO_TO && nmOk(b, c)); if (L.length) go.push({ d, last: L[L.length - 1].t }); });
      const syms = [...new Set(go.flatMap(x => Object.keys(mon(x.d))))].sort(), H = new Map(), end = add(a, P80) > X.END7 ? X.END7 : add(a, P80); let k = 0, miss = 0;
      await K.pool(syms, 4, async s => { const q = idOf(s), A = q ? await K.candles(q, "NSE_EQ", "EQUITY", add(a, -P80), end) : null; K.say(`candles ${++k}/${syms.length}`); if (A && A[0].length) H.set(s, X.wrapT(A)); else miss++; });
      if (go.length && H.size < 50) throw new Error("candles of only " + H.size + " shares");
      const old = new Map(V.calls.map(c => [`${c.d}|${c.h}|${c.s}|${c.sd}`, c])), row = new Map(Q.rows.map((x, n) => [`${x.d}|${x.h}|${x.s}|${x.y === "PE" ? -1 : 1}`, [x, V.prem[n]]])), rows = [], no = { nf: 0, op: 0, ix: 0 }, ask = { saved: 0, dhan: 0 }, ex = new Map(); k = 0;
      // a call's option, once for both ways: { x } a row, { no: why }
      const opt = async c => { const key = `${c.d}|${c.h}|${c.s}|${c.side}`, w = row.get(key), o0 = old.get(key);
        if (w) { ask.saved++; return end1({ e: w[0].e, sl: Math.max(w[0].sl, F.tick(w[0].e * (1 - F.slTop / 100))), k: w[0].k, y: w[0].y, x: w[0].x }, w[1], c); }
        if (o0 && (o0.st === "th" || o0.st === "iv")) { ask.saved++; return { no: "op" }; }
        if (!(c.lot > 0)) return { no: "nf" }; ask.dhan++; if (!ex.has(c.d)) ex.set(c.d, X.expiries(c.d, sess)); const o = await X.realOption(c, idOf(c.s), ex.get(c.d)); if (!o || !o.sl) return { no: "nf" };
        if (o.lv !== "greeks" || o.thp == null || o.thp > F.PICK.THETA_MAX_PCT || o.iv > F.PICK.IV_HV_MAX * c.a.hv) return { no: "op" };
        const b = await X.strikeBars(o, idOf(c.s), c.d, null); return end1({ e: o.p, sl: Math.max(o.sl, F.tick(o.p * (1 - F.slTop / 100))), k: o.k, y: o.type, x: o.exp }, X.premPath(o, b), c); };
      const end1 = (x, P, c) => { if (!P || !P.length || !(x.e > x.sl)) return { no: "nf" }; const g = Q3.play(false, x, P, 1, 2), bad = I.gaps(g, P); return { x: { d: c.d, h: c.h, s: c.s, y: x.y, k: x.k, x: x.x, e: x.e, sl: x.sl, lot: c.lot, o: bad ? null : g.p, l: g.k, z: g.why === "SL" ? 1 : 0, ch: c.ch, rk: c.rk, P: c.rk > F.PER ? P : null } }; };
      let n = 0;
      for (let g = 0; g < go.length; g += 4) { const L = go.slice(g, g + 4), C = []; for (const x of L) { C.push(scanDay(x, H, B, nd, sess, mon, J, bias, pcOf(x.d), no)); K.say(`day ${++n}/${go.length} · ${rows.length} call(s)`); await nap(); if (S.stop) throw new Error("stopped"); }
        await K.pool(C, 4, async day1 => { const memo = new Map(), get = c => { const q = `${c.h}|${c.s}`; if (!memo.has(q)) memo.set(q, opt(c)); return memo.get(q); }, took = new Map();
          for (const w of ["now", "all"]) { const L1 = day1[w], got = new Set(); let m = 0; for (const c of L1) { if (m >= F.stDay) break; const o = await get(c); if (o.no) continue; const kk = `${c.s}|${o.x.k}${o.x.y}`; if (got.has(kk)) continue; got.add(kk); m++; const id2 = `${c.h}|${c.s}`, r = took.get(id2) || took.set(id2, Object.assign({}, o.x)).get(id2); r[w] = m; } }
          for (const p of memo.values()) { const o = await p; if (o.no) no[o.no]++; } rows.push(...took.values()); }); }
      rows.sort((x, y) => x.d + x.h + x.s < y.d + y.h + y.s ? -1 : 1); const v = { v: 1, at: Date.now(), days: days.length, d0: days[0], d1: days[days.length - 1], go: go.length, n: H.size, miss, no, ask, rows }; await dbPut("xs|" + a, v); R[a] = v; await clean(a); F.redraw(); }
    await clean();
  });
  const nmOk = (b, c, side) => c > 0 && b.o > 0 && (side ? side * (b.o / c - 1) * 100 >= 0.5 - 1e-9 : Math.abs(b.o / c - 1) * 100 >= 0.5 - 1e-9);
  // every scan of one day from 09:30 on, both ways side by side → the calls of each way that pass all share checks, in the live order. The loop is the one of scans() in js/fno-bt.js
  function scanDay(D, H, B, nd, sess, mon, J, bias, pc, no) {
    const d = D.d, d0 = sess[Math.max(0, sess.indexOf(d) - 21)], ni0 = nd.get(d0), base = nd.get(d), out = { now: [], all: [] }, seen = { now: new Set(), all: new Set() }, inn = mon(d), P = [], bad = new Set();
    H.forEach((x, s) => { const r = x.by.get(d); if (s in inn && r && r.i0 >= 1) P.push({ s, x, r, j: r.i0, hi: -Infinity, lo: Infinity, op: x.at(r.i0).o, pc: x.at(r.i0 - 1).c, r0: x.by.get(d0) }); });
    for (let q = 0; q < 25; q++) { const nb = B[base + q]; if (!nb || day(nb.t) !== d || nb.t > D.last) break; const T = nb.t, h = hm(T); if (h < "09:30" || h > "14:45") continue; const list = [], by = new Map();
      P.forEach(p => { if (p.end) return; let b = p.x.at(p.j); while (b.t < T) { p.hi = Math.max(p.hi, b.h); p.lo = Math.min(p.lo, b.l); if (++p.j > p.r.i1) { p.end = 1; return; } b = p.x.at(p.j); } if (b.t !== T || p.j === p.r.i0) return; const lp = b.o != null ? b.o : p.x.at(p.j - 1).c;
        list.push({ symbol: p.s, lastPrice: lp, open: p.op, dayHigh: Math.max(p.hi, lp), dayLow: Math.min(p.lo, lp), previousClose: p.pc, pChange: (lp / p.pc - 1) * 100 }); by.set(p.s, p); });
      const C = F.at(T, () => { const nf = F.niftyBias(B.slice(ni0, base + q)), Z = F.prefilter(list, 1e6), n = {}; return Z.map(c => { const p = by.get(c.symbol); n[c.side] = (n[c.side] || 0) + 1; return { c, rk: n[c.side], a: F.tenChecks(p.x.win(d, p.r0 ? p.r0.i0 : 0, p.j), nf, c.side) }; }); });
      for (const w of ["now", "all"]) C.filter(x => x.a && x.a.go === "now" && (w === "all" || x.rk <= F.PER)).sort((x, y) => (y.a.score - x.a.score) || (Math.abs(y.c.ch) - Math.abs(x.c.ch))).slice(0, F.TOP).forEach(x => { const { c, a, rk } = x; if (!(a.hv > 0)) return;
        const st = X.stepOf(c.lp), key = `${c.symbol}|${Math.round(c.lp / st) * st}|${c.side}`; if (seen[w].has(key)) return; seen[w].add(key);
        const rsi = a.chk.find(z => z.k === "rsi"); if (h < F.AG.FNO_FROM || h >= F.AG.FNO_TO || !rsi || rsi.ok !== true || a.block || a.score < 10 || !nmOk(nb, pc, c.side)) return;
        const ix = J.ix[J.s[c.symbol] == null ? J.ix.length - 1 : J.s[c.symbol]], v = bias(ix.id, d, T); if (v == null) { if (!bad.has(key)) { bad.add(key); no.ix++; } return; } if (v * c.side < 0) return;
        out[w].push({ d, h, t: T, s: c.symbol, side: c.side, lp: c.lp, a, ch: Math.abs(c.ch), rk, lot: inn[c.symbol] }); }); }
    return out;
  }
  // ₹ after charges on 1 lot; p = bought so many % dearer
  const money = (x, p) => { const e = x.e * (1 + (p || 0) / 100); return (x.o - e) * x.lot - X.cost(e, x.o, x.lot); };
  function facts(L) { const v = L.map(x => money(x)), n = v.length, sum = a => a.reduce((s, x) => s + x, 0), D = new Map(); L.forEach((x, i) => D.set(x.d, (D.get(x.d) || 0) + v[i])); let c = 0, pk = 0, dd = 0; [...D.keys()].sort().forEach(d => { c += D.get(d); pk = Math.max(pk, c); dd = Math.max(dd, pk - c); });
    return { n, win: n ? v.filter(x => x > 0).length / n * 100 : 0, avg: n ? c / n : null, tot: c, dd, old: sum(v.filter((x, i) => L[i].d < SPLIT)), neu: sum(v.filter((x, i) => L[i].d >= SPLIT)), b5: sum(v.slice().sort((a, b) => a - b).slice(0, -5)), dear: sum(L.map(x => money(x, 1))) }; }
  const good = (N, A, neu) => neu < 40 ? "few" : A.old > N.old && A.neu > N.neu && A.dear > N.dear && A.b5 > N.b5 ? "yes" : "no";
  const SAY = { few: "⚠️ Too few new calls to judge", yes: "✅ All shares were better on every check: can be tried on paper", no: "❌ All shares were not better on every check: keep 40" };
  function result() { const P = Object.keys(R).sort().map(a => R[a]), all = P.flatMap(p => p.rows), L = all.filter(x => x.o != null), now = L.filter(x => x.now), al = L.filter(x => x.all), neu = al.filter(x => !x.now), lost = now.filter(x => !x.all), N = facts(now), A = facts(al); return { P, now, al, neu, lost, N, A, gone: all.length - L.length, say: good(N, A, neu.length) }; }
  function page() {
    load(); const Z = result(), all = (X.parts5() || []).length, np = Z.P.length, dm = d => d.split("-").reverse().join("-"), c = v => v == null ? "<td>-</td>" : `<td class="${cls(v)}">${inr(v)}</td>`, row = (n, f) => `<tr><td class="btN">${n}</td><td>${f.n}</td>${f.n ? `<td>${Math.round(f.win)} %</td>${c(f.avg)}${c(f.tot)}` : "<td>-</td><td>-</td><td>-</td>"}</tr>`, sum = f => Z.P.reduce((s, p) => s + f(p), 0);
    let h = `<div class="fStatus">${np ? "" : "Not run yet · "}about 1 to 2 hours in all; it can be stopped and goes on later</div>`;
    if (np) { const full = np >= all, cmp = [["Before 2025", "old"], ["Since 2025", "neu"], ["Bought 1 % dearer", "dear"], ["Without the best 5", "b5"]];
      h = `<div class="fSub">${dm(Z.P[0].d0)} → ${dm(Z.P[np - 1].d1)} · 1 lot, after charges</div><div class="${full && Z.say === "yes" ? "fSub" : "fWarn"}">${full ? SAY[Z.say] : `⏳ ${np}/${all} parts - no verdict yet`}</div>
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>₹ / call</th><th>₹ total</th></tr></thead><tbody>${row("40 checked (now)", Z.N)}${row("All shares checked", Z.A)}${row("… new calls", facts(Z.neu))}${row("… calls given up for them", facts(Z.lost))}</tbody></table></div>
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th>₹ total</th><th>40 (now)</th><th>All</th><th></th></tr></thead><tbody>${cmp.map(([n, k]) => `<tr><td class="btN">${n}</td>${c(Z.N[k])}${c(Z.A[k])}<td>${Z.A[k] > Z.N[k] ? "✅" : "❌"}</td></tr>`).join("")}<tr><td class="btN">Biggest fall</td>${c(-Z.N.dd)}${c(-Z.A.dd)}<td></td></tr></tbody></table></div>
      <div class="fStatus">NOT FOUND, not counted: ${Z.gone} with minutes missing · ${sum(p => p.no.nf)} without a premium · ${sum(p => p.no.ix)} without their index · ${sum(p => p.miss)} share(s) without candles</div>${window.mzSend ? mzSend.barA() : ""}`; }
    return K.CSS + `<div class="fBox"><div class="fHead">🔬 All shares <small>40 or all in the ten checks?</small></div>${K.barD(false, false, "a")}${h}<small>First ${F.stDay} calls of a day in both. Real premiums, without the bid–ask. The live calls stay at 40 till you decide.</small></div>`;
  }
  const tile = () => { load(); const n = Object.keys(R).length, m = X.parts5().length; return S.busy === "a" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${n ? n >= m ? "Done" : `${n}/${m} parts` : "Not run yet"}</span><small>40 or all shares?</small>`; };
  window.mzAll = { run, page, tile, _test: { R, result, facts, money, good, scanDay, load, ixCandles, reset: () => { Object.keys(R).forEach(k => delete R[k]); loaded = null; } } };
})();
