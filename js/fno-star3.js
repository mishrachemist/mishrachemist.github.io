"use strict";
/* ⭐⭐⭐ rule (25-Dec-2026, user): the best half of the ⭐ calls, traded with the user's trailing SL (from the evening of 25-Dec-2026: at 1:1 the SL goes up to 1:1; at 1:2 the SL goes up to 1:2, at 1:3 to 1:3; 1:4 is
   the last target, everything is booked there).
   What "best" is comes from the 5-year run's saved calls ("7r|", "7p|", index candles "ix|"), only from things known when the call comes:
   every feature is cut into groups, each group gets whole points = how much better (in 0.01 R a call, after charges) its calls of 2022-24 were than
   all calls of 2022-24, pulled towards 0 when the group is small. A call's points are added up. The limit is the middle value of the
   calls since 2025 (their results are not used for it), so about half of the calls pass. 2025 and 2026 are the test.
   Calls against the share's own index are left out first, as in the live Screener. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test; if (!K || !X) return;
  const { F, dbGet, dbKeys, day, r2, inr, cls, esc } = K, SQM = 15 * 60 + 15, ND = "13", SHRINK = 300, TRAIN = "2025-01-01";
  const PER = [["2022-24", d => d < TRAIN], ["2025", d => d >= TRAIN && d < "2026"], ["2026", d => d >= "2026"]];
  let J = null; async function list() { if (J) return J; const r = await fetch("data/fno-index.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Index list: HTTP " + r.status); const j = await r.json(); if (!j || !j.s || !j.ix || j.ix[j.ix.length - 1].id !== ND) throw new Error("The index list is not complete"); return J = j; }
  // the state of an index just before T, by the Screener's own Nifty rule: 1 bullish, -1 bearish, 0 mixed, null = its last finished candle is missing
  function maker(I, sess) {
    const at = new Map(sess.map((d, i) => [d, i])), mem = new Map(), first = new Map();
    const low = (t, v) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < v) a = m + 1; else b = m; } return a; }, ts = d => Date.parse(d + "T00:00:00+05:30") / 1000;
    return (id, d, T) => { const k = id + "|" + T; if (mem.has(k)) return mem.get(k); const s = I[id]; let v = null;
      if (s && s.t.length && at.has(d)) { const e = low(s.t, T); if (e > 0 && s.t[e - 1] === T - 900 && day(s.t[e - 1]) === d) {
        const fk = id + "|" + d; if (!first.has(fk)) first.set(fk, low(s.t, ts(sess[Math.max(0, at.get(d) - 21)]))); const B = []; for (let i = first.get(fk); i < e; i++) B.push({ t: s.t[i], o: s.c[i], h: s.c[i], l: s.c[i], c: s.c[i] });
        const b = F.at(T, () => F.niftyBias(B)); if (b.up != null) v = b.up ? 1 : b.dn ? -1 : 0; } }
      mem.set(k, v); return v; };
  }
  // P = [high, low, close] a minute in 1/1000 of the entry price. The SL that stood at the start of a minute is looked at first; a level reached in a
  // minute lifts the SL at the end of that minute (closed below it = out at the new SL). A minute wholly under the SL = out at its high,
  // one wholly above 1:4 (trailing) = booked at its low. Without trailing the target is always sold at its own price (26-Dec-2026): one wrong minute in Dhan's
  // data (RECLTD, 15-Mar-2024: 18.40 → 110.01 → 18.40) had been counted as a sale at 110.01 and made more than half of the stocks' 5-year profit.
  // low = the first level that lifts the SL: 1 = the live rule from 25-Dec-2026 evening, 2 = the way before
  function play(trail, x, P, low, to) {      // to = another target than 1:2 for a call without trailing
    const e = x.e, R = e - x.sl, n = P.length / 3, m0 = X.PMIN - n + 1, q = v => v * e / 1000; let sl = x.sl, k = 0, last = e; low = low || 2; const top = trail ? 4 : to || 2, tg = e + top * R;
    for (let m = 0; m < n && m0 + m < SQM; m++) { const h = P[m * 3]; if (!h) continue; const H = q(h), Lo = q(P[m * 3 + 1]), C = q(P[m * 3 + 2]);
      if (Lo <= sl + e * 5e-4) return { p: m > 0 && H < sl ? H : sl, k, why: "SL", m }; last = C;
      if (H >= tg - e * 5e-4) return { p: trail && m > 0 && Lo > tg ? Lo : tg, k: top, why: "T" + top, m }; if (!trail) continue;
      const g = Math.floor((H - e) / R + 5e-4 * e / R); if (g >= low && g > k) { k = g; sl = F.tick(e + g * R); if (C <= sl) return { p: sl, k, why: "SL", m }; } }
    return { p: last, k, why: "15:15" };
  }
  // 25-Dec-2026 (user): how the call is bought. SL and targets stay at the call's own prices. From minute m1 on, bought at b; in the minute of a limit
  // fill (soft) only the SL is looked at, because nobody knows whether the high came before the fill.
  function playFrom(x, P, m1, b, soft, low) {
    low = low || 2; const e = x.e, R = e - x.sl, n = P.length / 3, m0 = X.PMIN - n + 1, q = v => v * e / 1000, tg = e + 4 * R; let sl = x.sl, k = 0, last = b;
    for (let m = m1; m < n && m0 + m < SQM; m++) { const h = P[m * 3]; if (!h) continue; const H = q(h), Lo = q(P[m * 3 + 1]), C = q(P[m * 3 + 2]);
      if (Lo <= sl + e * 5e-4) return { p: m > m1 && H < sl ? H : sl, k }; last = C; if (soft && m === m1) continue;
      if (H >= tg - e * 5e-4) return { p: m > m1 && Lo > tg ? Lo : tg, k: 4 };
      const g = Math.floor((H - e) / R + 5e-4 * e / R); if (g >= low && g > k) { k = g; sl = F.tick(e + g * R); if (C <= sl) return { p: sl, k }; } }
    return { p: last, k };
  }
  // the order goes in one minute after the call, at the call's price, for 5 minutes; filled only when the premium trades at least one tick below it
  const LIM = 5;
  function limitFill(x, P) { const n = P.length / 3; for (let m = 1; m <= LIM && m < n; m++) { const l = P[m * 3 + 1]; if (P[m * 3] && l <= 999 && l * x.e / 1000 <= x.e - 0.05 + x.e * 5e-4) return m; } return -1; }
  // the opposite (25-Dec-2026): watch for LIM minutes; a premium that traded a tick below the call's price is left alone, any other is bought at the price
  // of the last of these minutes - not when that is already at 1:2 or more
  function waitBuy(x, P) { if (limitFill(x, P) >= 0) return null; let b = 0; for (let m = 1; m <= LIM && m < P.length / 3; m++) if (P[m * 3]) b = P[m * 3 + 2] * x.e / 1000; return b > x.sl && b < x.e + 2 * (x.e - x.sl) ? b : null; }
  // ---- fewer SL hits? (25-Dec-2026, user) ----  the same calls with the SL up from 1:2 on (the way before, cu[0]) and already from 1:1 on (live, cu[1]).
  // Tried the same day on this data and taken out again (user): the SL to the buying price at 1:1, selling after 45 / 60 minutes, the SL up later than at the
  // level, a limit order for 5 minutes (a loss in both years), buying a minute later. cu, w5, h1 end with 1 when the first SL was hit.
  const LOWS = [2, 1], lowName = low => low === 1 ? "Now: at 1:1, SL to 1:1" : "Before: SL up from 1:2";
  const hitSl = (g, x) => g.k === 0 && g.p <= x.sl + 0.005 ? 1 : 0;
  function buys(x, P) {
    const R = (x.e - x.sl) * x.lot, bw = waitBuy(x, P), h = low => { if (bw == null) return null; const g = playFrom(x, P, LIM + 1, bw, false, low), m = (g.p - bw) * x.lot - X.cost(bw, g.p, x.lot); return [x.d, m, m / R, bw, g.p, hitSl(g, x)]; };
    return { w5: h(2), h1: h(1) };
  }
  const mn = h => +h.slice(0, 2) * 60 + +h.slice(3, 5), dte = x => Math.round((Date.parse(x.x) - Date.parse(x.d)) / 864e5), f = k => x => x.f[k];
  // [key, name, value, cuts: a list = fixed limits, 0 = the values themselves, 3 = thirds of the 2022-24 calls]
  const FEAT = [["tm", "Time", x => mn(x.h) / 60, [11, 12, 13]], ["sc", "Score", f("sc"), 0], ["nf", "Nifty with the call", f("nf"), 0], ["ix", "Own index with the call", x => x.rel, 0],
    ["rs", "RSI strength", x => x.f.rs == null ? null : x.y === "PE" ? r2(100 - x.f.rs) : x.f.rs, 3], ["rv", "Volume ×", f("rv"), 3], ["ch", "Share's move today %", f("ch"), 3], ["hm", "HV ÷ middle HV", f("hm"), 3],
    ["iv", "IV ÷ HV", f("iv"), 3], ["th", "Theta % a day", f("th"), 3], ["sl", "SL % of premium", x => r2((x.e - x.sl) / x.e * 100), 3], ["dt", "Days to expiry", dte, 3]];
  const grp = (g, v) => v == null || !isFinite(v) ? -1 : g.v ? g.v.indexOf(v) : g.c.filter(w => v >= w).length;
  const points = (M, x) => M.g.reduce((s, g, i) => { const j = grp(g, FEAT[i][2](x)); return s + (j < 0 ? 0 : g.p[j]); }, 0);
  function learn(L) {      // L = calls with .now / .tr = [day, ₹, R]
    const T = L.filter(x => x.d < TRAIN), all = T.reduce((s, x) => s + x.tr[2], 0) / T.length;
    const g = FEAT.map(([k, , val, cut]) => { const v = T.map(val), G = { k }; if (cut === 0) G.v = [...new Set(v)].filter(z => z != null).sort((a, b) => a - b); else if (cut === 3) { const o = v.filter(z => z != null).sort((a, b) => a - b); G.c = [...new Set([o[Math.floor(o.length / 3)], o[Math.floor(o.length * 2 / 3)]])]; } else G.c = cut;
      const n = G.v ? G.v.length : G.c.length + 1, A = Array.from({ length: n }, () => [0, 0]); T.forEach((x, i) => { const j = grp(G, v[i]); if (j >= 0) { A[j][0]++; A[j][1] += x.tr[2]; } }); G.p = A.map(([q, s]) => q ? Math.round((s / q - all) * 100 * q / (q + SHRINK)) || 0 : 0); return G; });
    const M = { g }, z = L.filter(x => x.d >= TRAIN).map(x => points(M, x)).sort((a, b) => a - b), n = z.length; let best = null;
    [...new Set(z)].forEach(c => { const w = Math.abs(z.filter(q => q >= c).length / n - 0.5); if (!best || w < best[1]) best = [c, w]; }); M.cut = best ? best[0] : 0; return M;
  }
  // 25-Dec-2026: the rule is fixed now - the page plays the live one (js/fno.js, S3; made with learn() on the calls saved then) and does not make a new one
  const live = () => ({ cut: F.s3.cut, g: FEAT.map(([k]) => { const [c, p, v] = F.s3.g[k]; return v ? { k, v: c, p } : { k, c, p }; }) });
  const ruleText = M => `S3 ${M.cut} ` + M.g.map(g => `${g.k}:${(g.v || g.c).join("/")}=${g.p.join("/")}`).join(" ");
  function sum(L) {      // L = [day, ₹, R]; t = days as the unit
    const n = L.length; if (!n) return { n: 0, m: 0, r: 0, t: 0, w: 0 }; let m = 0, r = 0, w = 0; const D = new Map(); L.forEach(([d, a, b]) => { m += a; r += b; if (a > 0) w++; const g = D.get(d) || [0, 0]; g[0]++; g[1] += b; D.set(d, g); });
    const a = r / n; let z = 0; D.forEach(g => { z += (g[1] - g[0] * a) ** 2; }); return { n, m: m / n, r: a, t: z > 0 ? r / Math.sqrt(z) : 0, w: w / n * 100 };
  }
  const fresh = () => ({ L: [], parts: 0, nf: 0, ag: 0, days: [], ix: 0 });
  function add(R, W, bias, j, o) {
    o.days.push(...R.days); R.rows.forEach((x, i) => { const P = W.prem[i]; if (!x.f || !x.a || !x.a[0] || !P || !(x.lot > 0) || !(x.e > x.sl)) return;
      const T = Date.parse(`${x.d}T${x.h}:00+05:30`) / 1000, z = j.ix[j.s[x.s] == null ? j.ix.length - 1 : j.s[x.s]], v = bias(z.id, x.d, T); if (v == null) { o.nf++; return; } const rel = v * (x.y === "PE" ? -1 : 1); if (rel < 0) { o.ag++; return; }
      const c = { d: x.d, h: x.h, s: x.s, y: x.y, x: x.x, e: x.e, sl: x.sl, f: x.f, rel: rel > 0 ? 1 : 0 }; c.cu = LOWS.map(low => { const g = play(true, x, P, low), m = (g.p - x.e) * x.lot - X.cost(x.e, g.p, x.lot); if (low === 1) Object.assign(c, { out: g.p, lot: x.lot }); return [x.d, m, m / ((x.e - x.sl) * x.lot), g.k, hitSl(g, x)]; }); c.tr = c.cu[1]; Object.assign(c, buys(x, P)); o.L.push(c); });
  }
  // ---- the backtest of the ⭐⭐⭐ calls (25-Dec-2026, user), 1 lot each, after charges ----
  const month = d => d.slice(0, 7), MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // bought p % dearer than the call's price (late, or the bid-ask), sold at the same prices
  const late = (x, p) => { const e = x.e * (1 + p / 100); return (x.out - e) * x.lot - X.cost(e, x.out, x.lot); };
  // the same call as a ⭐⭐⭐½ one: bought at the price after 5 minutes (w5 = [day, ₹, R, price paid, price sold])
  const half = x => Object.assign({}, x, { tr: x.w5, e: x.w5[3], out: x.w5[4] });
  // 25-Dec-2026 (user): how much was traded: premium × lot of every call, bought and sold; the charges = what is missing between them and the profit
  function traded(L) { let b = 0, s = 0, m = 0; L.forEach(x => { b += x.e * x.lot; s += x.out * x.lot; m += x.tr[1]; }); return { b, s, t: b + s, g: s - b, x: s - b - m, m }; }
  function report(L) {
    const D = new Map(); L.forEach(x => { const g = D.get(x.d) || { n: 0, m: 0, pay: 0 }; g.n++; g.m += x.tr[1]; g.pay += x.e * x.lot; D.set(x.d, g); }); const days = [...D.keys()].sort(), V = days.map(d => D.get(d)), nd = V.length || 1;
    let c = 0, pk = 0, dd = 0, st = 0, ld = 0, s2 = 0, lc = 0; V.forEach(g => { c += g.m; pk = Math.max(pk, c); dd = Math.max(dd, pk - c); st = g.m < 0 ? st + 1 : 0; ld = Math.max(ld, st); });
    L.slice().sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0).forEach(x => { s2 = x.tr[1] < 0 ? s2 + 1 : 0; lc = Math.max(lc, s2); });
    return { n: L.length, days: V.length, tot: c, up: V.filter(g => g.m > 0).length / nd * 100, avg: L.length / nd, most: Math.max(0, ...V.map(g => g.n)), pay: V.reduce((a, g) => a + g.pay, 0) / nd, payMost: Math.max(0, ...V.map(g => g.pay)), best: Math.max(0, ...V.map(g => g.m)), worst: Math.min(0, ...V.map(g => g.m)), dd, ld, lc };
  }
  // does the live rule (js/fno.js) choose the same calls?
  const liveSame = o => o.L.filter(x => (F.s3.points(Object.fromEntries(FEAT.map(([k, , val]) => [k, val(x)]))) >= F.s3.cut) === (x.pt >= o.M.cut)).length;
  // good only when in 2025 and in 2026 the SL is hit less often and neither R nor ₹ a call is lower (the live way had to be the better one in 2022-24 first: it was)
  const phone = (h, b) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${b.map(([n, r]) => `<tr><td class="btN" style="white-space:normal">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`;
  const pct = (L, f) => L.length ? L.filter(f).length / L.length * 100 : 0;
  function cutPick(T) {
    const A = LOWS.map((_, i) => PER.map(([, f]) => { const L = T.filter(x => f(x.d)).map(x => x.cu[i]), s = sum(L); s.sl = pct(L, v => v[4]); return s; })), good = j => A[1][j].sl < A[0][j].sl && A[1][j].r >= A[0][j].r && A[1][j].m >= A[0][j].m;
    return { A, ok: !A[1][1].n || !A[1][2].n ? "few" : good(1) && good(2) ? "yes" : good(1) || good(2) ? "half" : "no" };
  }
  function cutBox(T) {
    const Z = cutPick(T), N = T.filter(x => x.d >= TRAIN), c = v => `<td class="${cls(v)}">${inr(v)}</td>`, H = PER.map(p => p[0]), rows = f => LOWS.map((low, i) => [lowName(low), f(i)]);
    const V = { yes: "✅ Fewer SL hits and not less money, in 2025 and in 2026", half: "⚠️ Better in only one of the two years", no: "❌ Not better: the SL hits saved cost as much or more elsewhere", few: "⚠️ Too few calls" };
    return `<div class="fSub">Fewer SL hits? · SL hit, % of the ⭐⭐⭐ calls</div>${phone(H, rows(i => Z.A[i].map(z => `<td>${z.sl.toFixed(1)} %</td>`).join("")))}
      <div class="fSub">… and ₹ / call after charges</div>${phone(H, rows(i => Z.A[i].map(z => c(z.m)).join("")))}<div class="${Z.ok === "yes" ? "fSub" : "fWarn"}">${V[Z.ok]}</div>
      <div class="fSub">2025-26 · ${N.length} calls, 1 lot each</div>${phone(["₹ total", "Biggest fall", "In profit"], rows(i => { const r = report(N.map(x => Object.assign({}, x, { tr: x.cu[i] }))); return c(r.tot) + c(-r.dd) + `<td>${Math.round(pct(N, x => x.cu[i][1] > 0))} %</td>`; }))}
      <small>A test on old data that was used often: also a good result must first show itself live, without money. ⭐⭐⭐ calls follow the last row from 28-Dec-2026.</small>
      <div class="fSub">${F.half} · the same question · ₹ / call</div>${halfTab(T)}<small>${F.half} calls still follow the first row.</small>`;
  }
  // ⭐⭐⭐½ calls (bought after 5 minutes without a dip) with the SL up from 1:2 on (w5, live) and already from 1:1 on (h1)
  function halfTab(T) {
    const H = T.filter(x => x.w5), W = [["Now: SL up from 1:2", "w5"], ["At 1:1, SL to 1:1", "h1"]], c = v => `<td class="${cls(v)}">${inr(v)}</td>`, N = H.filter(x => x.d >= TRAIN);
    return phone(PER.map(p => p[0]), W.map(([n, k]) => [n, PER.map(([, g]) => c(sum(H.filter(x => g(x.d)).map(x => x[k])).m)).join("")])) +
      phone(["SL hit", "Biggest fall", "In profit"], W.map(([n, k]) => { const r = report(N.map(x => Object.assign({}, x, { tr: x[k], e: x[k][3] }))); return [n, `<td>${Math.round(pct(N, x => x[k][5]))} %</td>` + c(-r.dd) + `<td>${Math.round(pct(N, x => x[k][1] > 0))} %</td>`]; }));
  }
  function backtest(o) {
    const T = o.L.filter(x => x.pt >= o.M.cut), Y = [...new Set(T.map(x => x.d.slice(0, 4)))].sort(), Mo = [...new Set(T.filter(x => x.d >= TRAIN).map(x => month(x.d)))].sort().reverse(), N = T.filter(x => x.d >= TRAIN), R = report(N), c = v => `<td class="${cls(v)}">${inr(v)}</td>`;
    const yr = Y.map(y => { const L = T.filter(x => x.d.slice(0, 4) === y), r = report(L), w = L.filter(x => x.tr[1] > 0).length; return `<tr><td>${y}</td><td>${r.n}</td><td>${Math.round(w / r.n * 100)} %</td><td>${Math.round(r.up)} %</td>${c(r.tot / r.n)}${c(r.tot)}</tr>`; }).join("");
    const mo = Mo.map(m => { const L = N.filter(x => month(x.d) === m), t = L.reduce((a, x) => a + x.tr[1], 0); return `<tr><td>${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}</td><td>${L.length}</td>${c(t / L.length)}${c(t)}</tr>`; }), up = Mo.filter(m => N.filter(x => month(x.d) === m).reduce((a, x) => a + x.tr[1], 0) > 0).length;
    const lt = [0, 0.5, 1.1, 2].map(p => { const f = q => { const L = N.filter(x => x.d.slice(0, 4) === q); return L.length ? L.reduce((a, x) => a + late(x, p), 0) / L.length : 0; }; return `<tr><td class="btN">${p ? p + " % dearer" : "At the call's price"}</td>${c(f("2025"))}${c(f("2026"))}</tr>`; }).join(""), th = a => `<thead><tr><th></th>${a.map(x => `<th>${x}</th>`).join("")}</tr></thead>`, box = (h, b) => `<div class="fChainWrap"><table class="fChain lStat">${th(h)}<tbody>${b}</tbody></table></div>`;
    return `<div class="fSub">⭐⭐⭐ year by year · 1 lot</div>${box(["Calls", "Profit", "Days in profit", "₹ / call", "₹ total"], yr)}
      <div class="fSub">Bought late or dearer · ₹ / call</div>${box(["2025", "2026"], lt)}
      <div class="fSub">What it asks of you · 2025-26 · all ⭐⭐⭐ taken</div>${[["Calls a day, average · most", `${R.avg.toFixed(1)} · ${R.most}`], ["Money for a day's calls, average · most", `${inr(R.pay)} · ${inr(R.payMost)}`], ["Days in profit", `${Math.round(R.up)} % of ${R.days}`], ["Best day", inr(R.best)], ["Worst day", inr(R.worst)], ["Biggest fall", inr(-R.dd)], ["Losing days in a row", R.ld], ["Losing calls in a row", R.lc]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <details class="btD"><summary>Month by month · ${up} of ${Mo.length} in profit</summary>${box(["Calls", "₹ / call", "₹ total"], mo.join(""))}</details>`;
  }
  let D = null, busy = false, have = 0;
  // the 15-minute candles of all indexes (js/fno-late.js)
  async function ixCandles() { const j = await list(), I = {}; for (const k of await dbKeys("ix|")) I[k.slice(3)] = await dbGet(k); if (j.ix.some(x => !I[x.id])) throw new Error("The index candles are not on this phone"); return I; }
  async function load() {
    await window.mzFnoBt.ready; const j = await list(), I = {}, o = fresh(); for (const k of await dbKeys("ix|")) I[k.slice(3)] = await dbGet(k); o.ix = j.ix.filter(x => I[x.id]).length; if (o.ix < j.ix.length) throw new Error("The index candles are not on this phone");
    const sess = [...new Set(Array.from(I[ND].t, t => day(t)))], bias = maker(I, sess);
    for (const k of await dbKeys("7p|")) { const W = await dbGet(k), R = await dbGet("7r|" + k.slice(3)); if (!W || !R || W.prem.length !== R.rows.length) continue; add(R, W, bias, j, o); o.parts++; await new Promise(r => setTimeout(r, 0)); }
    if (o.L.filter(x => x.d < TRAIN).length < 500) throw new Error("Not enough calls of 2022-24"); o.M = live(); o.L.forEach(x => { x.pt = points(o.M, x); }); return o;
  }
  // ---- the new set-up on the days of the "Dhan 6 months" run (25-Dec-2026, user) ----  that run kept only how a call ended at 1:1 / 1:2 / 1:3, so the new
  // calls are taken from the 5-year data of the same days, which has every minute
  function sixData(R, o) {
    const S = new Set(R.days), T = o.L.filter(x => S.has(x.d) && x.pt >= o.M.cut), has = new Set(o.days);
    return { t3: T, h5: T.filter(x => x.w5).map(half), miss: R.days.filter(d => !has.has(d)).length };
  }
  function six(R) {
    if (!D && !busy) read(); if (!D) return '<div class="fSub">Reading the saved calls…</div>'; if (D.err) return `<div class="fWarn">⚠️ ${esc(D.err)}<br>The new set-up needs the saved minutes of 5 years (▶ in "⭐⭐⭐ Backtest").</div>`;
    const Z = sixData(R, D), N3 = "⭐⭐⭐", N5 = F.half, nd = R.days.length, tot = L => L.reduce((a, x) => a + x[1], 0), tr = L => L.map(x => x.tr), c = v => `<td class="${cls(v)}">${inr(v)}</td>`, th = a => `<thead><tr><th></th>${a.map(x => `<th>${x}</th>`).join("")}</tr></thead>`, box = (h, b) => `<div class="fChainWrap"><table class="fChain lStat">${th(h)}<tbody>${b}</tbody></table></div>`;
    const row = (n, L) => { const s = sum(L); return `<tr><td class="btN">${n}</td><td>${s.n}</td>${s.n ? `<td>${(s.n / nd).toFixed(1)}</td><td>${Math.round(s.w)} %</td>${c(s.m)}${c(tot(L))}` : "<td>-</td><td>-</td><td>-</td><td>-</td>"}</tr>`; }, H = ["Calls", "a day", "Profit", "₹ / call", "₹ 1 lot"];
    const say = (n, L) => { const s = sum(L); return `<div class="${s.n >= 30 && s.m > 0 && s.t >= 2 ? "fSub" : "fWarn"}">${n} ${s.n < 30 ? "⚠️ Too few calls" : s.m <= 0 ? "❌ A loss after charges" : s.t >= 2 ? "✅ In profit after charges" : "⚠️ In profit, but it can be luck"}</div>`; };
    const Mo = [...new Set(R.days.map(month))].sort(), of = (L, f) => L.filter(x => f(x.d)), duo = f => { const a = of(Z.t3, f), b = of(Z.h5, f); return `<td>${a.length}</td>${c(tot(tr(a)))}<td>${b.length}</td>${c(tot(tr(b)))}`; }, H2 = [N3, "₹", N5, "₹"], A = report(Z.t3), B = report(Z.h5), dm = d => `${d.slice(8)}-${MN[+d.slice(5, 7) - 1]}`;
    const dear = (L, p) => L.length ? L.reduce((a, x) => a + late(x, p), 0) / L.length : 0, ends = [["SL", x => !x.tr[3] && x.out <= x.sl + 0.005], ["15:15, below 1:1", x => !x.tr[3] && x.out > x.sl + 0.005], ["1:1", x => x.tr[3] === 1], ["1:2", x => x.tr[3] === 2], ["1:3", x => x.tr[3] === 3], ["1:4, all booked", x => x.tr[3] === 4]];
    return `${Z.miss ? `<div class="fWarn">⚠️ ${Z.miss} of ${nd} days are not in the saved 5-year data</div>` : ""}<div class="fSub">After charges · 1 lot each</div>${box(H, row(N3, tr(Z.t3)) + row(N5, tr(Z.h5)))}${say(N3, tr(Z.t3))}${say(N5, tr(Z.h5))}
      <div class="fSub">Total trade in 6 months · 1 lot each</div>${box([N3, N5], (([p, q]) => [["Bought", "b"], ["Sold", "s"], ["<b>Total trade</b> (bought + sold)", "t"], ["Before charges", "g", 1], ["Charges", "x"]].map(([n, k, col]) => `<tr><td class="btN">${n}</td>${[p, q].map(z => col ? c(z[k]) : `<td>${inr(z[k])}</td>`).join("")}</tr>`).join("") + `<tr><td class="btN">Profit, % of the money bought</td>${[p, q].map(z => `<td class="${cls(z.m)}">${z.b ? (z.m < 0 ? "−" : "") + Math.abs(z.m / z.b * 100).toFixed(2) + " %" : "-"}</td>`).join("")}</tr>`)([traded(Z.t3), traded(Z.h5)]))}
      <div class="fSub">Month by month</div>${box(H2, Mo.map(m => `<tr><td>${MN[+m.slice(5) - 1]} ${m.slice(0, 4)}</td>${duo(d => month(d) === m)}</tr>`).join(""))}
      <div class="fSub">What it asks of you · 1 lot each</div>${box([N3, N5], [["₹ / call, bought 0.5 % dearer", c(dear(Z.t3, 0.5)), c(dear(Z.h5, 0.5))], ["… 1 % dearer", c(dear(Z.t3, 1)), c(dear(Z.h5, 1))], ["Biggest fall", c(-A.dd), c(-B.dd)], ["Worst day", c(A.worst), c(B.worst)], ["Losing days in a row", `<td>${A.ld}</td>`, `<td>${B.ld}</td>`], ["Losing calls in a row", `<td>${A.lc}</td>`, `<td>${B.lc}</td>`], ["Money for a day's calls, average", `<td>${inr(A.pay)}</td>`, `<td>${inr(B.pay)}</td>`], ["… the most", `<td>${inr(A.payMost)}</td>`, `<td>${inr(B.payMost)}</td>`]].map(x => `<tr><td class="btN">${x[0]}</td>${x[1]}${x[2]}</tr>`).join(""))}
      <div class="fSub">How the ${N3} calls ended</div>${ends.map(([n, f]) => { const k = Z.t3.filter(f).length; return `<div class="btR"><span>${n}</span><b>${k} · ${Z.t3.length ? (k / Z.t3.length * 100).toFixed(1) : 0} %</b></div>`; }).join("")}
      <details class="btD"><summary>Day by day</summary><div class="btT">${box(H2, R.days.slice().reverse().map(d => `<tr><td>${dm(d)}</td>${duo(q => q === d)}</tr>`).join(""))}</div></details>
      <small>These days are a part of 2026 in "${N3} Backtest", not a new proof. Without calls against the share's own index. Not checked: bid–ask, index calls. ${N5} = no fall below the call's price in 5 minutes, bought at the price then.</small>`;
  }
  function judge(o) {      // the best half against the other half, 2025 and 2026 each and together, with the trailing SL
    const h = (f, b) => sum(o.L.filter(x => f(x.d) && (x.pt >= o.M.cut) === b).map(x => x.tr)), a5 = h(PER[1][1], true), b5 = h(PER[1][1], false), a6 = h(PER[2][1], true), b6 = h(PER[2][1], false), a = h(d => d >= TRAIN, true), better = a5.r > b5.r && a6.r > b6.r;
    return a.n < 100 ? "few" : !better ? "no" : a.r <= 0 ? "less" : a5.r > 0 && a6.r > 0 && a.t >= 2 ? "yes" : "weak";
  }
  const read = () => { busy = true; load().then(o => { D = o; }).catch(e => { D = Object.assign(fresh(), { err: String(e && e.message || e) }); }).then(() => { busy = false; F.redraw(); }); };
  function tile(rd) { return rd || !F.native() || !have ? "" : "<span>The best half</span><small>of the ⭐ calls · trailing SL</small>"; }
  function page() {
    const hd = K.CSS + '<div class="fBox"><div class="fHead">⭐⭐⭐ Backtest <small>Dhan · real premium</small></div>';
    if (!D && !busy) read();
    if (!D) return hd + '<div class="fSub">Reading the saved calls…</div></div>'; if (D.err) return hd + `<div class="fWarn">⚠️ ${esc(D.err)}</div>${K.barD(true)}</div>`;      // the 5-year run is started from here since its own tile is gone (25-Dec-2026)
    const M = D.M, full = D.parts >= X.parts5().length, row = (n, z) => `<tr><td class="btN">${n}</td><td>${z.n}</td>${z.n ? `<td>${Math.round(z.w)} %</td><td class="${cls(z.r)}">${(z.r > 0 ? "+" : z.r < 0 ? "−" : "") + Math.abs(z.r).toFixed(2)}</td><td class="${cls(z.m)}">${inr(z.m)}</td><td>${z.t.toFixed(1)}</td>` : "<td>-</td><td>-</td><td>-</td><td>-</td>"}</tr>`;
    const tab = R => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${R.map(x => row(x[0], x[1])).join("")}</tbody></table></div>`;
    const rows = PER.flatMap(([n, f]) => [[n + " · ⭐⭐⭐", sum(D.L.filter(x => f(x.d) && x.pt >= M.cut).map(x => x.tr))], [n + " · the others", sum(D.L.filter(x => f(x.d) && x.pt < M.cut).map(x => x.tr))]]);
    const V = { yes: "✅ Better and in profit in 2025 and 2026", weak: "⚠️ Better and in profit, but it can be luck", less: "⚠️ Better than the others, but still a loss", no: "❌ Not better than the others", few: "⚠️ Too few calls" }, nd = D.days.filter(d => d >= "2026").length, L6 = D.L.filter(x => x.d >= "2026"), n6 = L6.filter(x => x.pt >= M.cut).length;
    const T3 = D.L.filter(x => x.d >= TRAIN && x.pt >= M.cut), ends = [["First SL or a loss at 15:15", x => !x.tr[3] && x.tr[1] <= 0], ["Profit at 15:15, below 1:1", x => !x.tr[3] && x.tr[1] > 0], ["1:1", x => x.tr[3] === 1], ["1:2", x => x.tr[3] === 2], ["1:3", x => x.tr[3] === 3], ["1:4, all booked", x => x.tr[3] === 4]];
    const lab = (g, i, j) => { const k = g.k; if (g.v) return k === "nf" || k === "ix" ? (g.v[j] ? "yes" : "no") : String(g.v[j]); const c = k === "tm" ? g.c.map(h => h + ":00") : g.c; return j === 0 ? "< " + c[0] : j === c.length ? "≥ " + c[j - 1] : c[j - 1] + " – " + c[j]; };
    return hd + `${full ? "" : `<div class="fWarn">⏳ ${D.parts}/${X.parts5().length} parts</div>${K.barD(true)}`}<div class="fSub">1:1 → SL 1:1 · 1:2 → 1:2 · 1:3 → 1:3 · all booked at 1:4</div>${tab(rows)}<div class="${judge(D) === "yes" ? "fSub" : "fWarn"}">${V[judge(D)]}</div>
      <div class="btR"><span>Calls a day in 2026 · ⭐⭐⭐ of all</span><b>${nd ? (n6 / nd).toFixed(1) + " of " + (L6.length / nd).toFixed(1) : "-"}</b></div>
      ${cutBox(D.L.filter(x => x.pt >= M.cut))}
      ${backtest(D)}
      <div class="fSub">How the ⭐⭐⭐ calls ended · 2025-26</div>${ends.map(([n, f]) => { const c = T3.filter(f).length; return `<div class="btR"><span>${n}</span><b>${c} · ${T3.length ? (c / T3.length * 100).toFixed(1) : 0} %</b></div>`; }).join("")}
      ${liveSame(D) === D.L.length ? "" : `<div class="fWarn">⚠️ The live rule chooses other calls: ${liveSame(D)} of ${D.L.length} the same - send this to Claude</div>`}
      <details class="btD"><summary>Points of a call · from 2022-24 only</summary><div class="fChainWrap"><table class="fChain lStat"><tbody>${M.g.map((g, i) => `<tr><td colspan="2" class="btH">${esc(FEAT[i][1])}</td></tr>${g.p.map((p, j) => `<tr><td class="btN">${esc(lab(g, i, j))}</td><td class="${cls(p)}">${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p)}</td></tr>`).join("")}`).join("")}</tbody></table></div>
      <div class="btR"><span>⭐⭐⭐ from</span><b>${M.cut} points</b></div></details>
      <small>After charges. Not checked: bid–ask. Calls against the share's index are left out (${D.ag}). NOT FOUND: ${D.nf} calls without the index's candle.</small></div>`;
  }
  (async () => { await null; try { if (F.native()) { await window.mzFnoBt.ready; have = (await dbKeys("7p|")).length; if (have) F.redraw(); } } catch (e) {} })();
  window.mzStar3 = { tile, page, six, reset: () => { D = null; }, _test: { traded, halfTab, cutPick, cutBox, sixData, half, waitBuy, playFrom, limitFill, buys, live, report, late, liveSame, backtest, play, maker, list, ixCandles, learn, points, grp, FEAT, sum, add, fresh, judge, ruleText, load, set: (d, h) => { D = d; have = h; } } };
})();
