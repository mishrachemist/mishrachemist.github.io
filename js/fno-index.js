"use strict";
/* 🧭 Index filter (25-Dec-2026, user): no PUT while the share's own index is bullish, no CALL while it is bearish.
   Index of a share: data/fno-index.json (NSE's lists; the first sector index that holds it, else its industry's index, else NIFTY 50).
   Bullish / bearish: the Screener's own Nifty rule on finished 15-min candles (price and EMA 9 above EMA 21, above yesterday's close; bearish = the
   opposite; anything else = mixed, and mixed avoids nothing). The rule was fixed BEFORE any result was looked at; 2026 = the exam.
   This page plays it on the saved ⭐ calls of the 5-year run; the live Screener uses the same list and the same rule (js/fno.js). */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, X = window.mzFnoBt && mzFnoBt._test, Z = window.mzSetup && mzSetup._test; if (!K || !X || !Z) return;
  const { S, F, dbGet, dbPut, dbKeys, day, inr, cls, esc } = K, TO = "2026-12-24", ND = "13";      // TO = the end of the 5-year run
  const PER = [["2022-24", d => d < "2025"], ["2025", d => d >= "2025" && d < "2026"], ["2026", d => d >= "2026"]];
  let J = null; async function list() { if (J) return J; const r = await fetch("data/fno-index.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Index list: HTTP " + r.status); const j = await r.json(); if (!j || !j.s || !j.ix || j.ix[j.ix.length - 1].id !== ND) throw new Error("The index list is not complete"); return J = j; }
  // is Dhan's id really this index? its day closes against NSE's own (NSE's close is the average of the last half hour, so never quite the same)
  function same(A, k, j) { const by = {}; for (let i = 0; i < A[0].length; i++) by[day(A[0][i])] = A[4][i]; const g = Object.keys(j.close).filter(d => by[d] && j.close[d][k]).map(d => Math.abs(by[d] / j.close[d][k] - 1) * 100).sort((a, b) => a - b); return { n: g.length, mid: g.length ? g[Math.floor(g.length / 2)] : null, ok: g.length >= 5 && g[Math.floor(g.length / 2)] < 0.3 && g[g.length - 1] < 0.8 }; }
  const run = () => K.job("x", "errX", async () => {
    K.setPx("5"); S.strict = true; const j = await list(), P = X.parts5(), from = K.add(P[P.length - 1], -80), have = new Set(await dbKeys("ix|")); let n = 0;
    for (const [k, x] of j.ix.entries()) { K.say(`Index candles ${++n}/${j.ix.length} · ${x.n}`); if (have.has("ix|" + x.id)) continue;
      const A = await K.candles(x.id, "IDX_I", "INDEX", from, TO); if (!A[0].length) { await dbPut("ix|" + x.id, { t: new Float64Array(0), c: new Float64Array(0), q: null }); continue; }
      const q = same(A, k, j); if (!q.ok) throw Object.assign(new Error(`${x.n}: Dhan's prices are not NSE's (${q.n} days, ${q.mid == null ? "-" : q.mid.toFixed(2)} %) - send this to Claude`), { fatal: true });
      await dbPut("ix|" + x.id, { t: Float64Array.from(A[0]), c: Float64Array.from(A[4]), q }); }
    D = null;
  });
  // the state of an index just before T: 1 bullish, -1 bearish, 0 mixed, null = its last finished candle is missing
  function maker(I, sess) {
    const at = new Map(sess.map((d, i) => [d, i])), mem = new Map(), first = new Map();
    const low = (t, v) => { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (t[m] < v) a = m + 1; else b = m; } return a; }, ts = d => Date.parse(d + "T00:00:00+05:30") / 1000;
    return (id, d, T) => { const k = id + "|" + T; if (mem.has(k)) return mem.get(k); const s = I[id]; let v = null;
      if (s && s.t.length && at.has(d)) { const e = low(s.t, T); if (e > 0 && s.t[e - 1] === T - 900 && day(s.t[e - 1]) === d) {
        const fk = id + "|" + d; if (!first.has(fk)) first.set(fk, low(s.t, ts(sess[Math.max(0, at.get(d) - 21)]))); const B = []; for (let i = first.get(fk); i < e; i++) B.push({ t: s.t[i], o: s.c[i], h: s.c[i], l: s.c[i], c: s.c[i] });
        const b = F.at(T, () => F.niftyBias(B)); if (b.up != null) v = b.up ? 1 : b.dn ? -1 : 0; } }
      mem.set(k, v); return v; };
  }
  const fresh = () => ({ L: [], parts: 0, nf: 0, chk: 0, dif: 0, ix: 0 });
  function add(R, W, bias, j, o) {
    R.rows.forEach((x, i) => { const P = W.prem[i]; if (!x.a || !x.a[0] || !P || !(x.lot > 0) || !(x.e > x.sl)) return;
      const T = Date.parse(`${x.d}T${x.h}:00+05:30`) / 1000, sd = x.y === "PE" ? -1 : 1, z = j.ix[j.s[x.s] == null ? j.ix.length - 1 : j.s[x.s]], v = bias(z.id, x.d, T), nv = bias(ND, x.d, T);
      if (x.f && x.f.nf != null && nv != null) { o.chk++; if ((nv === sd ? 1 : 0) !== x.f.nf) o.dif++; }      // the run's own Nifty check, worked out again here
      if (v == null) { o.nf++; return; } const r = { d: x.d, s: x.s, z: z.n, rel: v * sd, nr: nv == null ? null : nv * sd };
      ["now", "trail"].forEach(k => { const g = Z.play(k, x, P), m = (g.p - x.e) * x.lot - X.cost(x.e, g.p, x.lot); r[k] = [x.d, m, m / ((x.e - x.sl) * x.lot)]; }); o.L.push(r); });
  }
  let D = null, busy = false, have = 0, got = 0;
  async function load() {
    await window.mzFnoBt.ready; const j = await list(), I = {}, o = fresh(); for (const k of await dbKeys("ix|")) { I[k.slice(3)] = await dbGet(k); } o.ix = j.ix.filter(x => I[x.id]).length; o.no = j.ix.filter(x => I[x.id] && !I[x.id].t.length).map(x => x.n); if (o.ix < j.ix.length) return o;
    const sess = [...new Set(Array.from(I[ND].t, t => day(t)))], bias = maker(I, sess);
    for (const k of await dbKeys("7p|")) { const W = await dbGet(k), R = await dbGet("7r|" + k.slice(3)); if (!W || !R || W.prem.length !== R.rows.length) continue; add(R, W, bias, j, o); o.parts++; await new Promise(r => setTimeout(r, 0)); }
    return o;
  }
  function tile(rd) { if (rd || !F.native() || !have) return ""; return S.busy === "x" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${got ? "Index with the call?" : "Not run yet"}</span><small>PUT / CALL by the share's index</small>`; }
  function bar() {
    let t = {}; try { t = JSON.parse(MoltrixApp.dhanStatus()); } catch (e) {} const left = t.exp ? t.exp - Date.now() / 1000 : null, mine = S.busy === "x", ok = t.has && !(left != null && left <= 0), b = (a, x, off) => `<button type="button" data-act="${a}" class="scrGo" ${off ? "disabled" : ""}>${x}</button>`;
    return `<div class="fBar">${b("dhkey", "🔑 Token", mine)}${mine ? b("btstop", "■ Stop") : b("dhidx", "▶ Get index candles", !ok || S.busy)}</div><div class="fBar"><span class="fStatus" ${mine ? 'id="fnoBtMsg"' : ""}>${esc(mine ? S.msg : S.errX ? "⚠️ " + S.errX : !t.has ? "No token" : left != null && left <= 0 ? "⚠️ Token expired" : left == null ? "Token saved" : "Token: " + Math.floor(left / 3600) + " h left")}</span></div>`;
  }
  function page() {
    const hd = K.CSS + '<div class="fBox"><div class="fHead">🧭 Index filter</div>' + [["Index bullish", "no PUT"], ["Index bearish", "no CALL"], ["Index mixed", "both allowed"]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("");
    if (S.busy === "x") return hd + bar() + "</div>";
    if (!D && !busy) { busy = true; load().then(o => { D = o; got = o.L.length; }).catch(e => { D = Object.assign(fresh(), { err: String(e && e.message || e) }); }).then(() => { busy = false; F.redraw(); }); }
    if (!D) return hd + '<div class="fSub">Reading the saved calls…</div></div>'; if (D.err) return hd + bar() + `<div class="fWarn">⚠️ ${esc(D.err)}</div></div>`; if (!D.L.length) return hd + bar() + "</div>";
    const row = (n, z) => `<tr><td class="btN">${n}</td><td>${z.n}</td>${z.n ? `<td>${Math.round(z.w)} %</td><td class="${cls(z.r)}">${(z.r > 0 ? "+" : z.r < 0 ? "−" : "") + Math.abs(z.r).toFixed(2)}</td><td class="${cls(z.m)}">${inr(z.m)}</td><td>${z.t.toFixed(1)}</td>` : "<td>-</td><td>-</td><td>-</td><td>-</td>"}</tr>`;
    const tab = R => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>Profit</th><th>R / call</th><th>₹ / call</th><th>t</th></tr></thead><tbody>${R.map(x => row(x[0], x[1])).join("")}</tbody></table></div>`;
    const s = (f, k) => Z.sum(D.L.filter(f).map(r => r[k || "now"])), kp = r => r.rel >= 0, av = r => r.rel < 0, old = r => r.d < "2026", full = D.parts >= X.parts5().length, ex = s(r => r.d >= "2026" && kp(r));
    const ok = !full ? "wait" : ex.n < 100 ? "few" : ex.r <= 0 ? "no" : ex.t >= 2 ? "yes" : "weak", V = { wait: "⏳ Not all parts yet - no verdict", few: "⚠️ Too few calls in 2026", no: "❌ Still a loss in 2026", weak: "⚠️ Profit in 2026, but it can be luck", yes: "✅ Profit in 2026" };
    const three = k => PER.flatMap(([n, f], i) => i === 2 && !full ? [] : [[n + " · kept", s(r => f(r.d) && kp(r), k)], [n + " · avoided", s(r => f(r.d) && av(r), k)]]);
    return hd + `<div class="fSub">SL stays, book at 1:2</div>${tab(three("now").concat(full ? [["All · kept", s(kp)], ["All · avoided", s(av)], ["All ⭐, no filter", s(() => true)]] : []))}<div class="${ok === "yes" ? "fSub" : "fWarn"}">${V[ok]}</div>
      <div class="fSub">Your trailing SL</div>${tab(three("trail"))}
      <div class="fSub">The index at the call · 2022-25</div>${tab([["With the call", s(r => old(r) && r.rel === 1)], ["Mixed", s(r => old(r) && r.rel === 0)], ["Against", s(r => old(r) && r.rel === -1)]])}
      <div class="fSub">With NIFTY 50 for every share · 2022-25</div>${tab([["Kept", s(r => old(r) && r.nr != null && r.nr >= 0)], ["Avoided", s(r => old(r) && r.nr != null && r.nr < 0)]])}
      <div class="btR"><span>Check: Nifty state as in the 5-year run</span><b>${D.chk - D.dif} of ${D.chk}</b></div>
      <small>After charges. Today's index lists are used for all years. Not checked: bid–ask. NOT FOUND: ${D.nf} calls without the index's candle${D.no.length ? "; no candles at all: " + esc(D.no.join(", ")) : ""}.</small></div>`;
  }
  (async () => { await null; try { if (F.native()) { await window.mzFnoBt.ready; have = (await dbKeys("7p|")).length; got = (await dbKeys("ix|")).length; if (have) F.redraw(); } } catch (e) {} })();
  window.mzIndex = { tile, page, run, _test: { add, fresh, maker, same, list, load, set: (d, h) => { D = d; have = h; got = d ? d.L.length : 0; } } };
})();
