"use strict";
/* 📤 Nifty data as one file (26-Dec-2026, user: "how do I send you the 5 years of data on the phone?"): Moltrix_Nifty_5y.zip with one JSON in it - Nifty's 15-minute
   candles, every Nifty call of "📊 Index backtest" and of "⏳ expiry day" with its real premium of every minute. Read from the phone only, nothing is asked from Dhan.
   Second file, Moltrix_Stocks_5y.zip (26-Dec-2026, user: a 1:2 strategy without trailing for the shares too): every share call of the 5-year run with what was known at the call,
   its premium in 5-minute steps, and how it ended on the 1-minute premiums (1:2 with the SL not moved, for four widths of the SL; SL up from 1:1; from 1:2).
   Third file, Moltrix_All_shares.zip (28-Dec-2026, user): every call of the test 🔬 All shares with its real minutes; of a call that the 5-year run has too, also what was known at the call (f).
   No token, no name, no mail address, no paper trades are in it. It goes only where the user sends it (Android's share window). */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit, I = window.mzIxBt && mzIxBt._test, W = window.mzFind && mzFind._test, X = window.mzFnoBt && mzFnoBt._test; if (!K || !I || !W || !X) return; const { F, dbGet, dbKeys } = K, NAME = "Moltrix_Nifty_5y";
  const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }, r2 = v => Math.round(v * 100) / 100;
  const FLD = ["d", "h", "k", "y", "x", "e", "sl", "sc", "th", "iv", "lt", "nf", "o", "l", "z"], row = x => { const o = {}; FLD.forEach(f => { if (x[f] !== undefined) o[f] = x[f]; }); const P = x.P instanceof Uint16Array ? x.P : Uint16Array.from(x.P || []); o.P = b64(new Uint8Array(P.buffer, P.byteOffset, P.byteLength)); return o; };
  async function collect() {
    const B = await W.candles(), G = Object.keys(I.G).sort(), xe = []; if (!B.length) throw new Error("Nifty's candles NOT FOUND on this phone: press ▶ Update first"); if (!G.length) throw new Error('First run "📊 Index backtest"');
    for (const k of (await dbKeys("xe|")).sort()) xe.push(await dbGet(k)); const of = P => ({ days: P.flatMap(p => p.days || []), why: P.map(p => p.why), sig: P.map(p => p.sig), lot: P.map(p => p.lot && p.lot.NIFTY != null ? p.lot.NIFTY : p.lot), rows: P.flatMap(p => p.rows).filter(x => x.s === "NIFTY").map(row) });
    return { v: 1, made: new Date().toISOString(), note: "P = Uint16 little endian, base64: high, low, close of every minute x 1000 / e, last minute = " + X.PMIN + "; 0 = no premium", pmin: X.PMIN, candles: { t: B.map(b => b.t), o: B.map(b => r2(b.o)), h: B.map(b => r2(b.h)), l: B.map(b => r2(b.l)), c: B.map(b => r2(b.c)) }, index: of(G.map(k => I.G[k])), expiry: of(xe) };
  }
  const MUL = [1, 1.25, 1.5, 2], Q3 = window.mzStar3 && mzStar3._test;
  // 5-minute steps from the minute of the call: high, low, close (0 = no premium in them)
  function five(P) { const n = P.length / 3, k = Math.ceil(n / 5), A = new Uint16Array(k * 3); for (let m = 0; m < n; m++) { if (!P[m * 3]) continue; const i = Math.floor(m / 5) * 3; A[i] = Math.max(A[i], P[m * 3]); A[i + 1] = A[i + 1] ? Math.min(A[i + 1], P[m * 3 + 1]) : P[m * 3 + 1]; A[i + 2] = P[m * 3 + 2]; } return A; }
  const end = (x, P, g) => [r2(g.p), g.why === "SL" ? g.k ? "K" + g.k : "S" : g.why === "15:15" ? "Q" : "T", g.m == null ? -1 : g.m, I.gaps(g, P) ? 1 : 0];
  function share(x, P, z) {
    const o = { d: x.d, h: x.h, s: x.s, k: x.k, y: x.y, x: x.x, e: x.e, sl: x.sl, lot: x.lot, f: x.f, r: z ? z.rel : -1, pt: z ? z.pt : null };
    o.o = MUL.map(m => { const q = m === 1 ? x : { e: x.e, sl: F.tick(x.e - (x.e - x.sl) * m) }; return q.sl > 0 ? end(q, P, Q3.play(false, q, P, 1, 2)) : null; }); o.t = [1, 2].map(low => end(x, P, Q3.play(true, x, P, low))); const A = five(P); o.P = b64(new Uint8Array(A.buffer)); return o;
  }
  async function collectS(say) {
    const K7 = (await dbKeys("7p|")).sort(); if (!K7.length) throw new Error("The 5 years of share calls are NOT FOUND on this phone"); say("Reading the calls…"); const O = await Q3.load(), id = x => x.d + x.h + x.s + x.y, M = new Map(O.L.map(x => [id(x), x])), rows = [], days = []; let skip = 0, n = 0;
    for (const k of K7) { const V = await dbGet(k), R = await dbGet("7r|" + k.slice(3)); say(`Part ${++n}/${K7.length}`); if (!V || !R || V.prem.length !== R.rows.length) { skip++; continue; } days.push(...R.days); R.rows.forEach((x, i) => { const P = V.prem[i]; if (!P || !P.length || !x.f || !(x.lot > 0) || !(x.e > x.sl)) { skip++; return; } rows.push(share(x, P, M.get(id(x)))); }); await new Promise(q => setTimeout(q, 0)); }
    return { v: 1, made: new Date().toISOString(), note: "o = 1:2, SL not moved, SL width x " + MUL.join(" / ") + ": [price sold, S = SL, T = target, Q = 15:15, minute, minutes missing]; t = SL up from 1:1, from 1:2 (K1-K3 = level); r = own index with the call 1, neutral 0, against or NOT FOUND -1; P = Uint16 base64, 5-minute high, low, close x 1000 / e", pmin: X.PMIN, days: days.sort(), skip, against: O.ag, noindex: O.nf, rows };
  }
  async function collectA(say) {
    const R = window.mzAll ? mzAll._test.R : {}; if (window.mzAll) await mzAll._test.load(); const L = Object.keys(R).sort(), rows = [], parts = []; if (!L.length) throw new Error("First run 🔬 All shares");
    for (const a of L) { const q = R[a]; say(`Part ${parts.length + 1}/${L.length}`); parts.push([a, q.days, q.d0, q.d1, q.go, q.n, q.miss, q.no, q.ask]); const V = await dbGet("7p|" + a), Q = await dbGet("7r|" + a), key = (d, h, s, y) => d + h + s + y, at = new Map(Q && V && V.prem.length === Q.rows.length ? Q.rows.map((x, i) => [key(x.d, x.h, x.s, x.y), i]) : []), f = new Map(((V && V.calls) || []).map(c => [key(c.d, c.h, c.s, c.sd < 0 ? "PE" : "CE"), c]));
      q.rows.forEach(x => { const k = key(x.d, x.h, x.s, x.y), i = at.get(k), c = f.get(k), P = x.P || (i == null ? null : V.prem[i]), o = Object.assign({}, x, { sv: i == null ? 0 : 1, f: i != null ? Q.rows[i].f : c ? c.f : null, st: c ? c.st : null }); if (P && P.length) { const u = P instanceof Uint16Array ? P : Uint16Array.from(P); o.P = b64(new Uint8Array(u.buffer, u.byteOffset, u.byteLength)); } else o.P = ""; rows.push(o); }); await new Promise(z => setTimeout(z, 0)); }
    return { v: 1, made: new Date().toISOString(), note: "now / all = number of the day in that way; rk = place in its side by strength (over 20 = not in the live 40); o = sold at (null = minutes missing); sv = 1: also a call of the 5-year run; P as in the Nifty file", pmin: X.PMIN, parts, rows };
  }
  async function collectB() {
    if (!window.mzEarly) throw new Error("not loaded"); await mzEarly._test.load(); const R = mzEarly._test.R, o = {}; for (const k of ["N", "S"]) if (R[k]) { const { rows, ...z } = R[k]; o[k] = Object.assign(z, { rows: rows.map(x => { const P = x.P instanceof Uint16Array ? x.P : Uint16Array.from(x.P || []); return Object.assign({}, x, { P: b64(new Uint8Array(P.buffer, P.byteOffset, P.byteLength)) }); }) }); } if (!o.N && !o.S) throw new Error("First run 🕤 Before 10");
    return { v: 1, made: new Date().toISOString(), note: "calls of 09:30 and 09:45 by the live rules; P as in the Nifty file", pmin: X.PMIN, N: o.N || null, S: o.S || null, rows: [].concat(o.N ? o.N.rows : [], o.S ? o.S.rows : []).map(x => x.d) };
  }
  // one file in a zip (deflate)
  const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ c >>> 8; return (c ^ 0xFFFFFFFF) >>> 0; };
  async function zip(name, text) {
    const raw = new TextEncoder().encode(text), z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()), n = new TextEncoder().encode(name), c = crc(raw), d = new Date(), tm = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, dt = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
    const head = (sig, mid, end) => { const L = [[4, sig], ...mid, [2, 20], [2, 0], [2, 8], [2, tm], [2, dt], [4, c], [4, z.length], [4, raw.length], [2, n.length], [2, 0], ...end], b = new DataView(new ArrayBuffer(L.reduce((a, x) => a + x[0], 0))); let p = 0; L.forEach(([s, v]) => { s === 4 ? b.setUint32(p, v, true) : b.setUint16(p, v, true); p += s; }); return new Uint8Array(b.buffer); };
    const A = head(0x04034b50, [], []), C = head(0x02014b50, [[2, 20]], [[2, 0], [2, 0], [2, 0], [4, 0], [4, 0]]), at = A.length + n.length + z.length, E = new DataView(new ArrayBuffer(22)); E.setUint32(0, 0x06054b50, true); E.setUint16(8, 1, true); E.setUint16(10, 1, true); E.setUint32(12, C.length + n.length, true); E.setUint32(16, at, true);
    const parts = [A, n, z, C, n, new Uint8Array(E.buffer)], out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let p = 0; parts.forEach(x => { out.set(x, p); p += x.length; }); return out;
  }
  let msg = "", busy = false;
  async function send(save, sh, all, early) {
    if (busy) return; busy = true; const say = t => { msg = t; F.redraw(); }, nm = early ? "Moltrix_Before_10" : all ? "Moltrix_All_shares" : sh ? "Moltrix_Stocks_5y" : NAME; say("Making the file…");
    try { const D = early ? await collectB() : all ? await collectA(say) : sh ? await collectS(say) : await collect(), z = await zip(nm + ".json", JSON.stringify(D)), m = window.MoltrixApp, s = b64(z); if (save && m && m.saveFile) m.saveFile(nm + ".zip", "application/zip", s); else if (m && m.shareFile) m.shareFile(nm + ".zip", "application/zip", s, nm); else throw new Error("Only in the Moltrix app");
      msg = `${nm}.zip · ${(z.length / 1048576).toFixed(1)} MB · ${sh || all || early ? D.rows.length + " calls" : D.index.rows.length + " calls · " + D.candles.t.length + " candles"}`; }
    catch (e) { msg = "⚠️ " + String(e && e.message || e); } finally { busy = false; F.redraw(); }
  }
  const bar = () => `<div class="fSub">Data files</div><div class="fBar" style="flex-wrap:wrap">${[["dhsave", "💾 Nifty"], ["dhsave~s", "💾 Stocks"], ["dhsend", "📤 Nifty"], ["dhsend~s", "📤 Stocks"]].map(([a, t]) => `<button type="button" data-act="${a}" class="scrGo" ${busy ? "disabled" : ""}>${t}</button>`).join("")}</div>${msg ? `<div class="fBar"><span class="fStatus">${K.esc(msg)}</span></div>` : ""}`;
  const barA = () => `<div class="fBar" style="flex-wrap:wrap">${[["dhsave~a", "💾 Save the data"], ["dhsend~a", "📤 Send the data"]].map(([a, t]) => `<button type="button" data-act="${a}" class="scrGo" ${busy ? "disabled" : ""}>${t}</button>`).join("")}</div>${msg ? `<div class="fBar"><span class="fStatus">${K.esc(msg)}</span></div>` : ""}`;
  const barB = () => barA().replace(/~a"/g, '~b"');
  window.mzSend = { bar, barA, barB, send, _test: { collectB, collect, collectS, collectA, zip } };
})();
