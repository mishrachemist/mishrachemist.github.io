"use strict";
/* ⏱ 5-minute candles (27-Dec-2026, user: "is there more profit with 5-minute candles or with 15?"). The live Nifty strategy, every rule unchanged, judged on Nifty's 5-minute
   candles of 5 years: the 8 checks, EMA, Supertrend, RSI, opening range … are worked out from 5-minute candles and looked at every 5 minutes from 10:00 to 13:55; the first signal
   of a strike decides for the day; yesterday with the call, 60 % of a usual day's range, IV; booked at 1:2, SL not moved, out at 15:15. Real 1-minute premiums of Dhan.
   The SL is tried in two ways, fixed before the first run: "5" = 3/4 of what a usual 5-minute candle moves the premium, "15" = by the 15-minute candles, as live (both 5-15 %).
   5 minutes are better only when one of them is good on every check AND earns more in all AND more for its biggest fall than the 15-minute strategy (VERDICT). Only a test:
   nothing here makes calls. Kept on the phone: x5c| (5-minute candles), x5| (a quarter each, so a run that was stopped goes on). */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, Q3 = window.mzStar3 && mzStar3._test, IB = window.mzIxBt, I = IB && IB._test; if (!K || !Q3 || !I) return; const X = mzFnoBt._test;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, inr, cls } = K, SPLIT = "2025-01-01", R = {}; let loaded = false, TF = 300, all = 0;
  const qOf = d => d.slice(0, 4) + "Q" + (1 + Math.floor((+d.slice(5, 7) - 1) / 3)), nap = () => new Promise(r => setTimeout(r, 0));
  async function load() { if (loaded) return; loaded = true; try { all = (await dbGet("x5all")) || 0; for (const k of (await dbKeys("x5|")).sort()) { const v = await dbGet(k); if (v && v.v === 1) R[k.slice(3)] = v; } } catch (e) {} F.redraw(); }
  // Nifty's 5-minute candles; a finished stretch of 80 days is asked only once
  async function candles(from, to) {
    const N80 = 80 * 864e5, iso = t => new Date(t).toISOString().slice(0, 10), out = []; let last = 0;
    for (let a = iso(Math.floor(Date.parse(from) / N80) * N80); a < to; a = add(a, 80)) { const e = add(a, 80), b = e < to ? e : to, k = `x5c|${a}`; let x = await dbGet(k); if (!x || x.to !== b) { K.say("5-minute candles " + a.slice(0, 7) + "…"); const j = await K.dh("intraday", { securityId: "13", exchangeSegment: "IDX_I", instrument: "INDEX", interval: "5", oi: false, fromDate: a, toDate: b }), g = j.data && j.data.timestamp ? j.data : j; x = { to: b, A: ["timestamp", "open", "high", "low", "close"].map(f => Float64Array.from(g[f] || [])) }; if (x.A[0].length) await dbPut(k, x); }
      const A = x.A; for (let i = 0; i < A[0].length; i++) { const t = A[0][i], s = (t + 19800) % 86400; if (t <= last || s < 33300 || s >= 55800 || (s - 33300) % 300) continue; last = t; out.push({ t, o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: 0 }); } }
    return out;
  }
  // bigger candles out of the 5-minute ones
  function pack(B, n) { const o = []; let k0 = -1; B.forEach(b => { const s = (b.t + 19800) % 86400, k = b.t - s + 33300 + Math.floor((s - 33300) / n) * n; if (k !== k0) { k0 = k; o.push({ t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: 0 }); } else { const z = o[o.length - 1]; if (b.h > z.h) z.h = b.h; if (b.l < z.l) z.l = b.l; z.c = b.c; } }); return o; }
  const slw = (e, u) => { const s = F.nxSl(e, u); return s > 0 ? s : null; };
  const run = () => K.job("v", "errV", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; await load(); await I.load(); const own = I.data(), lot = own.lot.NIFTY, D0 = own.days; if (!D0.length || !(lot > 0)) throw new Error('First run "📊 Nifty backtest" (▶ Update)');
    const B5 = await candles(add(D0[0], -40), add(D0[D0.length - 1], 1)), B = TF === 300 ? B5 : pack(B5, TF), B15 = pack(B5, 900); if (B5.length < 1000) throw new Error("Dhan gave no 5-minute candles");
    const sess = [...new Set(B.map(b => day(b.t)))], at = new Map(sess.map((d, i) => [d, i])), bn = new Map(B.map((b, i) => [b.t, i])), D = new Map(); B.forEach(b => { const d = day(b.t); let x = D.get(d); if (!x) D.set(d, x = { d, bs: [], h: -Infinity, l: Infinity, c: 0 }); x.bs.push(b); x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; });
    let n15 = 0; const before15 = t => { while (n15 < B15.length && B15[n15].t + 900 <= t) n15++; return B15.slice(Math.max(0, n15 - 15), n15); };
    const E = await I.expDays(), x0 = I.IX[0], days = D0.filter(d => at.has(d) && at.get(d) >= 21), QS = [...new Set(days.map(qOf))]; all = QS.length; await dbPut("x5all", all);
    for (let q = 0; q < QS.length; q++) {
      const T = days.filter(d => qOf(d) === QS[q]), had = R[QS[q]]; if (had && had.tf === TF && had.to >= T[T.length - 1] && had.n === T.length) continue; S.pre = `Part ${q + 1}/${QS.length} · ${QS[q]} · `;
      const L = []; for (let i = 0; i < T.length; i += 4) { K.say(`looking for signals ${i}/${T.length} days`); await nap(); L.push(...F.withTf(TF, () => I.signals("NIFTY", B, B, sess, T[i], T[Math.min(T.length, i + 4) - 1]))); }
      n15 = 0; L.sort((a, b) => a.t - b.t).forEach(c => { const n = at.get(c.d), i = bn.get(c.t); c.f2 = F.nxFilter(sess.slice(Math.max(0, n - 11), n).map(d => D.get(d)), D.get(c.d).bs.filter(b => b.t < c.t), c.side); c.u5 = F.usual15(B.slice(Math.max(0, i - 15), i)); c.u15 = F.usual15(before15(c.t)); });
      // yesterday against the call: no signal of that side can pass that day, no premium is needed
      const G = new Map(); let y0 = 0; L.forEach(c => { if (!c.f2 || !c.f2.y) { y0++; return; } const g = c.d + c.side; if (!G.has(g)) G.set(g, []); G.get(g).push(c); }); const rows = [], no = { y: y0, r: 0, used: 0, iv: 0, nf: 0 }; let k = 0;
      await K.pool([...G.values()], 4, async g => { const dead = new Set(); for (const c of g) { c.wk = 1; const y = c.side < 0 ? "PE" : "CE", id = Math.round(c.lp / 50) * 50 + y; if (dead.has(id)) { no.used++; continue; } let o = null, ex = ""; for (const [i, e] of I.series(x0, E, sess, c.d)) { o = await X.realOption(c, i, e); if (o) { ex = i; break; } } if (!o || !o.sl || o.lv !== "greeks") { no.nf++; continue; } if (dead.has(o.k + o.type)) { no.used++; continue; } if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) { no.iv++; continue; } dead.add(o.k + o.type); if (!c.f2.ok) { no.r++; continue; }
          if (!slw(o.p, c.u5) || !slw(o.p, c.u15)) { no.nf++; continue; } const P = X.premPath(o, await X.strikeBars(o, x0[4], c.d, null, 10)); rows.push({ d: c.d, h: c.h, k: o.k, y: o.type, x: o.exp, e: o.p, u5: c.u5, u15: c.u15, P }); } K.say(`premiums ${++k}/${G.size}`); });
      if (G.size >= 10 && !rows.length && no.nf > L.length / 2) throw new Error("Dhan gave no usable premium - send this to Claude"); rows.sort((a, b) => a.d + a.h < b.d + b.h ? -1 : 1);
      const v = { v: 1, tf: TF, from: T[0], to: T[T.length - 1], n: T.length, sig: L.length, no, lot, rows }; await dbPut("x5|" + QS[q], v); R[QS[q]] = v; await dbDel(await dbKeys("5o|I")); F.redraw();
    }
    const H = new Set(days.map(qOf)); for (const k of Object.keys(R)) if (!H.has(k)) delete R[k];
  });
  // the calls with one of the two SLs, 1 lot
  function calls(way) { const o = []; let nf = 0; Object.keys(R).sort().forEach(q => R[q].rows.forEach(x => { const sl = slw(x.e, way === "5" ? x.u5 : x.u15), g = Q3.play(false, { e: x.e, sl }, x.P, 1, 2); if (I.gaps(g, x.P)) { nf++; return; } o.push({ d: x.d, h: x.h, s: "NIFTY", k: x.k, y: x.y, e: x.e, sl, lot: R[q].lot, o: g.p, l: g.k, z: g.why === "SL" ? 1 : 0, m: g.why === "15:15" ? 915 : I.min0(x.P) + g.m }); })); return { L: o, nf }; }
  const facts = L => { const f = mzLate._test.facts(L); f.risk = L.reduce((a, x) => a + (x.e - x.sl) * x.lot, 0); f.r100 = f.risk > 0 ? f.tot / f.risk * 100 : null; f.pd = f.dd > 0 ? f.tot / f.dd : null; f.worst = L.length ? Math.min(...L.map(x => mzLate._test.money(x))) : null; return f; };
  const good = f => f.n >= 100 && f.old > 0 && f.neu > 0 && f.b5 > 0 && f.dear > 0, beats = (f, o) => good(f) && f.tot > o.tot && f.pd > o.pd;
  const live = () => { const V = I.view("NIFTY", "5", "g"); return V && !V.wait ? V.L : null; }, done = () => all > 0 && Object.keys(R).length >= all;
  function page() {
    load(); const n = Object.keys(R).length, dm = d => d.split("-").reverse().join("-"), bar = K.barD(false, false, "v"); let h = K.CSS + `<div class="fBox"><div class="fHead">⏱ 5-min candles <small>Nifty · against 15 min</small></div>${bar}`;
    if (!n) return h + `<div class="fStatus">Not checked yet. Keep the app open while it runs; it can be stopped and goes on later.</div></div>`; const O = live(); if (!O) return h + `<div class="fStatus">Reading the 15-minute calls…</div></div>`;
    const qs = Object.keys(R).sort(), from = R[qs[0]].from, to = R[qs[qs.length - 1]].to, has = new Set(qs), M = O.filter(x => has.has(qOf(x.d)) && x.d <= to), a = calls("5"), b = calls("15"), F_ = [facts(M), facts(a.L), facts(b.L)], sum = k => qs.reduce((s, q) => s + (R[q].no[k] || 0), 0), c = (v, t) => v == null ? "<td>-</td>" : `<td class="${t === "p" ? "" : cls(v)}">${t === "p" ? v : inr(v)}</td>`, row = (nm, f) => `<tr><td class="btN">${nm}</td>${F_.map(x => f(x)).join("")}</tr>`;
    const w = beats(F_[1], F_[0]) ? 1 : beats(F_[2], F_[0]) ? 2 : 0, say = !done() ? `⏳ ${n} of ${all} parts: press ▶ to go on. No verdict yet` : w ? "✅ 5 minutes are better on every check: worth a try on paper" : "❌ 5 minutes are not better on every check: 15 minutes stay";
    return h + `<div class="fSub">${dm(from)} → ${dm(to)} · 1 lot, after charges</div><div class="${done() && w ? "fSub" : "fWarn"}">${say}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>15 min (now)</th><th>5 min, SL by 5</th><th>5 min, SL by 15</th></tr></thead><tbody>
      ${row("Calls", f => c(f.n, "p"))}${row("Profit", f => c(Math.round(f.win) + " %", "p"))}${row("₹ / call", f => c(f.avg))}${row("₹ total", f => c(f.tot))}${row("Biggest fall", f => c(-f.dd))}${row("Worst call", f => c(f.worst))}${row("₹ for ₹100 at risk", f => c(f.r100 == null ? null : Math.round(f.r100 * 10) / 10, "p"))}${row("Total ÷ fall", f => c(f.pd == null ? null : f.pd.toFixed(1), "p"))}${row("₹ / call before 2025", f => c(f.old))}${row("₹ / call since 2025", f => c(f.neu))}${row("… without the best 5", f => c(f.b5))}${row("… 1 % dearer", f => c(f.dear))}</tbody></table></div>
      ${a.nf + b.nf + sum("nf") ? `<div class="fStatus">NOT FOUND, not counted: ${Math.max(a.nf, b.nf)} call(s), ${sum("nf")} signal(s)</div>` : ""}<div class="fStatus">Of ${qs.reduce((s, q) => s + R[q].sig, 0)} signals: yesterday against ${sum("y")}, range under 60 % ${sum("r")}, strike already used ${sum("used")}, IV ${sum("iv")}</div><small>The live rules, only on 5-minute candles. Real premiums, without the bid–ask. The live calls stay on 15 minutes.</small></div>`;
  }
  const tile = () => { load(); const n = Object.keys(R).length; return S.busy === "v" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${!n ? "Not checked yet" : done() ? "Checked" : `${n}/${all} parts`}</span><small>5 min or 15 min?</small>`; };
  // for the file that goes to Claude (js/fno-send.js)
  const raw = () => Object.keys(R).sort().map(q => Object.assign({}, R[q]));
  window.mzFive = { run, page, tile, raw, load, _test: { R, calls, facts, good, beats, candles, pack, setTf: v => { TF = v; }, reset: () => { Object.keys(R).forEach(k => delete R[k]); loaded = false; all = 0; } } };
})();
