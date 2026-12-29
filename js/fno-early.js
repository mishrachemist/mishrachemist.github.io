"use strict";
/* 🕤 Before 10 (29-Dec-2026, user: the market moves most till 10:00, so why no calls then?): the calls the two live strategies would have made at 09:30 and 09:45, with real 1-minute
   premiums of Dhan. The rules are the live ones, only the start is earlier: Nifty (js/fno.js nxFilter, nxSl) and stocks (stockOf, SL at most 15 %), 1:2, SL not moved, out at 15:15.
   An earlier start changes the rest of the day too, so whole days are compared: a Nifty strike that gave a signal before 10:00 is used up for the day, and for the shares the early calls take the places
   of the first two calls of the day. Only what is missing is asked from Dhan (own downloads "bc|" / "bo|", thrown away at the end); the result is kept as "xm|N" and "xm|S". Nothing saved before is changed.
   The verdict was fixed before the first run (good()): at least 40 early calls, in profit before 2025 and since 2025; and the start at 09:30 makes more than the one at 10:00 before 2025, since
   2025, bought 1 % dearer, and without its 5 best calls. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test, I = window.mzIxBt && mzIxBt._test, W = window.mzFind && mzFind._test; if (!K || !X || !Q3 || !I || !W) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, inr, cls, esc } = K, HRS = ["09:30", "09:45"], T_ = { to: "10:00" }, PX = "b", SPLIT = "2025-01-01", R = { N: null, S: null }; let loaded = false;
  const at0 = (d, h) => Date.parse(`${d}T${h}:00+05:30`) / 1000;
  async function load() { if (loaded) return; loaded = true; for (const k of ["N", "S"]) R[k] = await dbGet("xm|" + k).catch(() => null) || null; F.redraw(); }
  // how a call ended: booked at 1:2, SL not moved
  function end(x, bars, o) { const P = X.premPath(o, bars), g = Q3.play(false, { e: x.e, sl: x.sl }, P, 1, 2); return Object.assign(x, { P, nf: I.gaps(g, P), o: g.p, l: g.k, z: g.why === "SL" ? 1 : 0, m: g.why === "15:15" ? 915 : I.min0(P) + g.m }); }
  const run = () => K.job("b", "errB", async () => {
    K.setPx(PX); S.strict = true; S.bad5 = 0; await load(); K.say("Reading Nifty's candles…"); await I.load();
    const B = await W.candles(); if (!B.length || !Object.keys(I.G).length) throw new Error('First run "📊 Nifty backtest" (▶ Update)');
    const sess = [...new Set(B.map(b => day(b.t)))], at = new Map(sess.map((d, i) => [d, i])), bn = new Map(B.map((b, i) => [b.t, i])), D = new Map(); B.forEach(b => { const d = day(b.t); let x = D.get(d); if (!x) D.set(d, x = { d, bs: [], h: -Infinity, l: Infinity, c: 0 }); x.bs.push(b); x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; });
    await nifty(B, sess, at, bn, D); await stocks(B, sess, at, bn, D); await dbDel((await dbKeys(PX + "c|")).concat(await dbKeys(PX + "o|")));
  });
  async function nifty(B, sess, at, bn, D) {
    S.pre = "Nifty · "; K.say("looking for signals…"); await new Promise(r => setTimeout(r, 0)); const last = sess[sess.length - 1]; if (R.N && R.N.to === last) return;
    const E = await I.expDays(), days = sess.slice(21), L = I.signals("NIFTY", B, B, sess, days[0], last, HRS[0], T_.to), lot = I.data().lot.NIFTY, rows = [], no = { f2: 0, nf: 0, iv: 0 }, dead = new Set(), go = [];
    if (!(lot > 0)) throw new Error("Nifty's lot size NOT FOUND");
    // as in the live scan: premium and IV first (a strike that fails there can still be called later that day), then the first signal of a strike decides for the day
    const x0 = I.IX[0], T0 = []; let k = 0;
    await K.pool(L, 4, async c => { c.wk = 1; let o = null; for (const [i, e] of I.series(x0, E, sess, c.d)) { o = await X.realOption(c, i, e); if (o && o.sl) break; o = null; } K.say(`premiums ${++k}/${L.length}`); if (!o || o.lv !== "greeks") { no.nf++; return; } if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) { no.iv++; return; } T0.push([c, o]); });
    T0.sort((a, b) => a[0].t - b[0].t).forEach(([c, o]) => { const id = `${c.d}|${o.k}${o.type}`; if (dead.has(id)) return; dead.add(id); const n = at.get(c.d), f = F.nxFilter(sess.slice(Math.max(0, n - 11), n).map(d => D.get(d)), D.get(c.d).bs.filter(b => b.t < c.t), c.side); if (!f) { no.nf++; return; } if (!f.ok) { no.f2++; return; } c.u = F.usual15(B.slice(Math.max(0, bn.get(c.t) - 15), bn.get(c.t))); go.push([c, o]); }); k = 0;
    await K.pool(go, 4, async ([c, o]) => { K.say(`the way of the premiums ${++k}/${go.length}`); const sl = F.nxSl(o.p, c.u); if (!(sl > 0)) { no.nf++; return; } rows.push(end({ d: c.d, h: c.h, s: "NIFTY", k: o.k, y: o.type, x: o.exp, e: o.p, sl, lot }, await X.strikeBars(o, x0[4], c.d, null, 10), o)); });
    if (L.length >= 10 && !T0.length && no.iv < L.length / 2) throw new Error(`Dhan gave no usable premium (${L.length} signals) - send this to Claude`);
    await keep("N", { v: 1, from: days[0], to: last, days: days.length, sig: L.length, no, used: [...dead], rows });
  }
  async function stocks(B, sess, at, bn, D) {
    S.pre = "Stocks · "; K.say("reading the saved scans…"); const K7 = (await dbKeys("7p|")).sort(); if (!K7.length) { S.pre = ""; throw new Error("Stocks: the 5 years of share calls are NOT FOUND on this phone"); } if (R.S && R.S.parts === K7.length) return;
    const C = [], days = [], no = { ix: 0, against: 0, block: 0, th: 0, iv: 0, nf: 0, other: 0, part: 0 }, J = await Q3.list(), bias = Q3.maker(await window.mzAll._test.ixCandles(J), sess); let sig = 0;
    for (const k of K7) { const V = await dbGet(k), Q = await dbGet("7r|" + k.slice(3)); if (!V || !V.calls || !Q) { no.part++; continue; } days.push(...Q.days);
      V.calls.forEach(c => { if (!HRS.includes(c.h) || !(c.lot > 0) || !c.sl) return; const T = at0(c.d, c.h), i = bn.get(T), n = at.get(c.d), p = n > 0 ? D.get(sess[n - 1]) : null; if (i == null || !p) return; const z = F.stockOf({ a: { score: c.f.sc }, q: { side: c.sd }, opt: { p: 1, sl: 0.9 } }, (B[i].o / p.c - 1) * 100); if (!z.ok) return; sig++;
        const x = J.ix[J.s[c.s] == null ? J.ix.length - 1 : J.s[c.s]], v = bias(x.id, c.d, T); if (v == null) { no.ix++; return; } if (v * c.sd < 0) { no.against++; return; } C.push(Object.assign({ t: T, side: c.sd, a80: k.slice(3) }, c)); }); await new Promise(r => setTimeout(r, 0)); }
    const id = await K.ids(), idOf = s => id[X.NOWN[s]] || id[s], G = new Map(); C.forEach(c => { const g = c.a80 + "|" + c.s; if (!G.has(g)) G.set(g, []); G.get(g).push(c); }); const go = []; let k = 0;
    await K.pool([...G.values()], 4, async L => { const c0 = L[0], q = idOf(c0.s), e80 = add(c0.a80, 80), A = q ? await K.candles(q, "NSE_EQ", "EQUITY", add(c0.a80, -80), e80 > X.END7 ? X.END7 : e80) : null; K.say(`candles ${++k}/${G.size}`); if (!A || !A[0].length) { no.nf += L.length; return; }
      const H = X.wrapT(A); for (const c of L) { const r = H.by.get(c.d), d0 = sess[Math.max(0, at.get(c.d) - 21)], r0 = H.by.get(d0); let j = r ? r.i0 : -1; if (!r) { no.nf++; continue; } while (j <= r.i1 && H.at(j).t < c.t) j++; const n0 = bn.get(D.get(d0).bs[0].t), a = F.at(c.t, () => F.tenChecks(H.win(c.d, r0 ? r0.i0 : 0, j), F.niftyBias(B.slice(n0, bn.get(c.t))), c.side));
        if (!a || a.go !== "now" || a.score !== c.f.sc || !a.sl) { no.other++; continue; } if (a.block) { no.block++; continue; } go.push({ d: c.d, h: c.h, t: c.t, s: c.s, side: c.side, lp: c.lp, a, lot: c.lot, q, ch: Math.abs(c.f.ch) || 0 }); } });
    const rows = [], ex = new Map(); k = 0;
    await K.pool(go, 4, async c => { if (!ex.has(c.d)) ex.set(c.d, X.expiries(c.d, sess)); const o = await X.realOption(c, c.q, ex.get(c.d)); K.say(`premiums ${++k}/${go.length}`); if (!o || !o.sl || o.lv !== "greeks") { no.nf++; return; } if (o.thp == null || o.thp > F.PICK.THETA_MAX_PCT) { no.th++; return; } if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) { no.iv++; return; }
      rows.push(end({ d: c.d, h: c.h, s: c.s, k: o.k, y: o.type, x: o.exp, e: o.p, sl: Math.max(o.sl, F.tick(o.p * (1 - F.slTop / 100))), lot: c.lot, ch: c.ch }, await X.strikeBars(o, c.q, c.d, null), o)); });
    if (go.length >= 10 && !rows.length) throw new Error(`Dhan gave no usable premium of the shares (${go.length} calls) - send this to Claude`);
    await keep("S", { v: 1, parts: K7.length, from: days[0], to: days.sort()[days.length - 1], days: days.length, sig, no, rows });
  }
  async function keep(k, v) { v.rows.sort((a, b) => a.d + a.h + a.s < b.d + b.h + b.s ? -1 : 1); await dbPut("xm|" + k, v); R[k] = v; F.redraw(); }
  // [day, ₹ after charges on 1 lot, R]; p = bought so many % dearer
  const money = (x, p) => { const e = x.e * (1 + (p || 0) / 100), o = x.out != null ? x.out : x.o, m = (o - e) * x.lot - X.cost(e, o, x.lot); return m; };
  function facts(L) { const v = L.map(x => money(x)), n = v.length, sum = a => a.reduce((s, x) => s + x, 0), avg = a => a.length ? sum(a) / a.length : null, D = new Map(); L.forEach((x, i) => D.set(x.d, (D.get(x.d) || 0) + v[i])); let c = 0, pk = 0, dd = 0; [...D.keys()].sort().forEach(d => { c += D.get(d); pk = Math.max(pk, c); dd = Math.max(dd, pk - c); });
    const o = v.filter((x, i) => L[i].d < SPLIT), w = v.filter((x, i) => L[i].d >= SPLIT); return { n, win: n ? v.filter(x => x > 0).length / n * 100 : 0, avg: avg(v), tot: c, dd, old: avg(o), neu: avg(w), tot0: sum(o), tot1: sum(w), b5T: sum(v.slice().sort((a, b) => a - b).slice(0, -5)), dearT: sum(L.map(x => money(x, 1))) }; }
  const good = (E, N, A) => E.n < 40 ? "few" : E.old > 0 && E.neu > 0 && A.tot0 > N.tot0 && A.tot1 > N.tot1 && A.dearT > N.dearT && A.b5T > N.b5T ? "yes" : "no";
  const SAY = { few: "⚠️ Too few early calls to judge: keep 10:00", yes: "✅ Better on every check: 09:30 can be tried on paper", no: "❌ Not better on every check: keep 10:00" };
  const usable = Z => Z ? Z.rows.filter(x => !x.nf && x.lot > 0) : [], byT = (a, b) => a.d + a.h < b.d + b.h ? -1 : a.d + a.h > b.d + b.h ? 1 : (b.ch || 0) - (a.ch || 0) || (a.s < b.s ? -1 : 1);
  // both ways of the 5 years, 1 lot: now = start 10:00, all = start 09:30, early = its calls before 10:00 that are really taken, lost = later calls given up for them. null = the backtest is not ready
  function days2(k) {
    const Z = R[k]; if (!Z) return null; if (k === "N") { const V = I.view("NIFTY", "5", "g"); if (!V || V.wait) return null; const used = new Set(Z.used), early = usable(Z), now = V.L.filter(x => x.d >= Z.from && x.d <= Z.to), stay = now.filter(x => !used.has(`${x.d}|${x.k}${x.y}`)); return { now, early, all: early.concat(stay).sort(byT), lost: now.filter(x => used.has(`${x.d}|${x.k}${x.y}`)) }; }
    if (!window.mzStBt || !mzStBt.ready()) { if (window.mzStBt) mzStBt.view("5"); return null; } const D = mzStBt._test.get(), n = new Map(), take = [], all = []; Z.rows.slice().sort(byT).forEach(x => { const q = (n.get(x.d) || 0) + 1; n.set(x.d, q); if (q <= F.stDay && !x.nf && x.lot > 0) take.push(x); });      // a call with minutes missing has its number too, as in the backtest
    const ok = x => x.nr + (n.get(x.d) || 0) <= F.stDay; return { now: D.L, early: take, all: take.concat(D.L.filter(ok)).sort(byT), lost: D.L.filter(x => !ok(x)) };
  }
  function box(k) {
    const Z = R[k], nm = k === "N" ? "Nifty 50" : "Stocks"; if (!Z) return `<div class="fSub">${nm}</div><div class="fStatus">Not checked yet</div>`; const W2 = days2(k), dm = d => d.split("-").reverse().join("-"), hd = `<div class="fSub">${nm} · ${dm(Z.from)} → ${dm(Z.to)} · 1 lot, after charges</div>`; if (!W2) return hd + `<div class="fStatus">Reading the ${nm} backtest… (open it once if this stays)</div>`;
    const E = facts(W2.early), N = facts(W2.now), A = facts(W2.all), c = v => v == null ? "<td>-</td>" : `<td class="${cls(v)}">${inr(v)}</td>`, row = (n, q) => `<tr><td class="btN">${n}</td><td>${q.n}</td>${q.n ? `<td>${Math.round(q.win)} %</td>${c(q.avg)}${c(q.tot)}` : "<td>-</td><td>-</td><td>-</td>"}</tr>`, w = good(E, N, A), miss = Z.rows.filter(x => x.nf || !(x.lot > 0)).length + Z.no.nf + (Z.no.ix || 0) + (Z.no.other || 0);
    const cmp = [["Before 2025", "tot0"], ["Since 2025", "tot1"], ["Bought 1 % dearer", "dearT"], ["Without the best 5", "b5T"]];
    return `${hd}<div class="${w === "yes" ? "fSub" : "fWarn"}">${SAY[w]}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>₹ / call</th><th>₹ total</th></tr></thead><tbody>${row("Start 10:00 (now)", N)}${row("Start 09:30", A)}${row("… calls before 10:00", E)}${HRS.map(h => row("… … " + h, facts(W2.early.filter(x => x.h === h)))).join("")}${row("… calls given up for them", facts(W2.lost))}</tbody></table></div>
      <div class="fChainWrap"><table class="fChain lStat"><thead><tr><th>₹ total</th><th>10:00 (now)</th><th>09:30</th><th></th></tr></thead><tbody>${cmp.map(([n, q]) => `<tr><td class="btN">${n}</td>${c(N[q])}${c(A[q])}<td>${A[q] > N[q] ? "✅" : "❌"}</td></tr>`).join("")}<tr><td class="btN">Biggest fall</td>${c(-N.dd)}${c(-A.dd)}<td></td></tr></tbody></table></div>
      ${E.n ? [["₹ / early call before 2025", E.old], ["₹ / early call since 2025", E.neu]].map(([n, v]) => `<div class="btR"><span>${n}</span><b class="${v == null ? "" : cls(v)}">${v == null ? "-" : inr(v)}</b></div>`).join("") + `<div class="btR"><span>Early calls: 1:2 · SL · 15:15</span><b>${W2.early.filter(x => x.l === 2).length} · ${W2.early.filter(x => x.z).length} · ${W2.early.filter(x => !x.z && x.l !== 2).length}</b></div>` : ""}
      ${miss ? `<div class="fStatus">NOT FOUND, not counted: ${miss} early call(s)</div>` : ""}${Z.no.part ? `<div class="fWarn">⚠️ ${Z.no.part} part(s) of the saved scans could not be read</div>` : ""}<div class="fStatus">${k === "N" ? `Of ${Z.sig} early signals: strategy filter ✗ ${Z.no.f2}, IV ${Z.no.iv}` : `Of ${Z.sig} early ones with 10/10 and Nifty: index against ${Z.no.against}, not clear till 1:1 ${Z.no.block}, theta ${Z.no.th}, IV ${Z.no.iv}`}</div>`;
  }
  function page() { load(); return K.CSS + `<div class="fBox"><div class="fHead">🕤 Before 10 <small>09:30 · 09:45</small></div>${K.barD(false, false, "b")}${box("N")}${box("S")}${R.N || R.S ? window.mzSend ? mzSend.barB() : "" : ""}<small>The live rules, only from 09:30. At 09:30 a share cannot have 10/10: the opening range is made of the first 30 minutes. Real premiums, without the bid–ask. The live calls start at 10:00 till you decide.</small></div>`; }
  const tile = () => { load(); const n = usable(R.N).length + usable(R.S).length; return S.busy === "b" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${R.N || R.S ? n + " early calls" : "Not checked yet"}</span><small>start at 09:30?</small>`; };
  window.mzEarly = { run, page, tile, _test: { setH: (h, to) => { HRS.splice(0, 99, ...h); T_.to = to; }, R, facts, good, usable, money, days2, load, reset: () => { R.N = R.S = null; loaded = false; } } };
})();
