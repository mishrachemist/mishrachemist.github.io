"use strict";
/* 🎯 The Nifty strategy in the backtest (26-Dec-2026, user). Which of the saved calls of js/fno-ixbt.js pass its filter? The filter itself is nxFilter in js/fno.js - the
   one the live calls go through - and it gets only candles that were closed before the call. Everything is on the phone ("xw|", "5c|IDX_I|13|"): nothing is asked from Dhan. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, I = window.mzIxBt && mzIxBt._test; if (!K || !I) return; const { F, dbGet, dbKeys, day, hm } = K;
  // Nifty's 15-minute candles of the 5 years
  async function candles() {
    const m = new Map(); for (const k of (await dbKeys("5c|IDX_I|13|")).sort()) { const A = await dbGet(k); if (A && A[0]) for (let i = 0; i < A[0].length; i++) { const h = hm(A[0][i]); if (h >= "09:15" && h <= "15:29") m.set(A[0][i], { t: A[0][i], o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: 0 }); } }
    return [...m.values()].sort((a, b) => a.t - b.t);
  }
  // x.f2 = 1 the call passes, 0 it does not, null = NOT FOUND; x.u = a usual 15-minute candle before the call, for its SL
  function markWith(A, B) {
    const D = [], at = new Map(), no = new Map(B.map((b, i) => [b.t, i])); B.forEach(b => { const d = day(b.t); let x = D[D.length - 1]; if (!x || x.d !== d) { D.push(x = { d, bs: [], h: -Infinity, l: Infinity, c: 0 }); at.set(d, D.length - 1); } x.bs.push(b); x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; });
    A.P.flatMap(p => p.rows).filter(x => x.s === "NIFTY").forEach(x => { const n = at.get(x.d), t = Date.parse(`${x.d}T${x.h}:00+05:30`) / 1000, r = n == null ? null : F.nxFilter(D.slice(Math.max(0, n - 11), n), D[n].bs.filter(b => b.t < t), x.y === "CE" ? 1 : -1); const i = no.get(t); x.u = i == null ? null : F.usual15(B.slice(Math.max(0, i - 15), i)); x.f2 = r && x.u > 0 ? r.ok : null; x.w2 = null; });
  }
  let MK = "", busy = false, err = ""; const sig = () => Object.entries(I.G).map(([k, g]) => k + g.rows.length).sort().join();
  async function mark() { if (busy) return; busy = true; const s = sig(); err = ""; try { const B = await T.candles(); if (!B.length) throw new Error("Nifty's candles on this phone: press ▶ Update"); markWith(I.data(), B); } catch (e) { err = String(e && e.message || e); } finally { MK = s; busy = false; F.redraw(); } }
  function marked() { if (!Object.keys(I.G).length) return false; if (MK !== sig() || !err && Object.values(I.G).some(g => g.rows.some(x => x.s === "NIFTY" && x.f2 === undefined))) { mark(); return false; } return !err; }
  const markErr = () => MK === sig() ? err : "";
  const fixed = per => window.mzIxBt ? mzIxBt.fixed("N", per) : null;
  const T = { candles, markWith }; window.mzFind = { fixed, marked, markErr, _test: T };
})();
