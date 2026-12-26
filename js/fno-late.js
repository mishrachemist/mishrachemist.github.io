"use strict";
/* 🕑 After 2 PM (26-Dec-2026, user): is the limit "no new call from 14:00 on" needed? The calls the two live strategies would have made at 14:00, 14:15 and 14:30, with real
   1-minute premiums of Dhan. Same rules as before 14:00: Nifty (js/fno.js nxFilter, nxSl) and stocks (stockOf, SL at most 15 %), a strike whose first signal came earlier that
   day is not called again, 1:2, SL not moved, out at 15:15. Only what is missing is asked from Dhan: the premiums of these calls and, for the shares, the candles of the 160 days
   before them (for "no resistance / support before 1:1"). Nothing saved before is changed; the result is kept as "xl|N" and "xl|S".
   The verdict was fixed before the first run: at least 40 calls, in profit before 2025 and since 2025, and still in profit without its 5 best calls and when bought 1 % dearer. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Q3 = window.mzStar3 && mzStar3._test, I = window.mzIxBt && mzIxBt._test, W = window.mzFind && mzFind._test; if (!K || !X || !Q3 || !I || !W) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, inr, cls, esc } = K, HRS = ["14:00", "14:15", "14:30"], T_ = { all: 0, to: "14:45" }, SPLIT = "2025-01-01", R = { N: null, S: null }; let loaded = false;
  const at0 = (d, h) => Date.parse(`${d}T${h}:00+05:30`) / 1000;
  async function load() { if (loaded) return; loaded = true; for (const k of ["N", "S"]) R[k] = await dbGet("xl|" + k).catch(() => null) || null; F.redraw(); }
  // how a call ended: booked at 1:2, SL not moved
  function end(x, bars, o) { const P = X.premPath(o, bars), g = Q3.play(false, { e: x.e, sl: x.sl }, P, 1, 2); return Object.assign(x, { P, nf: I.gaps(g, P), o: g.p, l: g.k, z: g.why === "SL" ? 1 : 0, m: g.why === "15:15" ? 915 : I.min0(P) + g.m }); }
  const run = () => K.job("t", "errT", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; await load(); K.say("Reading Nifty's candles…"); await I.load();
    const B = await W.candles(); if (!B.length || !Object.keys(I.G).length) throw new Error('First run "📊 Nifty backtest" (▶ Update)');
    const sess = [...new Set(B.map(b => day(b.t)))], at = new Map(sess.map((d, i) => [d, i])), bn = new Map(B.map((b, i) => [b.t, i])), D = new Map(); B.forEach(b => { const d = day(b.t); let x = D.get(d); if (!x) D.set(d, x = { d, bs: [], h: -Infinity, l: Infinity, c: 0 }); x.bs.push(b); x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; });
    await nifty(B, sess, at, bn, D); await stocks(B, sess, at, bn, D);
  });
  async function nifty(B, sess, at, bn, D) {
    S.pre = "Nifty · "; K.say("looking for signals…"); await new Promise(r => setTimeout(r, 0)); const last = sess[sess.length - 1]; if (R.N && R.N.to === last) return;
    const E = await I.expDays(), days = sess.slice(21), early = new Set(T_.all ? [] : I.data().P.flatMap(p => p.rows).filter(x => x.s === "NIFTY").map(x => `${x.d}|${x.k}${x.y}`)), L = I.signals("NIFTY", B, B, sess, days[0], last, HRS[0], T_.to), lot = I.data().lot.NIFTY, rows = [], no = { early: 0, f2: 0, nf: 0, iv: 0 }, dead = new Set(), go = [];
    if (!(lot > 0)) throw new Error("Nifty's lot size NOT FOUND");
    // the filter first: a call that does not pass needs no premium. Its strike is then used up for the day, as in the live scan
    L.forEach(c => { const y = c.side < 0 ? "PE" : "CE", id = `${c.d}|${Math.round(c.lp / 50) * 50}${y}`; if (early.has(id) || dead.has(id)) { no.early++; return; } const n = at.get(c.d), f = F.nxFilter(sess.slice(Math.max(0, n - 11), n).map(d => D.get(d)), D.get(c.d).bs.filter(b => b.t < c.t), c.side); if (!f) { no.nf++; return; } if (!f.ok) { dead.add(id); no.f2++; return; } dead.add(id); c.u = F.usual15(B.slice(Math.max(0, bn.get(c.t) - 15), bn.get(c.t))); go.push(c); });
    const x0 = I.IX[0]; let k = 0;
    await K.pool(go, 4, async c => { c.wk = 1; let o = null; for (const [i, e] of I.series(x0, E, sess, c.d)) { o = await X.realOption(c, i, e); if (o) break; } K.say(`premiums ${++k}/${go.length}`); if (!o || o.lv !== "greeks") { no.nf++; return; } if (early.has(`${c.d}|${o.k}${o.type}`)) { no.early++; return; } if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) { no.iv++; return; }
      const sl = F.nxSl(o.p, c.u); if (!(sl > 0)) { no.nf++; return; } rows.push(end({ d: c.d, h: c.h, s: "NIFTY", k: o.k, y: o.type, x: o.exp, e: o.p, sl, lot }, await X.strikeBars(o, x0[4], c.d, null, 10), o)); });
    if (go.length >= 10 && !rows.length && no.iv < go.length / 2) throw new Error(`Dhan gave no usable premium (${go.length} calls) - send this to Claude`);
    await keep("N", { v: 1, from: days[0], to: last, days: days.length, sig: L.length, no, rows }); await dbDel(await dbKeys("5o|I"));
  }
  async function stocks(B, sess, at, bn, D) {
    S.pre = "Stocks · "; K.say("reading the saved scans…"); const K7 = (await dbKeys("7p|")).sort(); if (!K7.length) { S.pre = ""; throw new Error("Stocks: the 5 years of share calls are NOT FOUND on this phone"); } if (R.S && R.S.parts === K7.length) return;
    const C = [], days = [], no = { ix: 0, against: 0, block: 0, th: 0, iv: 0, nf: 0, other: 0, part: 0 }, J = await Q3.list(), bias = Q3.maker(await Q3.ixCandles(), sess); let sig = 0;
    for (const k of K7) { const V = await dbGet(k), Q = await dbGet("7r|" + k.slice(3)); if (!V || !V.calls || !Q) { no.part++; continue; } days.push(...Q.days);
      V.calls.forEach(c => { if (!HRS.includes(c.h) || !(c.lot > 0) || !c.sl) return; const T = at0(c.d, c.h), i = bn.get(T), n = at.get(c.d), p = n > 0 ? D.get(sess[n - 1]) : null; if (i == null || !p) return; const z = F.stockOf({ a: { score: c.f.sc }, q: { side: c.sd }, opt: { p: 1, sl: 0.9 } }, (B[i].o / p.c - 1) * 100); if (!z.ok) return; sig++;
        const x = J.ix[J.s[c.s] == null ? J.ix.length - 1 : J.s[c.s]], v = bias(x.id, c.d, T); if (v == null) { no.ix++; return; } if (v * c.sd < 0) { no.against++; return; } C.push(Object.assign({ t: T, side: c.sd, a80: k.slice(3) }, c)); }); await new Promise(r => setTimeout(r, 0)); }
    const id = await K.ids(), idOf = s => id[X.NOWN[s]] || id[s], G = new Map(); C.forEach(c => { const g = c.a80 + "|" + c.s; if (!G.has(g)) G.set(g, []); G.get(g).push(c); }); const go = []; let k = 0;
    await K.pool([...G.values()], 4, async L => { const c0 = L[0], q = idOf(c0.s), e80 = add(c0.a80, 80), A = q ? await K.candles(q, "NSE_EQ", "EQUITY", add(c0.a80, -80), e80 > X.END7 ? X.END7 : e80) : null; K.say(`candles ${++k}/${G.size}`); if (!A || !A[0].length) { no.nf += L.length; return; }
      const H = X.wrapT(A); for (const c of L) { const r = H.by.get(c.d), d0 = sess[Math.max(0, at.get(c.d) - 21)], r0 = H.by.get(d0); let j = r ? r.i0 : -1; if (!r) { no.nf++; continue; } while (j <= r.i1 && H.at(j).t < c.t) j++; const n0 = bn.get(D.get(d0).bs[0].t), a = F.at(c.t, () => F.tenChecks(H.win(c.d, r0 ? r0.i0 : 0, j), F.niftyBias(B.slice(n0, bn.get(c.t))), c.side));
        if (!a || a.go !== "now" || a.score !== c.f.sc || !a.sl) { no.other++; continue; } if (a.block) { no.block++; continue; } go.push({ d: c.d, h: c.h, t: c.t, s: c.s, side: c.side, lp: c.lp, a, lot: c.lot, q }); } });
    const rows = [], ex = new Map(); k = 0;
    await K.pool(go, 4, async c => { if (!ex.has(c.d)) ex.set(c.d, X.expiries(c.d, sess)); const o = await X.realOption(c, c.q, ex.get(c.d)); K.say(`premiums ${++k}/${go.length}`); if (!o || !o.sl || o.lv !== "greeks") { no.nf++; return; } if (o.thp == null || o.thp > F.PICK.THETA_MAX_PCT) { no.th++; return; } if (o.iv > F.PICK.IV_HV_MAX * c.a.hv) { no.iv++; return; }
      rows.push(end({ d: c.d, h: c.h, s: c.s, k: o.k, y: o.type, x: o.exp, e: o.p, sl: Math.max(o.sl, F.tick(o.p * (1 - F.slTop / 100))), lot: c.lot }, await X.strikeBars(o, c.q, c.d, null), o)); });
    if (go.length >= 10 && !rows.length) throw new Error(`Dhan gave no usable premium of the shares (${go.length} calls) - send this to Claude`);
    await keep("S", { v: 1, parts: K7.length, from: days[0], to: days.sort()[days.length - 1], days: days.length, sig, no, rows }); await dbDel((await dbKeys("5c|NSE_EQ|")).concat((await dbKeys("5o|")).filter(q => !/^5o\|[IBM]/.test(q))));
  }
  async function keep(k, v) { v.rows.sort((a, b) => a.d + a.h + a.s < b.d + b.h + b.s ? -1 : 1); await dbPut("xl|" + k, v); R[k] = v; F.redraw(); }
  // [day, ₹ after charges on 1 lot, R]; p = bought so many % dearer
  const money = (x, p) => { const e = x.e * (1 + (p || 0) / 100), o = x.out != null ? x.out : x.o, m = (o - e) * x.lot - X.cost(e, o, x.lot); return m; };
  function facts(L) { const v = L.map(x => money(x)), n = v.length, avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null, D = new Map(); L.forEach((x, i) => D.set(x.d, (D.get(x.d) || 0) + v[i])); let c = 0, pk = 0, dd = 0; [...D.keys()].sort().forEach(d => { c += D.get(d); pk = Math.max(pk, c); dd = Math.max(dd, pk - c); });
    return { n, win: n ? v.filter(x => x > 0).length / n * 100 : 0, avg: avg(v), tot: c, dd, old: avg(v.filter((x, i) => L[i].d < SPLIT)), neu: avg(v.filter((x, i) => L[i].d >= SPLIT)), b5: avg(v.slice().sort((a, b) => a - b).slice(0, -5)), dear: avg(L.map(x => money(x, 1))) }; }
  const good = f => f.n < 40 ? "few" : f.old > 0 && f.neu > 0 && f.b5 > 0 && f.dear > 0 ? "yes" : "no";
  const SAY = { few: "⚠️ Too few calls to judge", yes: "✅ Good on every check: 14:30 can be tried on paper", no: "❌ Not good on every check: keep 14:00" };
  const usable = Z => Z ? Z.rows.filter(x => !x.nf && x.lot > 0) : [];
  // the same strategy before 14:00, 1 lot
  function before(k) { if (k === "N") { const V = I.view("NIFTY", "5", "g"); return V && !V.wait ? V.L : null; } const V = window.mzStBt && mzStBt.view("5"); return V && !V.wait ? V.L : null; }
  function box(k) {
    const Z = R[k], nm = k === "N" ? "Nifty 50" : "Stocks"; if (!Z) return `<div class="fSub">${nm}</div><div class="fStatus">Not checked yet</div>`; const L = usable(Z), f = facts(L), O = before(k), c = v => v == null ? "<td>-</td>" : `<td class="${cls(v)}">${inr(v)}</td>`, row = (n, M) => { const q = facts(M); return `<tr><td class="btN">${n}</td><td>${q.n}</td>${q.n ? `<td>${Math.round(q.win)} %</td>${c(q.avg)}${c(q.tot)}` : "<td>-</td><td>-</td><td>-</td>"}</tr>`; }, li = A => A.map(([n, v, w]) => `<div class="btR"><span>${n}</span><b class="${w == null ? "" : cls(w)}">${v}</b></div>`).join(""), rs = (n, v) => [n, v == null ? "-" : inr(v), v], q = f2 => L.filter(f2).length, dm = d => d.split("-").reverse().join("-"), w = good(f), miss = Z.rows.length - L.length + Z.no.nf + (Z.no.ix || 0) + (Z.no.other || 0);
    return `<div class="fSub">${nm} · ${dm(Z.from)} → ${dm(Z.to)} · 1 lot, after charges</div><div class="${w === "yes" ? "fSub" : "fWarn"}">${SAY[w]}</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>₹ / call</th><th>₹ total</th></tr></thead><tbody>${O ? row("10:00–14:00 (now)", O) : ""}${row("After 14:00", L)}${HRS.map(h => row("… " + h, L.filter(x => x.h === h))).join("")}</tbody></table></div>
      ${L.length ? li([rs("₹ / call before 2025", f.old), rs("₹ / call since 2025", f.neu), rs("₹ / call without the best 5", f.b5), rs("₹ / call, bought 1 % dearer", f.dear), rs("Biggest fall", -f.dd), ["1:2, all booked", q(x => x.l === 2)], ["SL", q(x => x.z)], ["15:15, below 1:2", q(x => !x.z && x.l !== 2)]]) : ""}
      ${miss ? `<div class="fStatus">NOT FOUND, not counted: ${miss} call(s)</div>` : ""}${Z.no.part ? `<div class="fWarn">⚠️ ${Z.no.part} part(s) of the saved scans could not be read</div>` : ""}<div class="fStatus">${k === "N" ? `Of ${Z.sig} signals: strike already used that day ${Z.no.early}, strategy filter ${Z.no.f2}, IV ${Z.no.iv}` : `Of ${Z.sig} with 10/10 and Nifty: index against ${Z.no.against}, not clear till 1:1 ${Z.no.block}, theta ${Z.no.th}, IV ${Z.no.iv}`}</div>`;
  }
  function page() { load(); return K.CSS + `<div class="fBox"><div class="fHead">🕑 After 2 PM <small>14:00 · 14:15 · 14:30</small></div>${K.barD(false, false, "t")}${box("N")}${box("S")}<small>The live rules, only later in the day. Real premiums, without the bid–ask. The live calls stop at 14:00 till you decide.</small></div>`; }
  const tile = () => { load(); const n = usable(R.N).length + usable(R.S).length; return S.busy === "t" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${R.N || R.S ? n + " calls" : "Not checked yet"}</span><small>is the 14:00 limit needed?</small>`; };
  window.mzLate = { run, page, tile, raw: () => R, _test: { setH: (h, to) => { HRS.splice(0, 99, ...h); T_.all = 1; T_.to = to; }, R, facts, good, usable, money, nifty, stocks, reset: () => { R.N = R.S = null; loaded = false; } } };
})();
