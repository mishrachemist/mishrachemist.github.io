"use strict";
/* 📊 Stocks backtest (26-Dec-2026, user): the stocks strategy that is live (js/fno.js stockOf: all ten checks, Nifty 0.5 % or more with the call, share's index not against it; booked at
   1:2, SL 10-15 % and never moved) on every saved call of the 5-year run and its real minutes ("7p|", "7r|"). Only on the phone: nothing is asked from Dhan. The page itself is the one of js/fno-ixbt.js. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test, I = window.mzIxBt && mzIxBt._test, W = window.mzFind && mzFind._test; if (!K || !X || !Q3 || !I || !W) return;
  const { F, dbGet, dbKeys, add, day } = K; let D = null, busy = false, err = "", have = 0;
  async function make() {
    if (busy) return; busy = true; err = "";
    try {
      const K7 = (await dbKeys("7p|")).sort(); have = K7.length; if (!K7.length) throw new Error("the 5 years of share calls on this phone"); const O = await Q3.load(), id = x => x.d + x.h + x.s + x.y, M = new Map(O.L.map(x => [id(x), x.rel])), B = await W.candles(), at = new Map(), pc = new Map(); if (!B.length) throw new Error("Nifty's candles on this phone");
      let ld = "", lc = null, pv = null; B.forEach(b => { const d = day(b.t); if (d !== ld) { pv = lc; ld = d; } at.set(b.t, b.o); pc.set(d, pv); lc = b.c; });
      const L = [], days = []; const nf = [], nc = []; for (const k of K7) { const V = await dbGet(k), R = await dbGet("7r|" + k.slice(3)); if (!V || !R || V.prem.length !== R.rows.length) continue; days.push(...R.days);
        R.rows.forEach((x0, i) => { const x = Object.assign({}, x0, { sl: Math.max(x0.sl, F.tick(x0.e * (1 - F.slTop / 100))) }); const P = V.prem[i]; if (!P || !P.length || !x.f || !(x.lot > 0) || !(x.e > x.sl) || !M.has(id(x))) return; const s0 = at.get(Date.parse(`${x.d}T${x.h}:00+05:30`) / 1000), c0 = pc.get(x.d); const z = F.stockOf({ a: { score: x.f.sc }, q: { side: x.y === "PE" ? -1 : 1 }, opt: { p: x.e, sl: x.sl } }, s0 > 0 && c0 > 0 ? (s0 / c0 - 1) * 100 : null);
          if (z.nm == null) { if (x.f.sc >= 10) nc.push(x.d); return; } if (!z.ok) return; const g = Q3.play(false, x, P, 1, 2); if (I.gaps(g, P)) { nf.push(x.d); return; } L.push({ d: x.d, h: x.h, s: x.s, k: x.k, y: x.y, x: x.x, e: x.e, sl: x.sl, o: g.p, l: g.k, z: g.why === "SL" ? 1 : 0, m: g.why === "15:15" ? 915 : I.min0(P) + g.m, lot: x.lot }); }); await new Promise(q => setTimeout(q, 0)); }
      L.sort((a, b) => a.d + a.h + a.s < b.d + b.h + b.s ? -1 : 1); D = { L, days: [...new Set(days)].sort(), nf, nc, parts: K7.length, all: X.parts5().length };
    } catch (e) { err = String(e && e.message || e); D = null; } finally { busy = false; F.redraw(); }
  }
  // the same shape as mzIxBt's view
  function view(per) {
    if (!D) { if (!err) make(); return { wait: 1, err }; } const end = D.days[D.days.length - 1], n = I.back(per), from = n ? add(end, -n) : D.days[0], on = a => a.filter(d => d >= from).length, nf = on(D.nf), nc = on(D.nc), L = D.L.filter(x => x.d >= from);
    return { from, days: D.days.filter(d => d >= from), short: D.days[0] > from, full: D.parts >= D.all, parts: D.parts, all: D.all, lot: 1, odd: 0, L, nf, nc, rows: L.length + nf + nc, no: { nf: 0, ex: 0, iv: 0 } };
  }
  const tile = () => "<span>6 months · 1 year</span><small>⭐⭐⭐ on real premiums</small>";
  window.mzStBt = { view, tile, ready: () => !!D, reset: () => { D = null; err = ""; }, _test: { make, get: () => D } };
})();
