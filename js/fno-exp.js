"use strict";
/* ⏳ Expiry day (26-Dec-2026, user): on Nifty's expiry day buy the option that expires THAT day (cheap, but its time value is gone by 15:30) and not the next
   week's. Tested on real 1-minute premiums (Dhan). Fixed before the first run and not changed by its result:
   - signals, SL (from Nifty's SL by the Greeks, 10 - 35 %), trailing SL, 1:4 and 15:15 are those of js/fno-ixbt.js; only the option is another one;
   - the volatility is solved from the premium itself with the hours that are left. The check "not dearer than 1.3 × HV 20" uses trading time (minutes till
     15:30 of 375 a day, 252 days), because counted in calendar hours every option of the last day looks cheap;
   - two ways: the same exits, and with a time stop: 1:1 not reached in 30 minutes = out at the price of that minute;
   - that Dhan really gave the option of that day is checked call by call: after 15:20 it must be worth hardly more than Nifty's distance to the strike.
   No live rule is changed here. Kept on the phone: "xe|<quarter>". */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test, I = window.mzIxBt && mzIxBt._test; if (!K || !X || !Q3 || !I) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, inr, cls } = K, STOP = 30, TV_MAX = 0.0015, G = {}; let loaded = false;
  const qOf = d => `${d.slice(0, 4)}-Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`, end = d => Date.parse(d + "T10:00:00Z") / 1000, yrs = (d, t) => (end(d) - t) / (365 * 86400), trd = (d, t) => (end(d) - t) / 60 / 375 / 252;
  function ivOf(type, s, k, T, p) { const f = v => X.bs(type, s, k, T, v); if (!(T > 0) || !(f(0.01) < p && f(5) > p)) return null; let a = 0.01, b = 5; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (f(m) < p) a = m; else b = m; } return (a + b) / 2; }
  const nse = d => `${d.slice(8)}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+d.slice(5, 7) - 1]}-${d.slice(0, 4)}`;
  // the option that expires on the day of the call; a text = why there is none
  async function option(c) {
    const type = c.side === -1 ? "PE" : "CE", A = await K.prem("I13", c.d, type, 1, 0); if (!A || !A[0].length) return "nf";
    const i = A[0].findIndex(t => t >= c.t); if (i < 0 || A[0][i] > c.t + 300) return "nf"; const p = A[1][i], k = A[6][i], spot = A[7][i] > 0 ? A[7][i] : c.lp; if (!(p > 0 && k > 0)) return "nf";
    const n = A[0].length - 1, sp = A[7][n] > 0 ? A[7][n] : null; if (hm(A[0][n]) < "15:20" || sp == null) return "nf"; if (A[4][n] - Math.max(0, (type === "CE" ? 1 : -1) * (sp - A[6][n])) > TV_MAX * sp) return "ex";
    const iv = ivOf(type, spot, k, yrs(c.d, c.t), p); if (iv == null) return "nf"; const it = iv * Math.sqrt(yrs(c.d, c.t) / trd(c.d, c.t)) * 100; if (it > F.PICK.IV_HV_MAX * c.a.hv) return "iv";
    const g = F.at(c.t, () => F.greeks(type, spot, k, nse(c.d), iv * 100)), lv = F.optLevels(p, g, { sl: c.a.sl * spot / c.lp }, spot); if (lv.lv !== "greeks" || !lv.sl) return "nf";
    return { exp: c.d, code: 1, k, type, p, i, A, sl: lv.sl, it, lt: (1 - X.bs(type, spot, k, yrs(c.d, c.t + STOP * 60), iv) / p) * 100 };
  }
  // the time stop: the first 30 minutes alone; neither SL nor 1:1 in them = out at the last price of them
  function stop(x) { const P = Uint16Array.from(x.P), full = { o: x.o, l: x.l, z: x.z, t: 0 }; P.fill(0, STOP * 3); const g = Q3.play(true, x, P, 1); return g.why === "15:15" && !g.k ? { o: g.p, l: 0, z: 0, t: 1 } : full; }
  const run = () => K.job("e", "errE", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; await load(); K.say("Nifty…"); const today = day(Date.now() / 1000), from = add(today, -5 * 365 + 5), r = await fetch("data/fno-index-expiries.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Expiry days: HTTP " + r.status);
    const j = await r.json(); if (!j || !j.m || !j.m.NIFTY || j.m.NIFTY.length < 200) throw new Error("The expiry days are not complete"); const lots = await F.lots().catch(() => ({})), lot = lots.NIFTY > 0 ? lots.NIFTY : null;
    const A = await K.candles("13", "IDX_I", "INDEX", from, today), B = Array.from(A[0], (_, i) => ({ t: A[0][i], o: A[1][i], h: A[2][i], l: A[3][i], c: A[4][i], v: 0 })).filter(b => day(b.t) < today), z = B[B.length - 1]; if (!z) throw new Error("Dhan gave no candles of NIFTY"); if (z.c < 12000 || z.c > 45000) throw new Error(`Dhan's candles are not NIFTY (${z.c})`);
    const sess = [...new Set(B.map(b => day(b.t)))]; if (sess.length < 250) throw new Error("Dhan gave only " + sess.length + " days of Nifty candles"); const test = sess.slice(21), QS = [...new Set(test.map(qOf))].reverse(); await dbPut("xeall", S.exAll = QS.length);
    for (let n = 0; n < QS.length; n++) { const q = QS[n], T = test.filter(d => qOf(d) === q), had = G[q]; if (had && had.v === 1 && had.days[had.days.length - 1] >= T[T.length - 1]) continue;
      S.pre = `Part ${n + 1}/${QS.length} · ${q} · `; K.say("checking…"); await new Promise(r => setTimeout(r, 0)); const ed = T.filter(d => I.expiries(j.m, "NIFTY", sess, d)[0] === d), on = new Set(ed);
      const L = I.signals("NIFTY", B, B, sess, T[0] > "2021-12-01" ? T[0] : "2021-12-01", T[T.length - 1]).filter(c => on.has(c.d)), rows = [], why = {}; let k = 0;
      await K.pool(L, 4, async c => { const o = await option(c); K.say(`Premiums ${++k}/${L.length}`); if (typeof o === "string") { why[o] = (why[o] || 0) + 1; return; }
        const b = await X.strikeBars(o, "I13", c.d, null, 10), g = I.result(o, b); rows.push({ d: c.d, h: c.h, s: "NIFTY", k: o.k, y: o.type, x: c.d, e: o.p, sl: o.sl, sc: c.a.score, iv: Math.round(o.it * 10) / 10, lt: Math.round(o.lt * 10) / 10, nf: g.nf, o: g.p, l: g.k, z: g.sl, P: g.P }); });
      if (why.ex > 1 && why.ex >= (why.ex + rows.length) / 2) throw new Error(`Dhan did not give the option of the expiry day (${why.ex} of ${L.length} calls, ${q}) - send this to Claude`);
      if (n === 0 && L.length >= 3 && !rows.length && !why.iv) throw new Error(`Dhan gave no usable premium of the expiry days (${L.length} signals) - send this to Claude`);
      const seen = new Set(), R = rows.sort((a, b) => a.d + a.h < b.d + b.h ? -1 : 1).filter(x => { const u = `${x.d}|${x.k}${x.y}`; return seen.has(u) ? false : seen.add(u); });
      G[q] = { v: 1, days: T, ed, sig: L.length, why, lot, rows: R }; await dbPut("xe|" + q, G[q]); await dbDel(await dbKeys("5o|I13|")); F.redraw(); }
  });
  async function load() { if (loaded || !F.native()) return; await window.mzFnoBt.ready; for (const k of await dbKeys("xe|")) G[k.slice(3)] = await dbGet(k); S.exAll = await dbGet("xeall") || 0; loaded = true; }
  // three ways on the same days: [next week's option (live), same day, same day + time stop]; only days that both backtests have
  function data() {
    const ks = Object.keys(G).sort(), P = ks.map(q => G[q]), B = I.data(), bd = new Set(B.days), all = P.flatMap(p => p.days).sort(), days = B.days.length ? all.filter(d => bd.has(d)) : all, on = new Set(days), lot = ks.length ? G[ks[ks.length - 1]].lot : null, ed = new Set(P.flatMap(p => p.ed).filter(d => on.has(d)));
    const rows = P.flatMap(p => p.rows).filter(x => on.has(x.d)), so = L => L.sort((a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : 0), mk = (x, r) => { const y = Object.assign({}, x, { o: r.o, l: r.l, z: r.z, tm: r.t, lot }); y.tr = I.money(y, lot); return y; }, use = lot > 0 ? rows.filter(x => !x.nf) : [], wd = L => new Set(L.map(x => x.d));
    const same = so(use.map(x => mk(x, { o: x.o, l: x.l, z: x.z, t: 0 }))), stp = so(use.map(x => mk(x, x.st || (x.st = stop(x))))), live = lot > 0 ? B.L.filter(x => x.s === "NIFTY" && on.has(x.d)).map(x => Object.assign({}, x, { lot, tr: I.money(x, lot) })) : [], rest = live.filter(x => !ed.has(x.d)), w = k => P.reduce((n, p) => n + (p.why[k] || 0), 0);
    return { P, lot, days, ed, base: B.days.length > 0, one: [live.filter(x => ed.has(x.d)), same, stp], sys: [live, so(rest.concat(same)), so(rest.concat(stp))], nf: w("nf") + rows.filter(x => x.nf).length, ex: w("ex"), iv: w("iv"), sig: P.reduce((n, p) => n + p.sig, 0), full: S.exAll > 0 && P.length >= S.exAll && S.ixAll > 0 && Object.keys(I.G).length >= S.ixAll, used: wd(use).size };
  }
  // 26-Dec-2026 (user): the SL left where it was, all booked at 1:2 … 1:10, else out at 15:15; from the saved minutes. Every row of a table has the same
  // calls: one with minutes missing for any of the targets is in none of them
  const TO = [2, 3, 4, 5, 6, 7, 8, 9, 10];
  function far(L) {
    const R = [], no = []; L.forEach(x => { const W = TO.map(k => { const g = Q3.play(false, x, x.P, 1, k); return { g, y: { d: x.d, e: x.e, sl: x.sl, o: g.p } }; }); if (W.some(w => I.gaps(w.g, x.P))) { no.push(x); return; } R.push({ x, W: W.map(w => ({ w: w.g.why === "SL" ? "SL" : w.g.why === "15:15" ? "15:15" : "T", o: w.g.p, d: x.d, h: x.h, e: x.e, sl: x.sl, lot: x.lot, tr: I.money(w.y, x.lot) })) }); });
    return { n: R.length, nf: no.length, trail: R.map(r => r.x), way: TO.map((_, i) => R.map(r => r.W[i])) };
  }
  const WAY = ["Next expiry (live)", "Same day", "Same day, 30 min stop"], SH = ["Live", "Same day", "30 min"];
  const tile = () => S.busy === "e" ? "<span>Running…</span><small>keep the app open</small>" : (n => `<span>${n ? (S.exAll && n < S.exAll ? `${n}/${S.exAll} parts` : "5 years") : "Not run yet"}</span><small>Nifty 50 · option of that day</small>`)(Object.keys(G).length);
  function page() {
    const hd = K.CSS + `<div class="fBox"><div class="fHead">⏳ Expiry day <small>Nifty 50 · option of the same day</small></div>${K.barD(false, false, "e")}`, D = data(); if (!D.P.length) return hd + "</div>"; if (!(D.lot > 0)) return hd + '<div class="fWarn">⚠️ Lot size NOT FOUND: NIFTY</div></div>';
    const dm = d => d.split("-").reverse().join("-"), c = v => `<td class="${cls(v)}">${inr(v)}</td>`, na = n => "<td>-</td>".repeat(n), pct = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + " %", avg = L => L.length ? L.reduce((a, v) => a + v, 0) / L.length : 0, tot = L => L.reduce((a, x) => a + x.tr[1], 0), rm = L => L.length ? c(tot(L) / L.length) : na(1), pay = L => L.reduce((a, x) => a + x.e * x.lot, 0);
    const tb = (h, R) => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th>${h.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${R.map(([n, r]) => `<tr><td class="btN" style="white-space:normal">${n}</td>${r}</tr>`).join("")}</tbody></table></div>`;
    const main = Z => tb(["Calls", "Profit", "₹ / call", "₹ total", "Biggest fall", "t"], WAY.map((n, i) => { const L = Z[i]; if (!L.length) return [n, "<td>0</td>" + na(5)]; const s = Q3.sum(L.map(x => x.tr)), R = Q3.report(L); return [n, `<td>${s.n}</td><td>${Math.round(s.w)} %</td>${c(s.m)}${c(R.tot)}${c(-R.dd)}<td>${s.t.toFixed(1)}</td>`]; }));
    const V = { yes: "✅ In profit before 2025 and since 2025", weak: "⚠️ In profit, but it can be luck", no: "❌ A loss after charges", few: "⚠️ Too few calls" }, E = D.one, Y = [...new Set(D.days.map(d => d.slice(0, 4)))], dear = (L, p) => L.length ? c(avg(L.map(x => I.money(x, x.lot, p)[1]))) : na(1), TM = [["10:00–10:59", h => h < "11:00"], ["11:00–11:59", h => h >= "11:00" && h < "12:00"], ["12:00–13:59", h => h >= "12:00"]];
    const EN = [["SL", x => x.z], ["Time stop, 30 min", x => x.tm], ["15:15, below 1:1", x => !x.z && !x.l && !x.tm], ["1:1", x => x.l === 1], ["1:2", x => x.l === 2], ["1:3", x => x.l === 3], ["1:4, all booked", x => x.l === 4]], END = x => x.z ? "SL" : x.tm ? "30 min" : x.l ? "1:" + x.l : "15:15";
    return hd + `${D.base ? "" : '<div class="fWarn">Run "📊 Index backtest" too, to compare with the live way</div>'}${D.full ? "" : '<div class="fWarn">⏳ Not complete yet - no verdict</div>'}${D.sig && (D.nf + D.ex) / D.sig > 0.05 ? `<div class="fWarn">⚠️ ${Math.round((D.nf + D.ex) / D.sig * 100)} % of the signals without a full premium: the result can be off</div>` : ""}
      <div class="fSub">Expiry days only · ${dm(D.days[0])} → ${dm(D.days[D.days.length - 1])} · ${D.ed.size} days</div>${main(E)}${D.full ? [1, 2].map(i => { const v = I.judge(E[i]); return `<div class="${v === "yes" ? "fSub" : "fWarn"}">${WAY[i]}: ${V[v]}</div>`; }).join("") : ""}
      ${D.base ? `<div class="fSub">All days · with the expiry days done this way</div>${main(D.sys)}` : ""}
      ${[[1, "Same day"], [0, "Next expiry"]].filter(([i]) => E[i].length).map(([i, n]) => { const Z = far(E[i]); if (!Z.n) return ""; const pc = k => (k / Z.n * 100).toFixed(1) + " %", row = (L, hit, sl) => `<td>${hit == null ? "-" : hit + " · " + pc(hit)}</td><td>${Math.round(sl / Z.n * 100)} %</td>${rm(L)}${rm(L.filter(x => x.d < "2025"))}${rm(L.filter(x => x.d >= "2025"))}${c(-Q3.report(L).dd)}`;
        return `<div class="fSub">${n} · SL not moved · expiry days · ${Z.n} calls</div>${tb(["Reached", "SL", "₹ / call", "till 2024", "since 2025", "Fall"], [["Trails", row(Z.trail, null, Z.trail.filter(x => x.z).length)]].concat(TO.map((k, j) => ["1:" + k, row(Z.way[j], Z.way[j].filter(x => x.w === "T").length, Z.way[j].filter(x => x.w === "SL").length)])))}${Z.nf ? `<small>NOT FOUND: ${Z.nf} call(s) with minutes missing: mostly those that ran far, so the far targets can be a little better than shown</small>` : ""}`; }).join("")}
      <div class="fSub">How cheap · 1 lot (${D.lot})</div>${tb(["Premium", "Money", "Profit, % of the money"], WAY.map((n, i) => { const L = E[i]; if (!L.length) return [n, na(3)]; const v = tot(L) / pay(L) * 100; return [n, `<td>${avg(L.map(x => x.e)).toFixed(1)}</td><td>${inr(pay(L) / L.length)}</td><td class="${cls(v)}">${pct(v)}</td>`]; }))}
      <div class="fSub">What time takes · ₹ / call</div>${tb(["Calls", "Lost in 30 min", "Same day", "30 min stop"], TM.map(([n, f]) => { const a = E[1].filter(x => f(x.h)), b = E[2].filter(x => f(x.h)); return [n, `<td>${a.length}</td><td>${a.length ? avg(a.map(x => x.lt)).toFixed(1) + " %" : "-"}</td>${rm(a)}${rm(b)}`]; }))}
      <div class="fSub">Year by year · ₹ / call</div>${tb(SH, Y.map(y => [`${y} · ${E[1].filter(x => x.d.slice(0, 4) === y).length}`, E.map(L => rm(L.filter(x => x.d.slice(0, 4) === y))).join("")]))}
      <div class="fSub">Bought dearer · ₹ / call</div>${tb(SH, [0, 0.5, 1, 2].map(p => [p ? p + " % dearer" : "At the call's price", E.map(L => dear(L, p)).join("")]))}
      <div class="fSub">How the calls ended</div>${tb(SH, EN.map(([n, f]) => [n, E.map(L => L.length ? `<td>${(k => `${k} · ${Math.round(k / L.length * 100)} %`)(L.filter(f).length)}</td>` : na(1)).join("")]))}
      <details class="btD"><summary>Every call of the same day · ${E[1].length}</summary><div class="btT">${tb(["Option", "Bought", "Sold", "End", "₹", "30 min, ₹"], E[1].map((x, i) => [`${dm(x.d).slice(0, 6)}${x.d.slice(2, 4)} ${x.h}`, `<td>${x.k} ${x.y}</td><td>${x.e.toFixed(2)}</td><td>${x.o.toFixed(2)}</td><td>${END(x)}</td>${c(x.tr[1])}${c(E[2][i].tr[1])}`]).reverse())}</div></details>
      <small>After charges, with today's lot. SL not moved: all booked at the target, else out at 15:15; the best of nine targets on old data looks better than it will be. Same signals and SL as the live INDEX calls; only the option differs. "Lost in 30 min" = what the premium loses when Nifty stands still. Not checked: bid–ask, which costs more on a cheap premium. Of ${D.sig} signals left out: ${D.iv} IV too dear; NOT FOUND: ${D.nf} without a full premium${D.ex ? `, ${D.ex} not surely the option of that day` : ""}. The live rule is not changed.</small></div>`;
  }
  (async () => { await null; try { await load(); if (Object.keys(G).length) F.redraw(); } catch (e) {} })();
  window.mzExp = { run, tile, page, _test: { G, data, far, stop, option, ivOf, load } };
})();
