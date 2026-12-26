"use strict";
/* 🔬 Why SL, why target (26-Dec-2026, user): the Nifty calls of "📊 Index backtest" (js/fno-ixbt.js), looked at one by one. Only measured things, no opinion:
   1. what pushed the premium from the buying to the selling price: the option is priced again (Black-Scholes) with the volatility it had when it was bought
      - Nifty's move, then the time gone, and what is left = volatility (and the bid / last-trade noise). Nifty is known in 15-minute candles, so its value at the
      minute of the end is only known between that candle's low and high: the value that fits the premium best is taken (at 15:15 it is exact). Volatility gets
      only what no value of that candle explains, so its part is "at least";
   2. how an SL came: at once, after no profit, or after a profit that was smaller than 1:1;
   3. what the premium did after the SL, on the same day;
   4. what Nifty did from the call till 15:15 (nobody knows this at the call);
   5. what was known at the call: FEAT, fixed before the first look. Lowest against highest group; "holds" = same direction before 2025 and since 2025 and too big
      for chance even with this many looks (|z| ≥ 2.9). No rule is made or changed here.
   Everything is on the phone already ("xw|", "5c|IDX_I|13|"): nothing is asked from Dhan. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test, I = window.mzIxBt && mzIxBt._test; if (!K || !X || !Q3 || !I) return;
  const { S, F, dbGet, dbKeys, day, hm, inr, cls } = K, SPLIT = "2025-01-01", SQM = 15 * 60 + 15, ZMIN = 2.9;
  const ts = (d, h) => Date.parse(`${d}T${h}:00+05:30`) / 1000, mins = h => +h.slice(0, 2) * 60 + +h.slice(3, 5), yrs = (x, t) => (Date.parse(x + "T10:00:00Z") / 1000 - t) / (365 * 86400), avg = L => L.length ? L.reduce((a, v) => a + v, 0) / L.length : 0;
  async function candles() {
    const m = new Map(); for (const k of (await dbKeys("5c|IDX_I|13|")).sort()) { const A = await dbGet(k); if (A && A[0]) for (let i = 0; i < A[0].length; i++) { const h = hm(A[0][i]); if (h >= "09:15" && h <= "15:29") m.set(A[0][i], { t: A[0][i], o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: 0 }); } }
    return [...m.values()].sort((a, b) => a.t - b.t);
  }
  // the value between a and b (f goes up or down all the way) where f = v; the nearer end when v is outside
  function solve(f, a, b, v) { const up = f(b) >= f(a), lo = up ? a : b, hi = up ? b : a; if (v <= f(lo)) return lo; if (v >= f(hi)) return hi; let p = lo, q = hi; for (let i = 0; i < 60; i++) { const m = (p + q) / 2; if (f(m) < v) p = m; else q = m; } return (p + q) / 2; }
  function one(x, B, at, by, sess) {
    const P = x.P, n = P.length / 3, m0 = X.PMIN - n + 1, side = x.y === "CE" ? 1 : -1, t0 = ts(x.d, x.h), i = at.get(t0), D = by.get(x.d), nd = D ? D[2] : -1; if (i == null || nd < 21) return null;
    const R = x.e - x.sl, g = Q3.play(true, x, P, 1), m1 = g.why === "15:15" ? SQM : m0 + g.m, s0 = B[i].o, q = v => v * x.e / 1000, T0 = yrs(x.x, t0), T1 = yrs(x.x, ts(x.d, "00:00") + m1 * 60), kx = v => s => X.bs(x.y, s, x.k, T1, v), E = D[1];
    // 1. what pushed
    const f0 = v => X.bs(x.y, s0, x.k, T0, v); if (!(f0(0.02) < x.e && f0(3) > x.e)) return null; const iv = solve(f0, 0.02, 3, x.e), ci = at.get(ts(x.d, "00:00") + (m1 - (m1 - 555) % 15) * 60); if (ci == null) return null;
    const c = B[ci], ex = m1 === SQM, s1 = ex ? c.o : solve(kx(iv), c.l, c.h, x.o), a1 = X.bs(x.y, s1, x.k, T0, iv), a2 = X.bs(x.y, s1, x.k, T1, iv), part = [(a1 - x.e) / R, (a2 - a1) / R, (x.o - a2) / R];
    // 2. the way there; 3. the way after an SL
    let best = 0, after = null; for (let m = 0; m < n && m0 + m < SQM; m++) { const h = P[m * 3]; if (!h) continue; const r = (q(h) - x.e) / R; if (m0 + m < m1) best = Math.max(best, r); else if (m0 + m > m1) after = Math.max(after == null ? -9 : after, r); }
    // 4. Nifty from the call till 15:15
    const z = at.get(ts(x.d, "15:15")), end = z == null ? null : side * (B[z].o / s0 - 1) * 100;
    // 5. known at the call
    const d21 = by.get(sess[nd - 21])[0], pc = B[D[0] - 1].c, a = F.at(t0, () => F.indexChecks(B.slice(d21, i), F.niftyBias(B.slice(d21, i)), side));
    return { d: x.d, h: x.h, k: x.k, y: x.y, out: x.z ? "SL" : x.l ? "T" : "15:15", l: x.l, tr: x.tr, part, min: m1 - m0, best, after, end, iv: iv * 100, s1,
      f: { tm: mins(x.h), y: side, ex: Math.round((Date.parse(x.x) - Date.parse(x.d)) / 864e5), sc: x.sc, rsi: a && a.rsi != null ? side * (a.rsi - 50) : null, mv: side * (s0 / pc - 1) * 100, gap: side * (B[D[0]].o / pc - 1) * 100, hv: a && a.hv, sl: R / x.e * 100, th: x.th, nr: 0 } };
  }
  // [key, name, how a value is written, fixed groups or null = three groups of the same size]
  const p1 = v => v.toFixed(1), p2 = v => v.toFixed(2) + " %", FEAT = [["tm", "Time of the call", null, [["10:00–10:59", v => v < 660], ["11:00–11:59", v => v >= 660 && v < 720], ["12:00–13:59", v => v >= 720]]], ["y", "CALL or PUT", null, [["CALL (CE)", v => v > 0], ["PUT (PE)", v => v < 0]]],
    ["ex", "Days to expiry", null, [["2–3 days", v => v <= 3], ["4–5 days", v => v === 4 || v === 5], ["6 days and more", v => v >= 6]]], ["sc", "Checks passed", null, [["7 of 8", v => v === 7], ["8 of 8", v => v === 8]]], ["nr", "Call of the day", null, [["First", v => v === 0], ["Later", v => v > 0]]],
    ["rsi", "RSI, away from 50", p1], ["mv", "Nifty's move that day before the call", p2], ["gap", "Nifty's opening gap, in the call's direction", p2], ["hv", "Volatility of Nifty (HV 20)", v => p1(v) + " %"], ["sl", "SL, % of the premium", null, [["below 15 %", v => v < 15], ["15 to 25 %", v => v >= 15 && v < 25], ["25 % and more", v => v >= 25]]], ["th", "Lost to time a day, % of the premium", v => p1(v) + " %"]];
  function groups([k, , w, fx], L) {
    const V = L.filter(x => x.f[k] != null); if (fx) return fx.map(([n, f]) => [n, V.filter(x => f(x.f[k]))]).filter(g => g[1].length); const s = V.map(x => x.f[k]).sort((a, b) => a - b); if (s.length < 9) return [];
    const a = s[Math.floor(s.length / 3)], b = s[Math.floor(s.length * 2 / 3)]; return [["below " + w(a), V.filter(x => x.f[k] < a)], [w(a) + " to " + w(b), V.filter(x => x.f[k] >= a && x.f[k] < b)], [w(b) + " and more", V.filter(x => x.f[k] >= b)]].filter(g => g[1].length);
  }
  // first against last group: result a call in R (after charges)
  function verdict(G) {
    if (G.length < 2) return ["few", 0]; const A = G[0][1], B = G[G.length - 1][1], r = L => L.map(x => x.tr[2]), va = L => { const m = avg(L); return L.reduce((s, v) => s + (v - m) ** 2, 0) / (L.length - 1) / L.length; }, df = f => { const a = A.filter(f), b = B.filter(f); return a.length < 15 || b.length < 15 ? null : avg(r(b)) - avg(r(a)); };
    const o = df(x => x.d < SPLIT), n = df(x => x.d >= SPLIT); if (o == null || n == null) return ["few", 0]; const z = (avg(r(B)) - avg(r(A))) / Math.sqrt(va(r(A)) + va(r(B))); return [o * n > 0 && Math.abs(z) >= ZMIN ? "holds" : o * n > 0 && Math.abs(z) >= 2 ? "maybe" : "chance", z];
  }
  let D = null, busy = false, err = ""; const sig = () => Object.entries(I.G).map(([k, g]) => k + g.rows.length).sort().join();
  async function make() {
    if (busy) return; busy = true; err = ""; const s = sig();
    try { const B = await candles(), at = new Map(B.map((b, i) => [b.t, i])), by = new Map(), sess = []; B.forEach((b, i) => { const d = day(b.t), r = by.get(d); if (r) r[1] = i; else { by.set(d, [i, i, sess.length]); sess.push(d); } });
      const A = I.data(), all = A.L.filter(x => x.s === "NIFTY"), L = []; let no = 0; for (let j = 0; j < all.length; j++) { const r = one(all[j], B, at, by, sess); if (r) L.push(r); else no++; if (j % 40 === 39) await new Promise(q => setTimeout(q, 0)); }
      const nd = {}; L.forEach(x => { x.f.nr = nd[x.d] = (nd[x.d] == null ? -1 : nd[x.d]) + 1; }); D = { s, L, no, all: all.length, days: A.days, lot: A.lot.NIFTY, odd: A.odd, full: S.ixAll && Object.keys(I.G).length >= S.ixAll };
    } catch (e) { err = String(e && e.message || e); D = { s, L: [], no: 0, all: 0, days: [] }; } finally { busy = false; F.redraw(); }
  }
  const tile = () => S.busy === "x" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${Object.keys(I.G).length ? "Reasons" : "Not run yet"}</span><small>Nifty 50 · call by call</small>`;
  const PUSH = ["Nifty's move", "Time", "Volatility"], main = x => { const sg = x.out === "SL" || x.tr[1] < 0 ? -1 : 1; let b = 0; x.part.forEach((v, i) => { if (v * sg > x.part[b] * sg) b = i; }); return b; };
  const HOW = [["Within 15 minutes", x => x.min <= 15], ["Later, never 0.25 in profit", x => x.min > 15 && x.best < 0.25], ["Later, had 0.25 to 0.5 of 1:1", x => x.min > 15 && x.best >= 0.25 && x.best < 0.5], ["Later, had 0.5 or more of 1:1", x => x.min > 15 && x.best >= 0.5]];
  const AFTER = [["Never back at the buying price", x => x.after == null || x.after < 0], ["Back at it, not at 1:1", x => x.after != null && x.after >= 0 && x.after < 1], ["Reached 1:1 after the SL", x => x.after != null && x.after >= 1 && x.after < 2], ["Reached 1:2 or more after the SL", x => x.after != null && x.after >= 2]];
  const RAN = [["Went on, 0.3 % or more", v => v >= 0.3], ["Little: −0.3 % to 0.3 %", v => v > -0.3 && v < 0.3], ["Turned round, 0.3 % or more", v => v <= -0.3]];
  function page() {
    const hd = K.CSS + '<div class="fBox"><div class="fHead">🔬 Why SL, why target <small>Nifty 50 · call by call</small></div>'; if (!Object.keys(I.G).length) return hd + '<div class="fWarn">First run "📊 Index backtest"</div></div>';
    if (!D || D.s !== sig()) { make(); return hd + '<div class="fSub">Looking at every call…</div></div>'; } if (err) return hd + `<div class="fWarn">⚠️ ${K.esc(err)}</div></div>`; const L = D.L; if (!L.length) return hd + `<div class="fWarn">${D.all ? "NOT FOUND: Nifty's candles are not on the phone any more. Press ▶ Update in “🕰️ Index 6 months”" : "No calls"}</div></div>`;
    const dm = d => d.split("-").reverse().join("-"), c = v => `<td class="${cls(v)}">${inr(v)}</td>`, pc = (a, b) => b ? Math.round(a / b * 100) + " %" : "-", rr = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2), tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN" style="white-space:normal">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`;
    const O = [["SL", L.filter(x => x.out === "SL")], ["1:1 or more", L.filter(x => x.out === "T")], ["15:15, below 1:1", L.filter(x => x.out === "15:15")]], SLs = O[0][1], med = V => { const s = V.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; }, rm = L => avg(L.map(x => x.tr[1]));
    const VD = { holds: "✅ holds in both halves", maybe: "⚠️ same in both halves, but can be chance", chance: "➖ no clear difference", few: "➖ too few calls" };
    return hd + `<div class="fSub">${dm(D.days[0])} → ${dm(D.days[D.days.length - 1])} · ${L.length} calls</div>${D.full ? "" : '<div class="fWarn">⏳ The backtest is not complete yet</div>'}${D.odd ? '<div class="fWarn">⚠️ The premiums do not fit the expected expiry - send this to Claude before using the result</div>' : ""}
      ${tb(["Calls", "Share", "₹ / call", "Minutes, middle"], O.map(([n, M]) => [n, `<td>${M.length}</td><td>${pc(M.length, L.length)}</td>${M.length ? c(rm(M)) : "<td>-</td>"}<td>${M.length ? med(M.map(x => x.min)) : "-"}</td>`]))}
      <div class="fSub">1 · What pushed the premium · average, in R</div>${tb(PUSH.concat("Together"), O.map(([n, M]) => { const v = [0, 1, 2].map(i => avg(M.map(x => x.part[i]))); return [n, M.length ? v.concat(v[0] + v[1] + v[2]).map(z => `<td class="${cls(z)}">${rr(z)}</td>`).join("") : "<td>-</td>".repeat(4)]; }))}
      <div class="fSub">The biggest push</div>${tb(PUSH, O.slice(0, 2).map(([n, M]) => [n, [0, 1, 2].map(i => { const k = M.filter(x => main(x) === i).length; return `<td>${k} · ${pc(k, M.length)}</td>`; }).join("")]))}
      <div class="fSub">2 · How the SL came · ${SLs.length} calls</div>${tb(["Calls", "Share"], HOW.map(([n, f]) => { const k = SLs.filter(f).length; return [n, `<td>${k}</td><td>${pc(k, SLs.length)}</td>`]; }))}
      <div class="fSub">3 · The same day after the SL</div>${tb(["Calls", "Share"], AFTER.map(([n, f]) => { const k = SLs.filter(f).length; return [n, `<td>${k}</td><td>${pc(k, SLs.length)}</td>`]; }))}
      <div class="fSub">4 · Nifty from the call till 15:15 · not known at the call</div>${tb(["Calls", "SL", "1:1 or more", "₹ / call"], RAN.map(([n, f]) => { const M = L.filter(x => x.end != null && f(x.end)); return [n, `<td>${M.length} · ${pc(M.length, L.length)}</td><td>${pc(M.filter(x => x.out === "SL").length, M.length)}</td><td>${pc(M.filter(x => x.out === "T").length, M.length)}</td>${M.length ? c(rm(M)) : "<td>-</td>"}`]; }))}
      <div class="fSub">5 · What was known at the call</div>${FEAT.map(f => { const G = groups(f, L), v = verdict(G); return `<div class="fSub" style="color:#f1d27a">${f[1]}</div>${tb(["Calls", "SL", "₹ / call", "till 2024", "since 2025"], G.map(([n, M]) => { const h = q => { const Z = M.filter(q); return Z.length ? c(rm(Z)) : "<td>-</td>"; }; return [n, `<td>${M.length}</td><td>${pc(M.filter(x => x.out === "SL").length, M.length)}</td>${c(rm(M))}${h(x => x.d < SPLIT)}${h(x => x.d >= SPLIT)}`]; }))}<small style="display:block;margin-bottom:6px">${VD[v[0]]}</small>`; }).join("")}
      <small>R = the distance from the buying price to the first SL; after charges only in the ₹ columns, 1 lot (${D.lot}). Volatility = what Nifty's move and the time cannot explain, so "at least". With ${FEAT.length} looks, one or two seem to matter by luck alone: only ✅ is worth a test on new, live calls. Nothing is changed in the live rule.${D.no ? ` NOT FOUND: ${D.no} call(s) without Nifty's candles or a fitting volatility.` : ""}</small></div>`;
  }
  window.mzWhy = { tile, page, _test: { make, get: () => D, one, groups, verdict, FEAT, solve, candles, main, HOW, AFTER, RAN, reset: () => { D = null; } } };
})();
