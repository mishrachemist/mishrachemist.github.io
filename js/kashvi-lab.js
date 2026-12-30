"use strict";
/* 🧠 Kashvi's strategy team for Nifty options (30-Dec-2026, user). Four workers, only one of them is an AI:
   1. Market Reader  - this code: what kind of day it was (trend, sideways, quiet, wild), India VIX, OI walls, PCR, best and worst sector. A diary, one entry a day.
   2. Strategy Maker - the free AI: gets the study of the OLDER two thirds of the days and may only answer with rules out of the list FE below. Its own numbers are never used.
   3. Tester         - this code: plays the rule on the real premiums of "🧱 OI data" (one year, 5-minute steps), bought 1 % dearer, all charges, SL looked at first.
   4. Judge          - this code: fixed limits (judge()), harder with every idea tried, because one of many ideas always looks good by luck.
   What passes goes into its own paper account: it is played only on days that were not there when it was made. No order is sent, no rule of the app is changed, no call comes from here. */
(function () {
  const BT = window.mzFnoBt, K = BT && BT.kit; if (!K) return; const { F, dbGet, dbKeys, add, day, hm, esc } = K, NB = 75, NM = 375, LOT = 65, KEY = "kvLab1", WEEK = 6, CASH = 200000, STEP = 50;
  const at = h => Math.floor((+h.slice(0, 2) * 60 + +h.slice(3, 5) - 555) / 5) - 1, END = at("15:15"), clock = s => { const m = 560 + 5 * s; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };      // step s is over at clock(s)
  const load = () => { let x = null; try { x = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {} return Object.assign({ ideas: [], diary: [], tried: 0 }, x || {}); }, save = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); return true; } catch (e) { return false; } };
  const dm = d => d.split("-").reverse().join("-"), rs = v => (v < 0 ? "−₹" : "₹") + Math.abs(Math.round(v)).toLocaleString("en-IN"), p1 = v => (Math.round(v * 10) / 10) + " %", avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const owner = () => { try { return !!account && accountRole(account) === "owner"; } catch (e) { return false; } };

  /* ---------- the days, from the data on the phone ---------- */
  let DAYS = null, sig = "", busy = "", msg = "";
  function build(weeks, C) {
    const T = new Map(); for (let i = 0; i < C.t.length; i++) { const d = day(C.t[i]); let g = T.get(d); if (!g) T.set(d, g = { d, h: -1e9, l: 1e9, c: 0, n: 0 }); g.h = Math.max(g.h, C.h[i]); g.l = Math.min(g.l, C.l[i]); g.c = C.c[i]; g.n++; }
    const B = [...T.values()].filter(x => x.n >= 20), ix = new Map(B.map((x, i) => [x.d, i])), out = [];
    weeks.forEach(w => { if (!w.k) return; const by = new Map(); w.k.forEach((k, i) => { const d = k.slice(0, 10); let g = by.get(d); if (!g) by.set(d, g = new Map()); g.set(k.slice(10), i); });
      w.days.forEach((d, di) => { const i = ix.get(d), m = by.get(d); if (i == null || i < 11 || !m) return; const c = [], h = [], l = []; let last = 0; for (let s = 0; s < NB; s++) { let a = 0, x = 0, y = 1e9; for (let q = s * 5; q < s * 5 + 5; q++) { const v = w.spot[di * NM + q]; if (v > 0) { a = v; x = Math.max(x, v); y = Math.min(y, v); } } last = a || last; c.push(last); h.push(x || last); l.push(y < 1e9 ? y : last); }
        if (!c[0] || c.filter((v, s) => w.spot[di * NM + s * 5 + 4] > 0).length < 60) return; const P = B[i - 1], hi = [], lo = []; h.forEach((v, s) => { hi.push(Math.max(v, s ? hi[s - 1] : v)); lo.push(Math.min(l[s], s ? lo[s - 1] : l[s])); });
        const o = w.spot[di * NM] || c[0]; let e = P.c; const em = c.map(v => (e += (v - e) * 2 / 21)); out.push({ d, x: w.x, dte: w.days.length - 1 - di, w, m, c, h, l, hi, lo, em, o, pc: P.c, pc2: B[i - 2].c, pdh: P.h, pdl: P.l, adr: avg(B.slice(i - 10, i).map(z => z.h - z.l)), ch: {} }); }); });
    return out.sort((a, b) => a.d < b.d ? -1 : 1);
  }
  async function days() {
    const L = (await dbKeys("oi|")).sort(), s = L.join(); if (DAYS && s === sig) return DAYS; const c = await dbGet("noic").catch(() => null), W = []; for (const k of L) W.push(await dbGet(k)); if (!c || !W.some(w => w && w.k)) throw new Error("No data yet: first 📒 Log → 🧱 OI data → ▶ Collect"); DAYS = build(W, c); sig = s; if (DAYS.length < 60) throw new Error("Only " + DAYS.length + " days of data: press ▶ Collect in 🧱 OI data once more"); return DAYS;
  }
  const atm = (D, s) => Math.round(D.c[s] / STEP) * STEP, pr = (D, t, k, s, f) => { const i = D.m.get(t + k); return i == null ? 0 : D.w.p[(i * NB + s) * 4 + f] / (f === 3 ? 100 : 20); }, oi = (D, t, k, s) => { const i = D.m.get(t + k); return i == null ? 0 : D.w.oi[i * NB + s]; };
  function chain(D, s) { if (D.ch[s]) return D.ch[s]; const a = atm(D, s), L = []; for (let n = -10; n <= 10; n++) { const k = a + n * STEP; L.push({ k, C: oi(D, "C", k, s), P: oi(D, "P", k, s) }); } return D.ch[s] = L; }
  const wall = (D, s, y) => { const c = D.c[s], L = chain(D, s).filter(r => (y > 0 ? r.k >= c : r.k <= c) && r[y > 0 ? "C" : "P"] > 0); return L.length < 5 ? null : L.reduce((a, b) => b[y > 0 ? "C" : "P"] > a[y > 0 ? "C" : "P"] ? b : a).k; };
  function pcr(D, s, s0) { const L = chain(D, s).filter(r => r.C > 0 && r.P > 0); if (L.length < 8) return null; if (s0 == null) return L.reduce((a, r) => a + r.P, 0) / L.reduce((a, r) => a + r.C, 0); const M = L.filter(r => oi(D, "C", r.k, s0) > 0 && oi(D, "P", r.k, s0) > 0); if (M.length < 8) return null; const q = (z, t) => M.reduce((a, r) => a + oi(D, t, r.k, z), 0); return (q(s, "P") / q(s, "C")) / (q(s0, "P") / q(s0, "C")); }
  const ivOf = (D, s) => { const k = atm(D, s), a = pr(D, "C", k, s, 3), b = pr(D, "P", k, s, 3); return a > 0 && b > 0 ? (a + b) / 2 : null; };
  const wchg = (D, s, y) => { const k = wall(D, s, y); if (k == null || s < 6) return null; const t = y > 0 ? "C" : "P", a = oi(D, t, k, s - 6); return a > 0 ? (oi(D, t, k, s) / a - 1) * 100 : null; };
  // the kind of market up to step s, only from what is known then
  function kind(D, s) { const R = D.hi[s] - D.lo[s], r = R / D.adr, pos = R ? (D.c[s] - D.lo[s]) / R : .5; return r >= 1.2 ? "wild" : r < .45 ? "quiet" : Math.abs(D.c[s] - D.o) >= .6 * R && (pos >= .75 || pos <= .25) ? "trend" : "sideways"; }
  const KINDS = ["trend", "sideways", "quiet", "wild"];
  // the only words a rule may use. y = 1 for a CE, -1 for a PE: every value is mirrored, so "more than 0" is always "in favour of the option bought". [lowest, highest, value, meaning]
  const FE = {
    move: [-3, 3, (D, s, y) => y * (D.c[s] / D.pc - 1) * 100, "Nifty since yesterday's close, %"], day_move: [-3, 3, (D, s, y) => y * (D.c[s] / D.o - 1) * 100, "Nifty since today's open, %"], last30: [-1.5, 1.5, (D, s, y) => s < 6 ? null : y * (D.c[s] / D.c[s - 6] - 1) * 100, "Nifty in the last 30 minutes, %"],
    position: [0, 100, (D, s, y) => { const R = D.hi[s] - D.lo[s], p = R ? (D.c[s] - D.lo[s]) / R * 100 : 50; return y > 0 ? p : 100 - p; }, "place in today's range, 100 = at the end in favour"], range: [0, 250, (D, s) => (D.hi[s] - D.lo[s]) / D.adr * 100, "today's range in % of the usual one"],
    beyond_yday: [-3, 3, (D, s, y) => y > 0 ? (D.c[s] / D.pdh - 1) * 100 : (D.pdl / D.c[s] - 1) * 100, "beyond yesterday's high (CE) / low (PE), %; below 0 = not reached"], gap: [-2, 2, (D, s, y) => y * (D.o / D.pc - 1) * 100, "today's gap, %"], yday: [-3, 3, (D, s, y) => y * (D.pc / D.pc2 - 1) * 100, "yesterday's change, %"], trend_line: [-1.5, 1.5, (D, s, y) => y * (D.c[s] / D.em[s] - 1) * 100, "distance from the 20-step average, %"],
    wall_far: [0, 3, (D, s, y) => { const k = wall(D, s, y); return k == null ? null : Math.abs(k / D.c[s] - 1) * 100; }, "distance to the biggest OI ahead (call OI above for CE, put OI below for PE), %"], wall_change: [-60, 200, (D, s, y) => wchg(D, s, y), "change of that OI in 30 minutes, %: below 0 = the writers leave"], back_change: [-60, 200, (D, s, y) => wchg(D, s, -y), "change of the biggest OI behind in 30 minutes, %"],
    pcr: [.2, 4, (D, s, y) => { const v = pcr(D, s); return v == null ? null : y > 0 ? v : 1 / v; }, "put OI / call OI (PE: call / put)"], pcr_change: [-50, 100, (D, s, y) => { const v = s < 12 ? null : pcr(D, s, s - 12); return v == null ? null : ((y > 0 ? v : 1 / v) - 1) * 100; }, "change of that ratio in 60 minutes, %"], iv: [5, 60, (D, s) => ivOf(D, s), "IV at the money, %"], iv_change: [-50, 100, (D, s) => { const a = ivOf(D, 3), b = ivOf(D, s); return a && b ? (b / a - 1) * 100 : null; }, "change of the IV since 09:35, %"], days_left: [0, 5, D => D.dte, "sessions left till the expiry, 0 = expiry day"]
  };
  // null = not a rule this team knows
  function clean(x) {
    try { const T = v => /^([01]?\d):([0-5]\d)$/.test(v) ? v.padStart(5, "0") : null, n = (v, a, b) => typeof v === "number" && isFinite(v) && v >= a && v <= b, from = T(String(x.from)), to = T(String(x.to)); if (!from || !to || from < "09:45" || to > "14:30" || from > to || !["CE", "PE", "BOTH"].includes(x.side) || !Number.isInteger(x.strike) || !n(x.strike, -2, 3) || !n(x.sl, 10, 50) || !(x.target === 0 || n(x.target, 1, 5))) return null;
      const w = (x.when || []).map(c => FE[c.f] && [">=", "<="].includes(c.op) && n(c.v, FE[c.f][0], FE[c.f][1]) ? { f: c.f, op: c.op, v: c.v } : null); if (!Array.isArray(x.when) || !w.length || w.length > 5 || w.includes(null)) return null; const kd = x.market == null ? KINDS.slice() : [].concat(x.market); if (!kd.length || kd.some(k => !KINDS.includes(k))) return null;
      return { name: String(x.name || "Idea").replace(/[<>]/g, "").slice(0, 60), why: String(x.why || "").replace(/[<>]/g, "").slice(0, 240), side: x.side, market: KINDS.filter(k => kd.includes(k)), from, to, when: w, strike: x.strike, sl: x.sl, target: x.target }; } catch (e) { return null; }
  }
  const same = r => JSON.stringify([r.side, r.market, r.from, r.to, r.when.map(c => c.f + c.op + c.v).sort(), r.strike, r.sl, r.target]);

  /* ---------- 3. Tester ---------- */
  function signal(D, r) { const Y = r.side === "BOTH" ? [1, -1] : [r.side === "CE" ? 1 : -1]; for (let s = at(r.from); s <= at(r.to); s++) { if (!r.market.includes(kind(D, s))) continue; for (const y of Y) if (r.when.every(c => { const v = FE[c.f][2](D, s, y); return v != null && isFinite(v) && (c.op === ">=" ? v >= c.v : v <= c.v); })) return { s, y }; } return null; }
  function trade(D, g, r, dear) {
    const t = g.y > 0 ? "C" : "P", k = atm(D, g.s) + g.y * r.strike * STEP, c0 = pr(D, t, k, g.s, 2); if (!(c0 >= 5)) return null; const e = c0 * (1 + dear / 100), S = e * (1 - r.sl / 100), T = r.target ? e + r.target * (e - S) : 1e9; let last = c0, o = null, why = "15:15", n = 0;
    for (let s = g.s + 1; s <= END; s++) { const h = pr(D, t, k, s, 0), l = pr(D, t, k, s, 1), c = pr(D, t, k, s, 2); if (!(l > 0)) { n++; continue; } if (l <= S) { o = Math.min(S, h); why = "SL"; break; } if (h >= T) { o = T; why = "TARGET"; break; } last = c; }
    if (o == null && n > 6) return null; o = o == null ? last : o; const net = (o - e) * LOT - F.optCost(e, o, LOT); return { d: D.d, h: clock(g.s), y: t + "E", k, e, o, why, net, r: net / (e * LOT) };
  }
  const play = (L, r, dear) => { let gone = 0; const A = []; L.forEach(D => { const g = signal(D, r); if (!g) return; const t = trade(D, g, r, dear == null ? 1 : dear); t ? A.push(t) : gone++; }); A.gone = gone; return A; };
  function sum(A) { const n = A.length, x = A.map(t => t.r), m = avg(x), sd = n > 2 ? Math.sqrt(x.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1)) : 0; let c = 0, top = 0, fall = 0; A.forEach(t => { c += t.net; top = Math.max(top, c); fall = Math.max(fall, top - c); }); return { n, tot: c, avg: n ? c / n : 0, win: n ? A.filter(t => t.net > 0).length / n * 100 : 0, t: sd > 0 ? m / (sd / Math.sqrt(n)) : 0, fall, r: m * 100 }; }
  const cut = L => { const i = Math.floor(L.length * 2 / 3); return [L.slice(0, i), L.slice(i)]; };

  /* ---------- 4. Judge: N = how many ideas have been tried in all ---------- */
  const need = N => Math.max(1.6, Math.sqrt(2 * Math.log(Math.max(1, N))));
  function judge(r, L, N) {
    const [o, w] = cut(L), a = play(o, r), b = play(w, r), A = a.concat(b), sa = sum(a), sb = sum(b), s = sum(A), d2 = sum(play(L, r, 2)), top = A.map(t => t.net).sort((x, y) => y - x).slice(0, 2).reduce((x, y) => x + y, 0), no = [], q = (bad, en, hi) => { if (bad) no.push([en, hi]); };
    q(sa.n < 20, `too few trades in the older days (${sa.n}, 20 needed)`, `पुराने दिनों में ट्रेड कम हैं (${sa.n}, 20 चाहिए)`); q(sa.n >= 20 && sa.tot <= 0, `loss in the older days (${rs(sa.tot)})`, `पुराने दिनों में ही घाटा (${rs(sa.tot)})`);
    if (!no.length) { q(sb.n < 8, `too few trades in the new days (${sb.n}, 8 needed)`, `नए दिनों में ट्रेड कम हैं (${sb.n}, 8 चाहिए)`); q(sb.n >= 8 && sb.tot <= 0, `loss in the new days (${rs(sb.tot)})`, `नए दिनों में घाटा (${rs(sb.tot)})`); q(s.tot - top <= 0, "without its best 2 trades nothing is left", "सबसे अच्छे 2 ट्रेड हटाने पर कुछ नहीं बचता"); q(d2.tot <= 0, "a loss when bought 2 % dearer", "2 % महँगा मिलने पर घाटा"); q(s.t < need(N), `can be luck (strength ${s.t.toFixed(1)}, ${need(N).toFixed(1)} needed after ${N} ideas)`, `किस्मत हो सकती है (मज़बूती ${s.t.toFixed(1)}, ${N} आइडिया के बाद ${need(N).toFixed(1)} चाहिए)`); }
    return { ok: !no.length, no, old: sa, now: sb, all: s, d2: d2.tot, gone: a.gone + b.gone };
  }

  /* ---------- 2. Strategy Maker ---------- */
  function study(L) {      // only the older days are ever shown to the AI
    const O = cut(L)[0], out = [`${O.length} sessions, ${dm(O[0].d)} to ${dm(O[O.length - 1].d)}. "Goes on" = Nifty from that time to 15:15 in the direction of the day so far.`];
    ["10:30", "12:00", "13:30"].forEach(h => { const s = at(h); KINDS.forEach(k => { const Q = O.filter(D => kind(D, s) === k), go = D => (D.c[s] >= D.o ? 1 : -1) * (D.c[END] / D.c[s] - 1) * 100; if (Q.length >= 8) out.push(`${h} ${k}: ${Q.length} days, goes on ${avg(Q.map(go)).toFixed(3)} %, in ${Math.round(Q.filter(D => go(D) > 0).length / Q.length * 100)} % of them`); });
      [["leave", v => v < -3], ["come in", v => v > 10]].forEach(([n, f]) => { const Q = O.map(D => { const y = D.c[s] >= D.o ? 1 : -1, v = wchg(D, s, y); return v != null && f(v) ? y * (D.c[END] / D.c[s] - 1) * 100 : null; }).filter(v => v != null); if (Q.length >= 8) out.push(`${h} the writers at the OI wall ahead ${n}: ${Q.length} days, goes on ${avg(Q).toFixed(3)} %`); }); });
    KINDS.forEach(k => [["with the day", ">=", .05], ["against the day", "<=", -.05]].forEach(([n, op, v]) => { const x = sum(play(O, { side: "BOTH", market: [k], from: "10:30", to: "13:30", when: [{ f: "day_move", op, v }], strike: 0, sl: 25, target: 2 })); if (x.n >= 8) out.push(`Option bought ${n} in a ${k} market (SL 25 %, 1:2): ${x.n} trades, ${x.r.toFixed(1)} % of the premium each after charges`); })); return out.join("\n");
  }
  const prompt = (L, X, n) => `You are the Strategy Maker of a research team for NIFTY 50 weekly options (option BUYING only, one trade a day, closed by 15:15). Do not use any tool. Answer with a JSON array of exactly ${n} different ideas and nothing else.
One idea: {"name":"short name","why":"one sentence","side":"BOTH","market":["trend"],"from":"10:00","to":"13:30","when":[{"f":"day_move","op":">=","v":0.3}],"strike":0,"sl":25,"target":2}
side: CE, PE or BOTH (BOTH = the same rule mirrored). market: any of ${KINDS.join(", ")}. from / to: 09:45 to 14:30. when: 1 to 5 conditions, all must be true, op >= or <=. strike: 0 = at the money, 1 to 3 = out, -1 or -2 = in the money. sl: 10 to 50 % of the premium. target: 1 to 5 times the risk, 0 = hold till 15:15.
Conditions (all values are mirrored for a PE, so above 0 is in favour of the option bought):
${Object.keys(FE).map(k => `${k} (${FE[k][0]} to ${FE[k][1]}): ${FE[k][3]}`).join("\n")}
Different kinds of market need different ideas. Prefer few conditions. The rule needs at least 40 trades in ${L.length} days.
STUDY OF THE OLDER DAYS (worked out by the app):
${study(L)}
ALREADY TRIED (do not repeat):
${X.ideas.slice(-14).map(i => `${JSON.stringify({ side: i.r.side, market: i.r.market, from: i.r.from, to: i.r.to, when: i.r.when, strike: i.r.strike, sl: i.r.sl, target: i.r.target })} -> ${i.ok ? "passed" : "failed: " + i.no[0][0]}`).join("\n") || "none"}`;
  function parse(t) { t = String(t || ""); const a = t.indexOf("["), b = t.lastIndexOf("]"); if (a < 0 || b < a) return []; try { const j = JSON.parse(t.slice(a, b + 1)); return Array.isArray(j) ? j : []; } catch (e) { return []; } }
  const left = X => Math.max(0, WEEK - X.ideas.filter(i => i.at > Date.now() - 7 * 864e5).length);
  async function make(say) {
    const X = load(), n = Math.min(3, left(X)); if (!n) throw new Error(`${WEEK} ideas in 7 days is the limit: more ideas = more luck`); if (!window.__kv || !__kv.once) throw new Error("Kashvi is not loaded"); say("Reading the data…"); const L = await days(); await new Promise(r => setTimeout(r, 30)); say("The Strategy Maker is thinking…"); const P = prompt(L, X, n); let R = [], raw = 0;
    for (let k = 0; k < 2 && !R.length; k++) { const J = parse(await __kv.once(P, say)); raw = J.length; const old = new Set(X.ideas.map(i => same(i.r))); J.map(clean).forEach(r => { if (r && R.length < n && !old.has(same(r))) { old.add(same(r)); R.push(r); } }); } if (!R.length) throw new Error(`The AI gave no usable idea (${raw} answered, none by the rules): try again later`);
    const out = []; for (const r of R) { say(`Testing "${r.name}"…`); await new Promise(z => setTimeout(z, 30)); X.tried++; const v = judge(r, L, X.tried), i = Object.assign({ at: Date.now(), r, till: L[L.length - 1].d, N: X.tried, days: L.length }, v); X.ideas.push(i); out.push(i); } while (X.ideas.length > 60) { const z = X.ideas.findIndex(i => !i.ok); X.ideas.splice(z < 0 ? 0 : z, 1); } if (!save(X)) throw new Error("not saved: the phone's storage is full"); return out;
  }
  /* ---------- the separate paper account: only days after the idea was made ---------- */
  function paper(L, X) { return (X || load()).ideas.filter(i => i.ok).map(i => { const T = play(L.filter(D => D.d > i.till), i.r), s = sum(T); return { i, T, s, stop: s.n >= 10 && s.tot <= 0 }; }); }

  /* ---------- 1. Market Reader ---------- */
  async function read() {
    const M = window.mzMkt; if (!M || !M.native()) throw new Error("Only in the Moltrix phone app"); const B = await M.yahoo("^NSEI", "15m", "1mo"), T = new Map(); (B || []).forEach(b => { const d = day(b.t), h = hm(b.t); if (h < "09:15" || h > "15:29" || !(b.c > 0)) return; let g = T.get(d); if (!g) T.set(d, g = { d, o: b.o, h: b.h, l: b.l, n: 0 }); g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.n++; });
    const now = Date.now() / 1000, today = day(now), A = [...T.values()].filter(x => x.n >= 20 && (x.d < today || hm(now) >= "15:30" && x.n >= 25)); if (A.length < 12) throw new Error("Nifty's candles NOT FOUND"); const i = A.length - 1, z = A[i], P = A[i - 1], adr = avg(A.slice(i - 10, i).map(x => x.h - x.l)), one = { hi: [z.h], lo: [z.l], adr, c: [z.c], o: z.o };
    const e = { d: z.d, k: kind(one, 0), ch: (z.c / P.c - 1) * 100, r: (z.h - z.l) / adr * 100, pos: z.h > z.l ? (z.c - z.l) / (z.h - z.l) * 100 : 50, c: z.c, vix: null, up: null, dn: null, cw: null, pw: null, pcr: null };
    if (z.d === today) {      // VIX, sectors and OI are today's values only
      try { const j = await M.nse("/api/allIndices"), D = j && j.data || [], N = x => { const v = parseFloat(String(x).replace(/,/g, "")); return isFinite(v) ? v : null; }, nm = x => String(x.index || x.indexSymbol || ""), v = D.find(x => /INDIA VIX/i.test(nm(x))); if (v) e.vix = N(v.last); const S = D.filter(x => /^NIFTY (BANK|IT|AUTO|PHARMA|FMCG|METAL|REALTY|MEDIA|ENERGY|PSU BANK|INFRA|PRIVATE BANK|OIL & GAS|OIL AND GAS|HEALTHCARE|HEALTHCARE INDEX|CONSUMER DURABLES)$/i.test(nm(x)) && N(x.percentChange) != null).map(x => [nm(x).replace(/^NIFTY /i, ""), N(x.percentChange)]).sort((a, b) => b[1] - a[1]); if (S.length > 3) { e.up = S[0]; e.dn = S[S.length - 1]; } } catch (x) {}
      try { const f = mzFno._test, x = (f.expKept("NIFTY") || {}).l.find(y => f.expISO(y) > today), q = f.parseChain(await M.nse(`/api/option-chain-v3?type=Indices&symbol=NIFTY&expiry=${encodeURIComponent(x)}`), x), R = q.rows.map(y => ({ k: y.k, C: y.ce && y.ce.openInterest || 0, P: y.pe && y.pe.openInterest || 0 })), a = R.filter(y => y.k >= z.c && y.C > 0), b = R.filter(y => y.k <= z.c && y.P > 0); if (a.length > 4 && b.length > 4) { e.cw = a.reduce((m, y) => y.C > m.C ? y : m).k; e.pw = b.reduce((m, y) => y.P > m.P ? y : m).k; e.pcr = R.reduce((m, y) => m + y.P, 0) / R.reduce((m, y) => m + y.C, 0); } } catch (x) {} }
    const X = load(), w = X.diary.findIndex(y => y.d === e.d); if (w >= 0) { if (z.d === today || X.diary[w].vix == null) X.diary[w] = e; } else X.diary.push(e); X.diary.sort((a, b) => a.d < b.d ? -1 : 1); X.diary = X.diary.slice(-90); save(X); return e;
  }

  /* ---------- words ---------- */
  const KN = { trend: ["Trend", "ट्रेंड"], sideways: ["Sideways", "साइडवेज़"], quiet: ["Quiet", "शांत"], wild: ["Wild swings", "तेज़ उतार-चढ़ाव"] }, nf = v => v == null ? "NOT FOUND" : v;
  const dLine = (e, h) => h ? `${dm(e.d)}: ${KN[e.k][1]}। Nifty ${e.c.toFixed(2)} (${e.ch.toFixed(2)} %), रेंज आम दिन की ${Math.round(e.r)} %। VIX ${nf(e.vix)}। Call की दीवार ${nf(e.cw)}, Put की दीवार ${nf(e.pw)}, PCR ${e.pcr == null ? "NOT FOUND" : e.pcr.toFixed(2)}। सबसे तेज़ ${e.up ? e.up[0] + " " + e.up[1] + " %" : "NOT FOUND"}, सबसे कमज़ोर ${e.dn ? e.dn[0] + " " + e.dn[1] + " %" : "NOT FOUND"}।`
    : `${dm(e.d)}: ${KN[e.k][0]}. Nifty ${e.c.toFixed(2)} (${e.ch.toFixed(2)} %), range ${Math.round(e.r)} % of a usual day. VIX ${nf(e.vix)}. Call wall ${nf(e.cw)}, put wall ${nf(e.pw)}, PCR ${e.pcr == null ? "NOT FOUND" : e.pcr.toFixed(2)}. Best ${e.up ? e.up[0] + " " + e.up[1] + " %" : "NOT FOUND"}, worst ${e.dn ? e.dn[0] + " " + e.dn[1] + " %" : "NOT FOUND"}.`;
  const rule = r => `${r.side === "BOTH" ? "CE / PE" : r.side}, ${r.market.length === 4 ? "any market" : r.market.map(k => KN[k][0]).join(" / ")}, ${r.from}-${r.to}: ${r.when.map(c => `${c.f} ${c.op} ${c.v}`).join(", ")}. Strike ${r.strike === 0 ? "ATM" : r.strike > 0 ? "OTM " + r.strike : "ITM " + -r.strike}, SL ${r.sl} %, ${r.target ? "target 1:" + r.target : "till 15:15"}`;
  const iLine = (i, h) => `${i.ok ? "✅" : "❌"} ${i.r.name}\n${rule(i.r)}\n` + (h ? `पुराने दिन: ${i.old.n} ट्रेड, ${rs(i.old.tot)}। नए दिन: ${i.now.n} ट्रेड, ${rs(i.now.tot)} (1 लॉट, खर्च काटकर)।\n${i.ok ? "पास: अब सिर्फ़ पेपर पर।" : "फ़ेल: " + i.no.map(x => x[1]).join("; ")}` : `Older days: ${i.old.n} trades, ${rs(i.old.tot)}. New days: ${i.now.n} trades, ${rs(i.now.tot)} (1 lot, after charges).\n${i.ok ? "Passed: paper only from now on." : "Failed: " + i.no.map(x => x[0]).join("; ")}`);
  const head = (L, h) => { const n = L.length, o = L.filter(i => i.ok).length; return h ? `${n} आइडिया परखे: ${n - o} फ़ेल, ${o} पेपर पर भेजे।` : `${n} idea(s) tested: ${n - o} failed, ${o} sent to paper.`; };

  /* ---------- the page in the F&O Log and Kashvi's chat ---------- */
  let PP = null, asked = false;
  async function job(name, fn) { if (busy) return; if (!owner()) { msg = "⚠️ Only for the owner"; F.redraw(); return; } busy = name; const say = t => { msg = t; const e = document.getElementById("kvLabMsg"); if (e) e.textContent = t; }; say("…"); F.redraw(); try { msg = await fn(say) || ""; } catch (e) { msg = "⚠️ " + String(e && e.message || e).slice(0, 240); } finally { busy = ""; F.redraw(); } }
  const refresh = async () => { PP = paper(await days()); };
  const act = a => a === "dhlabnew" ? job("new", async say => { const L = await make(say); await refresh(); return head(L, false); }) : a === "dhlabday" ? job("day", async () => { const e = await read(); return "Diary: " + dm(e.d) + " ✓"; }) : a === "dhlabpap" ? job("pap", async say => { say("Reading the data…"); await refresh(); return "Paper is up to date"; }) : null;
  function page() {
    const X = load(), b = (a, t, off) => `<button type="button" data-act="${a}" class="scrGo" ${busy || off ? "disabled" : ""}>${t}</button>`, E = X.diary[X.diary.length - 1]; if (!PP && !asked && X.ideas.some(i => i.ok)) { asked = true; refresh().then(() => F.redraw()).catch(() => {}); }
    const P = PP || [], tot = P.reduce((a, x) => a + x.s.tot, 0), S = "white-space:pre-line;padding:7px 0;border-top:1px dashed rgba(148,163,184,.25);font-size:12.5px;line-height:1.5";
    return K.CSS + `<div class="fBox"><div class="fHead">🧠 Strategy team <small>Nifty 50 · paper only</small></div><div class="fBar" style="flex-wrap:wrap">${b("dhlabnew", "💡 New ideas", !left(X))}${b("dhlabday", "📖 Read the day")}${b("dhlabpap", "🔄 Paper")}</div><div class="fBar"><span class="fStatus" id="kvLabMsg">${esc(msg || `Ideas left this week: ${left(X)}`)}</span></div></div>
      <div class="fBox"><div class="fHead">📖 Market diary</div>${E ? X.diary.slice(-5).reverse().map(e => `<div style="${S}">${esc(dLine(e, false))}</div>`).join("") : `<div class="fStatus">Nothing yet</div>`}</div>
      <div class="fBox"><div class="fHead">🧪 Ideas <small>${X.tried} tried · ${X.ideas.filter(i => i.ok).length} passed</small></div>${X.ideas.length ? X.ideas.slice(-12).reverse().map(i => `<div style="${S}">${esc(iLine(i, false))}</div>`).join("") : `<div class="fStatus">Nothing yet</div>`}</div>
      <div class="fBox"><div class="fHead">🤖 Paper account <small>${rs(CASH + tot)}</small></div>${P.length ? P.map(x => `<div style="${S}">${esc(`${x.i.r.name}: ${x.s.n} trades since ${dm(x.i.till)}, ${rs(x.s.tot)}${x.stop ? " · STOPPED" : ""}\n` + x.T.slice(-5).reverse().map(t => `${dm(t.d)} ${t.h} ${t.k} ${t.y} ${t.e.toFixed(2)} → ${t.o.toFixed(2)} ${t.why} ${rs(t.net)}`).join("\n"))}</div>`).join("") : `<div class="fStatus">No idea has passed yet</div>`}</div>`;
  }
  const tile = () => { const X = load(); return busy ? "<span>Working…</span><small>keep the app open</small>" : `<span>${X.tried} idea${X.tried === 1 ? "" : "s"}</span><small>${X.ideas.filter(i => i.ok).length} passed · Nifty 50</small>`; };
  const RE = /strateg(?:y|ies)\s*team|(?:nayi|naya|naye|new|नई|नयी)\s+(?:strateg|स्ट्र[ैे]ट[ेि]?ज)|strateg(?:y|ies)\s+(?:bana|taiy?ar)|(?:make|create)\s+(?:a\s+|new\s+)*strateg|(?:स्ट्र[ैे]ट[ेि]?ज[ीि]|रणनीति)\s*(?:टीम|बना|तैयार)|market\s+diary|market\s+ki\s+(?:chaal|study|diary)|(?:मार्केट|बाज़ार|बाजार)\s+की\s+(?:चाल|स्टडी|डायरी)/i;
  async function chat(q) {      // true = answered here
    if (!RE.test(q)) return false; const k = window.__kv, hi = k.isHi(q) || /\b(?:nay[iae]|bana\w*|taiy?ar|ki|karo|dikha\w*|batao)\b/i.test(q), T = (h, e) => hi ? h : e; if (!owner()) return false; const X = load(), E = X.diary[X.diary.length - 1];
    const v = await k.card([T("🧠 मेरी स्ट्रैटेजी टीम (Nifty 50, सिर्फ़ पेपर)", "🧠 My strategy team (Nifty 50, paper only)"), E ? dLine(E, hi) : T("डायरी अभी खाली है।", "The diary is empty."), T(`अब तक ${X.tried} आइडिया परखे, ${X.ideas.filter(i => i.ok).length} पास। इस हफ़्ते ${left(X)} बाकी।`, `${X.tried} ideas tried, ${X.ideas.filter(i => i.ok).length} passed. ${left(X)} left this week.`)].join("\n\n"), [[T("💡 नए आइडिया", "💡 New ideas"), "new"], [T("📖 आज का दिन पढ़ो", "📖 Read the day"), "day"], [T("❌ बंद", "❌ Close"), "no"]]);
    if (v !== "new" && v !== "day") return true; if (busy) { k.say(T("टीम अभी काम कर रही है।", "The team is still working."), false); return true; } const w = k.say("…", false); busy = v; try { const s = t => { w.textContent = t; msg = t; }, r = v === "day" ? dLine(await read(), hi) : await make(s).then(L => head(L, hi) + "\n\n" + L.map(i => iLine(i, hi)).join("\n\n")); w.remove(); msg = ""; k.say(r, false); } catch (e) { w.remove(); msg = ""; k.say("⚠️ " + String(e && e.message || e).slice(0, 300), false); } finally { busy = ""; } return true;
  }
  // the diary writes itself once after the market, when the app is open
  async function auto() { const n = Date.now() / 1000, d = day(n), w = new Date(d + "T00:00:00Z").getUTCDay(); if (busy || document.hidden || w % 6 === 0 || hm(n) < "15:40" || !owner() || !F.native() || load().diary.some(e => e.d === d) || localStorage.getItem("kvLabDay") === d + Math.floor(n / 3600)) return; localStorage.setItem("kvLabDay", d + Math.floor(n / 3600)); try { await read(); } catch (e) {} }
  if (!/scr-bg/.test(location.pathname)) { setTimeout(auto, 40000); setInterval(auto, 600000); }
  window.kashviLab = { page, tile, act, chat, _test: { build, days, kind, FE, clean, signal, trade, play, sum, cut, judge, need, study, prompt, parse, make, paper, read, load, save, left, same, wall, pcr, wchg, atm, at, END, auto, reset: () => { DAYS = null; sig = ""; PP = null; asked = false; } } };
})();
