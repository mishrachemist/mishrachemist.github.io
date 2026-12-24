"use strict";
/* ⚡ Gamma "Hero Zero" check (24-Dec-2026, user): index options on their own expiry day, bought after 13:00 at a premium below 10,
   no SL, sold at 10 times the price or at 15:20; at most ₹10,000 a day, only the day's first call.
   Real 1-minute premiums from Dhan (5 years) through the phone app; needs js/fno-bt.js (requests, storage, token bar). */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit; if (!K) return;
  const { S, F, dbGet, dbPut, dbKeys, dbDel, add, day, hm, esc, r2, inr, cls } = K;
  const FROM = "13:00", OUT = "15:20", MAXP = 10, BUDGET = 10000, M0 = 12 * 60 + 30, NM = 180, SPLIT = "2025-01-01", FREEZE = 1800;      // minutes 12:30 – 15:29
  // only NIFTY and BANKNIFTY (24-Dec-2026, user). spot range = a check that Dhan's id is really this index
  const IX = [["NIFTY", "13", 12000, 45000, d => d < "2025-09-01" ? [4] : [2]],
    ["BANKNIFTY", "25", 28000, 110000, d => d < "2023-09-04" ? [4] : d < "2025-01-01" ? [3, 4] : d < "2025-09-01" ? [4] : [2]]];
  const OF = ["timestamp", "open", "high", "low", "close", "strike", "spot"], D = {}; let loaded = false, loading = null, have = 0;
  // days on which an index can expire: the weekday (or the session before a holiday); weekly for all till Nov-2024, then only NIFTY, the others monthly
  // 24-Dec-2026: the real days from NSE's own files (data/fno-expiries.json); the weekday rule only for days after that list
  function plan(sess, today, real) {
    const upto = real && real.days.length ? real.days[real.days.length - 1] : "", R = {}; IX.forEach(([s]) => { R[s] = new Set(real && real.exp[s] || []); });
    const set = new Set(sess), last = sess[sess.length - 1], L = [], seen = new Set();
    IX.forEach(([s, id, lo, hi, wd]) => { for (let d = sess[0]; d <= last; d = add(d, 1)) { if (!wd(d).includes(new Date(d + "T00:00:00Z").getUTCDay())) continue;
      if (s !== "NIFTY" && d > "2024-11-20" && add(d, 7).slice(0, 7) === d.slice(0, 7)) continue;
      let e = d; for (let n = 0; n < 5 && !set.has(e); n++) e = add(e, -1); if (!set.has(e) || e >= today || seen.has(s + e)) continue; seen.add(s + e); if (e <= upto) continue; L.push({ s, id, lo, hi, d: e }); }
      R[s].forEach(e => { if (e >= sess[0] && e < today && set.has(e)) L.push({ s, id, lo, hi, d: e }); }); });
    return L.sort((a, b) => a.d < b.d ? 1 : a.d > b.d ? -1 : 0);
  }
  async function roll(id, d, type, flag, off) {      // one day of a strike kept at a distance from the money, from 12:30
    let j; try { j = await K.dh("rollingoption", { exchangeSegment: "NSE_FNO", interval: "1", securityId: id, instrument: "OPTIDX", expiryFlag: flag, expiryCode: "1", strike: off ? "ATM" + (off > 0 ? "+" : "") + off : "ATM", drvOptionType: type === "CE" ? "CALL" : "PUT", requiredData: OF.slice(1), fromDate: d, toDate: add(d, 1) }); }
    catch (e) { if (e.fatal || e.message === "stopped") throw e; return null; }
    const g = (j.data || j)[type.toLowerCase()] || {}, t = g.timestamp || [], out = []; t.forEach((x, i) => { const h = hm(x), m = +h.slice(0, 2) * 60 + +h.slice(3, 5) - M0; if (m < 0 || m >= NM || day(x) !== d) return; out.push([m, g.open[i], g.high[i], g.low[i], g.close[i], g.strike[i], g.spot ? g.spot[i] : NaN]); }); return out;
  }
  // does this contract expire today? then nothing but the intrinsic value is left at the end of the day
  function dies(A) { const z = A.filter(x => x[0] >= 170 && x[6] > 0); if (z.length < 3) return false; const v = z.map(x => (x[4] - Math.max(0, x[6] - x[5])) / x[6]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] < 0.001; }
  async function one(q) {      // -> { d, s, spot, K: { "CE|24000": [open, high, low, close] } } or { none }
    let A = null, flag = ""; for (const f of ["WEEK", "MONTH"]) { const x = await roll(q.id, q.d, "CE", f, 0); if (x && x.length && dies(x)) { A = x; flag = f; break; } }
    if (!A) return { none: 1, d: q.d, s: q.s };
    const sp = A.find(x => x[6] > 0)[6]; if (sp < q.lo || sp > q.hi) return { none: 2, d: q.d, s: q.s, sp };
    const spot = new Float32Array(NM).fill(NaN), at = new Float32Array(NM).fill(NaN), G = {}; A.forEach(x => { spot[x[0]] = x[6]; at[x[0]] = x[5]; });
    const put = (type, B) => B.forEach(x => { const k = type + "|" + x[5], g = G[k] || (G[k] = [0, 1, 2, 3].map(() => new Float32Array(NM).fill(NaN))); for (let f = 0; f < 4; f++) g[f][x[0]] = x[1 + f]; });
    put("CE", A); const jobs = []; for (const type of ["CE", "PE"]) for (let n = type === "CE" ? 1 : 0; n <= 10; n++) jobs.push([type, n]);
    let flip = 1; const p1 = await roll(q.id, q.d, "PE", flag, -1); if (p1 && p1.length) { const x = p1.find(y => at[y[0]] > 0); if (x && x[5] > at[x[0]]) flip = -1; }
    for (const n of [1, 2, 3]) jobs.push(["CE", -n], ["PE", -n]);      // in the money: a strike that has run
    let got = 0; for (const [type, n] of jobs) { const B = await roll(q.id, q.d, type, flag, type === "CE" ? n : -n * flip); if (B && B.length) { put(type, B); got++; } }
    if (got < 8) return { none: 3, d: q.d, s: q.s };
    for (const k in G) { let low = false; for (let m = 30; m < NM; m++) if (G[k][3][m] < 12) { low = true; break; } if (!low) delete G[k]; }      // only strikes that were cheap after 13:00
    return { d: q.d, s: q.s, flag, spot, K: G };
  }
  const key = (s, d) => `gz|${d}|${s}`;
  const load = async () => { if (loaded || !F.native()) return; const L = await dbKeys("gz|"); for (const k of L) { if (!IX.some(x => k.endsWith("|" + x[0]))) continue; if (!D[k]) D[k] = prep(await dbGet(k)); } loaded = true; };
  const run = () => K.job("g", "errG", async () => {
    K.setPx("5"); S.strict = true; await load(); K.say("Nifty…"); const today = day(Date.now() / 1000), from = add(today, -5 * 365 + 5);
    const N = await K.candles("13", "IDX_I", "INDEX", from, today), sess = [...new Set(Array.from(N[0], t => day(t)))]; if (sess.length < 250) throw new Error("Dhan gave only " + sess.length + " days of Nifty candles");
    const rr = await fetch("data/fno-expiries.json", { cache: "no-cache" }); if (!rr.ok) throw new Error("Expiry days: HTTP " + rr.status); const L = plan(sess, today, await rr.json());
    { const ok = new Set(L.map(q => key(q.s, q.d))); for (const k of Object.keys(D)) if (!ok.has(k)) { delete D[k]; await dbDel([k]); } }      // days guessed by the earlier version that were no expiry
    const todo = L.filter(q => !D[key(q.s, q.d)]); let n = L.length - todo.length, wrong = {}, bad = []; await dbPut("gzplan", L.length); S.gzAll = L.length;
    await K.pool(todo, 3, async q => { if (wrong[q.s] >= 3) { n++; return; } const v = await one(q); if (v.none === 2) { wrong[q.s] = (wrong[q.s] || 0) + 1; } await dbPut(key(q.s, q.d), v); D[key(q.s, q.d)] = prep(v); n++;
      // nothing usable on the first 20 days = something is wrong: stop at once, keep nothing
      if (bad) { if (v.K) bad = null; else { bad.push(v.none); if (bad.length >= 20) { const w = [1, 2, 3].map(c => bad.filter(x => x === c).length).join("/"); for (const k of await dbKeys("gz|")) if ((D[k] || {}).none) { delete D[k]; await dbDel([k]); } throw Object.assign(new Error("No expiring option found on 20 days (" + w + ") - send this to Claude"), { fatal: true }); } } } K.say(`Expiry days ${n}/${L.length} · ${q.s} ${q.d.split("-").reverse().join("-")}`); });
    S.gzDone = true; await dbPut("gzdone", 1); await dbDel((await dbKeys("5c|IDX_I")).filter(k => k.split("|")[4] === today));
  });
  const tm = m => String(Math.floor((m + M0) / 60)).padStart(2, "0") + ":" + String((m + M0) % 60).padStart(2, "0"), mi = h => +h.slice(0, 2) * 60 + +h.slice(3, 5) - M0;
  // ₹ with BUDGET at entry e and sale value x (per unit): brokerage 20 an order of at most FREEZE units, STT, NSE, SEBI, stamp, GST
  function money(e, x, parts) { const q = BUDGET / e, b = BUDGET, v = q * x, o = Math.ceil(q / FREEZE) * (1 + (x > 0 ? parts || 1 : 0)), br = 20 * o, tx = (b + v) * 0.0003553, se = (b + v) * 1e-6; return v - b - (br + tx + se) * 1.18 - v * 0.0015 - b * 0.00003; }
  // every burst of one expiry day that could be a call: up ≥ 30 % from the lowest close of the last 15 minutes, bought at the next
  // minute's opening price; with how it went on. Only this is kept in memory (the minutes stay in the phone's storage).
  function prep(v) {
    if (!v || !v.K) return v; const C = [], z = mi(OUT) - 5;
    for (const k in v.K) { const [o, h, l, c] = v.K[k], [type, st] = k.split("|");
      for (let m = mi(FROM); m < z; m++) { if (!(c[m] > 0)) continue; let lo = Infinity, n = 0; for (let j = m - 15; j < m; j++) if (c[j] > 0) { n++; if (c[j] < lo) lo = c[j]; } if (n < 5 || c[m] / lo < 1.3) continue;
        let b = m + 1; if (!(o[b] > 0)) b++; const e = o[b]; if (!(e >= 0.5) || e >= MAXP) continue;
        const s0 = v.spot[m - 15], s1 = v.spot[m], q = { m: b, sm: m, e, jump: c[m] / lo, tr: s0 > 0 && s1 > 0 ? (s1 / s0 - 1) * 100 * (type === "CE" ? 1 : -1) : null, type, strike: +st, k }; C.push(Object.assign(q, follow(v, q))); } }
    return { d: v.d, s: v.s, C: C.sort((x, y) => x.m - y.m || y.jump - x.jump) };
  }
  // how the call went on: the highest multiple and the value at 15:20
  function follow(v, q) {
    const [o, h, l, c] = v.K[q.k], z = mi(OUT); let top = 0, at = 0, end = null, em = -1; for (let m = q.m; m <= z; m++) { const x = m === z ? o[m] : h[m]; if (x > 0 && x / q.e > top) { top = x / q.e; at = m; } const y = m === z ? o[m] : c[m]; if (y > 0) { end = y; em = m; } }
    // beyond Dhan's strikes only the intrinsic value is sure (a lower limit)
    const inn = m => { const s = v.spot[m]; return s > 0 ? Math.max(0, q.type === "CE" ? s - q.strike : q.strike - s) : NaN; };
    for (let m = q.m; m <= z; m++) if (!(h[m] > 0)) { const x = inn(m); if (x / q.e > top) { top = x / q.e; at = m; } }
    if (z - em > 10) { let x = NaN; for (let m = z; m > z - 10 && !(x >= 0); m--) x = inn(m); end = x >= 0 ? x : end; } return { top, at, end: end == null ? 0 : end };
  }
  const T_ = [3, 5, 10];
  const gain = (r, x) => x === "half" ? (r.top >= 10 ? money(r.e, (10 * r.e + Math.max(0, r.end)) / 2, 2) : money(r.e, r.end)) : x === "hold" ? money(r.e, r.end) : money(r.e, r.top >= x ? x * r.e : r.end);
  function first(v, P) { const f = mi(P.from); for (const q of v.C) if (q.sm >= f && (q.jump - 1) * 100 >= P.jump - 1e-6 && q.e >= P.lo && q.e < P.hi && (!P.trend || q.tr != null && q.tr >= P.trend)) return q; return null; }
  // the day's first call over all indices that expire that day
  function days(P) { const B = {}; Object.values(D).forEach(v => { if (v && v.C && (!P.ix || v.s === P.ix)) (B[v.d] = B[v.d] || []).push(v); }); const out = []; Object.keys(B).sort().forEach(d => { let b = null; B[d].forEach(v => { const q = first(v, P); if (q && (!b || q.m < b.q.m || q.m === b.q.m && q.jump > b.q.jump)) b = { v, q }; }); out.push(b ? Object.assign({ d, s: b.v.s }, b.q) : { d, no: 1 }); }); return out; }
  function sum(R, x) {
    const L = R.filter(r => !r.no), g = L.map(r => gain(r, x)), n = g.length; if (!n) return { n: 0, m: 0, tot: 0, t: 0, hit: 0, streak: 0, dd: 0, less: 0 };
    const tot = g.reduce((a, b) => a + b, 0), m = tot / n, sd = Math.sqrt(g.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)); let st = 0, streak = 0, cum = 0, pk = 0, dd = 0;
    g.forEach(v => { st = v < 0 ? st + 1 : 0; streak = Math.max(streak, st); cum += v; pk = Math.max(pk, cum); dd = Math.max(dd, pk - cum); });
    return { n, m, tot, t: sd ? m / (sd / Math.sqrt(n)) : 0, hit: L.filter(r => r.top >= 10).length, streak, dd, less: tot - g.slice().sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0) };
  }
  const BASE = { jump: 50, from: "13:00", lo: 0.5, hi: MAXP, trend: 0, ix: "" };
  let st = null;
  function study() {
    const sig = Object.keys(D).length; if (st && st.sig === sig) return st;
    let best = null, tried = 0; const old = R => R.filter(r => r.d < SPLIT), nw = R => R.filter(r => r.d >= SPLIT);
    for (const jump of [30, 50, 100]) for (const from of ["13:00", "13:45", "14:30"]) for (const [lo, hi] of [[0.5, MAXP], [0.5, 2], [2, 5], [5, MAXP]]) for (const trend of [0, 0.15]) for (const ix of ["", "NIFTY"]) { const P = { jump, from, lo, hi, trend, ix }, R = days(P); for (const x of [10, "half"]) { tried++; const z = sum(old(R), x); if (z.n >= 40 && (!best || z.t > best.old.t)) best = { P, x, old: z, R }; } }
    if (best) { best.nw = sum(nw(best.R), best.x); best.ok = best.old.m <= 0 ? "none" : best.nw.n < 20 ? "few" : best.nw.m <= 0 ? "no" : best.nw.t >= 2 && best.nw.less > 0 ? "yes" : "weak"; }
    return st = { sig, base: days(BASE), best, tried, old, nw };
  }
  function tile(rd) { if (rd || !F.native()) return ""; if (S.busy === "g") return "<span>Running…</span><small>keep the app open</small>"; return `<span>${have || S.gzDone ? (S.gzDone ? "5 years" : have + " days so far") : "Not run yet"}</span><small>after 13:00 · below ₹10 · 10×</small>`; }
  function page() {
    if (!loaded && !loading && S.busy !== "g") { loading = load().catch(() => { loaded = true; }).then(() => { F.redraw(); }); }
    if (!loaded && S.busy !== "g") return K.CSS + '<div class="fBox"><div class="fHead">⚡ Gamma Hero Zero</div><div class="fSub">Reading the saved days…</div></div>';
    const n = Object.values(D).filter(v => v && v.C).length, none = Object.values(D).filter(v => v && v.none).length, dm = d => d.split("-").reverse().join("-"), hd = K.CSS + `<div class="fBox"><div class="fHead">⚡ Gamma Hero Zero <small>NIFTY · BANKNIFTY</small></div>${K.barD(false, true)}`; if (n < 30) return hd + "</div>";
    const T = study(), xn = x => x === "half" ? "Half at 10×, half till 15:20" : x === "hold" ? "Till 15:20" : x + "×", all = T.base.map(r => r.d);
    const tb = rows => `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Calls</th><th>10×</th><th>₹ / call</th><th>₹ total</th><th>t</th></tr></thead><tbody>${rows.map(([a, z]) => `<tr><td class="btN">${a}</td><td>${z.n}</td><td>${z.hit}</td><td class="${cls(z.m)}">${inr(z.m)}</td><td class="${cls(z.tot)}">${inr(z.tot)}</td><td>${z.t.toFixed(1)}</td></tr>`).join("")}</tbody></table></div>`;
    const V = { yes: "✅ Held in 2025-26", weak: "⚠️ Profit in 2025-26, but it can be luck", no: "❌ Failed in 2025-26", few: "⚠️ Too few calls in 2025-26", none: "❌ No rule made a profit before 2025" };
    const B = T.best, Z = sum(T.base, 10), yrs = [...new Set(all.map(d => d.slice(0, 4)))], bands = [[0.5, 2], [2, 5], [5, MAXP]], tops = T.base.filter(r => !r.no).sort((a, b) => b.top - a.top).slice(0, 10);
    const info = [["Expiry days", all.length], ["Days without a call", T.base.filter(r => r.no).length], ["Longest run of losses", Z.streak + " calls"], ["Biggest fall", inr(Z.dd)], ["Total without the 2 best calls", inr(Z.less)]];
    const worse = T.base.filter(r => !r.no).map(r => { const e = r.e * 1.05; return Object.assign({}, r, { e, top: r.top / 1.05 }); });
    return hd + `<div class="fSub">${dm(all[0])} → ${dm(all[all.length - 1])}</div>${S.gzDone ? "" : '<div class="fWarn">⏳ Not all expiry days yet - no verdict</div>'}
      <div class="fSub">Your rule · first call of the day · ₹10,000</div>${[["Alert", "+50 % in 15 min"], ["Time", "after 13:00"], ["Premium", "below ₹10"], ["SL", "none"]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      ${tb([["Sell at 10×", Z], [xn("half"), sum(T.base, "half")], ["Sell at 5×", sum(T.base, 5)], ["Sell at 3×", sum(T.base, 3)], [xn("hold"), sum(T.base, "hold")], ["10×, bought 5 % dearer", sum(worse, 10)]])}
      ${info.map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
      <div class="fSub">Sell at 10× · year by year</div>${tb(yrs.map(y => [y, sum(T.base.filter(r => r.d.slice(0, 4) === y), 10)]))}
      <div class="fSub">Sell at 10× · index and premium</div>${tb(IX.map(i => [i[0], sum(T.base.filter(r => r.s === i[0]), 10)]).concat(bands.map(([a, b]) => [a < 1 ? "below ₹2" : `₹${a} – ${b}`, sum(T.base.filter(r => !r.no && r.e >= a && r.e < b), 10)])))}
      ${S.gzDone && B ? `<div class="fSub">Best rule of ${T.tried} · chosen before 2025</div>${[["Alert", `+${B.P.jump} % in 15 min`], ["Time", "after " + B.P.from], ["Premium", B.P.lo < 1 ? "below ₹" + B.P.hi : `₹${B.P.lo} – ${B.P.hi}`], ["Index moving that way", B.P.trend ? "≥ " + B.P.trend + " % in 15 min" : "not asked"], ["Index", B.P.ix || "all"], ["Sell", xn(B.x)]].map(x => `<div class="btR"><span>${x[0]}</span><b>${x[1]}</b></div>`).join("")}
        <div class="${B.ok === "yes" ? "fSub" : "fWarn"}">${V[B.ok]}</div>${tb([["Before 2025", B.old], ["2025-26", B.nw]])}` : ""}
      <div class="fSub">Biggest calls</div><div class="fChainWrap"><table class="fChain lStat"><thead><tr><th></th><th>Bought</th><th>₹</th><th>Highest</th></tr></thead><tbody>${tops.map(r => `<tr><td class="btN">${dm(r.d)}<br><small>${esc(r.s)} ${r.strike} ${r.type}</small></td><td>${tm(r.m)}</td><td>${r.e.toFixed(2)}</td><td>${r.top.toFixed(1)}×</td></tr>`).join("")}</tbody></table></div>
      <small>After charges. Not checked: bid–ask, whole lots. NOT FOUND: ${none} day(s) without data of an expiring contract; strikes further than 10 from the money.</small></div>`;
  }
  (async () => { await null; try { if (F.native()) { S.gzDone = !!(await dbGet("gzdone")); have = (await dbKeys("gz|")).filter(k => IX.some(x => k.endsWith("|" + x[0]))).length; if (have) F.redraw(); } } catch (e) {} })();
  window.mzGamma = { run, tile, page, _test: { D, plan, dies, one, prep, first, follow, setLoaded: v => { loaded = v; }, days, sum, study, money, gain, BASE, tm, mi, M0, NM, reset: () => { st = null; } } };
})();
