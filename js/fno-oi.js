"use strict";
/* 🧱 OI data of Nifty (30-Dec-2026, user: "can the option chain not tell a reversal?"). This part only collects, for a study by Claude: one year of the weekly option that ends next -
   open interest, volume, IV and premium of the strikes from 10 below to 10 above the money, calls and puts, in 5-minute steps, and Nifty itself every minute. No calls come from it.
   Asked contract by contract (the days from the expiry before to its own, NSE's real days: data/fno-index-expiries.json), so one answer never holds two contracts. On the last day the
   option must be worth its intrinsic value at the close, else it is not that contract. If Dhan does not give all the days of a stretch at once, they are asked day by day.
   Kept on the phone: "oi|<expiry>". What Dhan does not have is written down as missing, never filled. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit; if (!K) return; const { S, F, dbGet, dbPut, dbKeys, add, day, hm } = K, NM = 375, NB = 75, M0 = 555, WAY = 10, OF = ["open", "high", "low", "close", "iv", "volume", "strike", "oi", "spot"], LO = 12000, HI = 45000;
  let ST = null, reading = null, note = "", busy = false, why = "";
  const wd = d => { const x = new Date(d + "T00:00:00Z").getUTCDay(); return x > 0 && x < 6; };
  // the contracts of one year that have ended, the newest first: { x: expiry, a: first day }
  function plan(J, today) { const E = [...new Set((J.m.NIFTY || []).concat(J.next && J.next.NIFTY || []))].sort(), from = add(today, -366), L = []; E.forEach((x, i) => { if (i && x < today && x >= from) L.push({ x, a: add(E[i - 1], 1) }); }); return L.reverse(); }
  // [day, minute, high, low, close, iv, volume, strike, oi, spot]; null = no answer (asked again another time); [] = Dhan has nothing
  async function roll(a, x, type, off) {
    let j; try { j = await K.dh("rollingoption", { exchangeSegment: "NSE_FNO", interval: "1", securityId: "13", instrument: "OPTIDX", expiryFlag: "WEEK", expiryCode: "1", strike: off ? "ATM" + (off > 0 ? "+" : "") + off : "ATM", drvOptionType: type === "C" ? "CALL" : "PUT", requiredData: OF, fromDate: a, toDate: add(x, 1) }); }
    catch (e) { if (e.fatal || e.message === "stopped") throw e; const t = String(e.message); why = t; return /HTTP 4\d\d/.test(t) && !/HTTP 429/.test(t) ? [] : null; }
    const g = (j.data || j)[type === "C" ? "ce" : "pe"] || {}, v = (f, i) => g[f] && isFinite(g[f][i]) ? +g[f][i] : 0, out = [];
    (g.timestamp || []).forEach((t, i) => { const d = day(t), h = hm(t), m = +h.slice(0, 2) * 60 + +h.slice(3, 5) - M0; if (m < 0 || m >= NM || d < a || d > x) return; out.push([d, m, v("high", i), v("low", i), v("close", i), v("iv", i), v("volume", i), v("strike", i), v("oi", i), v("spot", i)]); }); return out;
  }
  // 30-Dec-2026, from the first real year: the option is settled at the last half hour's average, not at the last price, so 10 right weeks had been refused. In the last minutes one of
  // call and put at the money is worth nothing: at most 0.018 % of Nifty in 43 expiry days, at least 0.13 % one day earlier
  const dies = (A, P, x) => { const m = new Map(P.filter(r => r[0] === x && r[1] >= 365 && r[4] > 0).map(r => [r[1] + "|" + r[7], r[4]])), v = A.filter(r => r[0] === x && r[1] >= 365 && r[4] > 0 && r[9] > 0 && m.has(r[1] + "|" + r[7])).map(r => Math.min(r[4], m.get(r[1] + "|" + r[7])) / r[9]).sort((p, q) => p - q); return v.length >= 3 && v[v.length >> 1] < 0.0006; };
  const u16 = (v, n) => v > 0 ? Math.min(65535, Math.max(1, Math.round(v * n))) : 0;
  async function one(q, days) {      // days = the sessions of this contract (from Nifty's candles)
    let each = false; const ask = async (t, n) => { if (!each) return roll(q.a, q.x, t, n); const R = []; for (const d of days) { const r = await roll(d, d, t, n); if (!r) return null; R.push(...r); } return R; }, all = A => A && days.every(d => A.some(r => r[0] === d));
    const b = { v: 1, q: 2, x: q.x, days }; let A = await ask("C", 0); if (A && !all(A)) { each = true; A = await ask("C", 0); } if (!A) return Object.assign(b, { none: 9 });
    if (!A.length) return Object.assign(b, { none: 1 }); const P0 = await ask("P", 0); if (!P0) return Object.assign(b, { none: 9 }); if (!dies(A, P0, q.x)) return Object.assign(b, { none: 2 }); const s0 = A.find(r => r[9] > 0)[9]; if (s0 < LO || s0 > HI) return Object.assign(b, { none: 2 }); if (!A.some(r => r[8] > 0)) return Object.assign(b, { none: 4 });
    const ix = new Map(days.map((d, i) => [d, i])), spot = new Float32Array(days.length * NM), G = new Map(), miss = []; let lost = 0;
    const put = (t, B, n) => { if (!B) { lost++; return; } if (!B.length) { miss.push(t + n); return; } B.forEach(r => { const di = ix.get(r[0]); if (di == null || !(r[7] > 0)) return; const k = r[0] + t + r[7]; let g = G.get(k); if (!g) G.set(k, g = { oi: new Uint32Array(NB), vol: new Uint32Array(NB), p: new Uint16Array(NB * 4) }); const s = Math.floor(r[1] / 5), o = s * 4;
      if (r[8] > 0) g.oi[s] = r[8]; g.vol[s] += r[6]; const h = u16(r[2], 20), l = u16(r[3], 20), c = u16(r[4], 20); if (h) g.p[o] = Math.max(g.p[o], h); if (l) g.p[o + 1] = g.p[o + 1] ? Math.min(g.p[o + 1], l) : l; if (c) g.p[o + 2] = c; if (r[5] > 0) g.p[o + 3] = u16(r[5], 100); if (r[9] > 0) spot[di * NM + r[1]] = r[9]; }); };
    put("C", A, 0); put("P", P0, 0); const L = []; for (let n = 1; n <= WAY; n++) for (const m of [n, -n]) L.push(["C", m], ["P", m]); await K.pool(L, 3, async ([t, n]) => { if (!lost) put(t, await ask(t, n), n); });
    if (lost) return Object.assign(b, { none: 9 }); const k = [...G.keys()].sort(), oi = new Uint32Array(k.length * NB), vol = new Uint32Array(k.length * NB), p = new Uint16Array(k.length * NB * 4); k.forEach((y, i) => { const g = G.get(y); oi.set(g.oi, i * NB); vol.set(g.vol, i * NB); p.set(g.p, i * NB * 4); });
    return Object.assign(b, { k, oi, vol, p, spot, miss, each: each ? 1 : 0 });
  }
  const key = q => "oi|" + q.x;
  async function state() { const r = await fetch("data/fno-index-expiries.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Expiry days: HTTP " + r.status); const L = plan(await r.json(), day(Date.now() / 1000)), have = new Set(await dbKeys("oi|")), no = new Set(await dbGet("noi").catch(() => null) || []); ST = { L, have, no }; return ST; }
  const run = () => K.job("o", "errO", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; note = ""; K.say("Expiry days…"); const { L, have, no } = await state(), today = day(Date.now() / 1000); if (L.length < 40) throw new Error("Expiry days NOT FOUND (" + L.length + ")");
    K.say("Nifty…"); const A = await K.candles("13", "IDX_I", "INDEX", add(today, -400), today), ses = [...new Set(Array.from(A[0], t => day(t)))]; if (ses.length < 200) throw new Error("Dhan gave only " + ses.length + " days of Nifty candles"); await dbPut("noic", { at: today, t: Array.from(A[0]), o: Array.from(A[1]), h: Array.from(A[2]), l: Array.from(A[3]), c: Array.from(A[4]) });
    for (const q of L) if (no.has(key(q))) { const v = await dbGet(key(q)).catch(() => null); if (!v || v.none === 2 && v.q !== 2) { have.delete(key(q)); no.delete(key(q)); } }      // refused by the check before: asked once more
    const todo = L.filter(q => !have.has(key(q))), n0 = L.length - todo.length; let n = 0, left = 0, first = !L.some(q => have.has(key(q)) && !no.has(key(q)));
    for (const q of todo) { if (S.stop) throw new Error("stopped"); K.say(`Week ${n0 + n + 1}/${L.length} · till ${q.x.split("-").reverse().join("-")}`); const days = ses.filter(d => d >= q.a && d <= q.x && wd(d)), v = days.includes(q.x) ? await one(q, days) : { v: 1, x: q.x, days, none: 3 };
      if (v.k) first = false; else if (first && n >= 2) throw new Error(`3 weeks without data (${v.none}${why ? ": " + why.slice(0, 120) : ""}) - send this to Claude`);
      n++; if (v.none === 9 || first) { left++; continue; } await dbPut(key(q), v); have.add(key(q)); if (v.none) { no.add(key(q)); await dbPut("noi", [...no]); } }
    note = left ? `${left} week(s) without an answer from Dhan (${why.slice(0, 120)}) - press ▶ Collect once more` : "All weeks are asked ✓";
  });
  const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }, by = a => b64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  async function collect(say) {
    const weeks = [], L = (await dbKeys("oi|")).sort(); for (const k of L) { const v = await dbGet(k); weeks.push(v.k ? { x: v.x, days: v.days, k: v.k, oi: by(v.oi), vol: by(v.vol), p: by(v.p), spot: by(v.spot), miss: v.miss, each: v.each } : { x: v.x, days: v.days, none: v.none }); say(`${weeks.length}/${L.length} weeks`); await new Promise(r => setTimeout(r, 0)); }
    if (!weeks.some(x => x.k)) throw new Error("Nothing collected yet: press ▶ Collect"); const c = await dbGet("noic").catch(() => null);
    return { v: 1, made: new Date().toISOString(), note: "k = day + C/P + strike; 75 steps of 5 minutes from 09:15: oi = Uint32 (last), vol = Uint32 (sum), p = Uint16 x 4 (high, low, close x 20, IV % x 100); spot = Float32, 375 minutes a day; 0 = nothing; base64. none: 1 nothing, 2 not that contract, 3 no session on the expiry day, 4 no OI", weeks, candles: c };
  }
  async function send(save) {
    if (busy) return; busy = true; const say = t => { note = t; F.redraw(); }; try { say("Making the file…"); const nm = "Moltrix_OI_1y", D = await collect(say), z = await mzSend._test.zip(nm + ".json", JSON.stringify(D)), m = window.MoltrixApp, b = b64(z); if (save && m && m.saveFile) m.saveFile(nm + ".zip", "application/zip", b); else if (m && m.shareFile) m.shareFile(nm + ".zip", "application/zip", b, nm); else throw new Error("Only in the Moltrix app"); note = `${nm}.zip · ${(z.length / 1048576).toFixed(1)} MB · ${D.weeks.filter(x => x.k).length} weeks`; }
    catch (e) { note = "⚠️ " + String(e && e.message || e); } finally { busy = false; F.redraw(); }
  }
  const act = a => { if (a === "dhoirun") run(); else if (a === "dhoisend") send(false); else if (a === "dhoisave") send(true); }, got = () => ST ? ST.L.filter(q => ST.have.has(key(q)) && !ST.no.has(key(q))).length : 0;
  function page() {
    if (!ST && !reading) reading = state().catch(e => { note = "⚠️ " + String(e && e.message || e); }).then(() => { F.redraw(); });
    return K.CSS + `<div class="fBox"><div class="fHead">🧱 OI data <small>Nifty 50 · 1 year</small></div>${K.barD(false, false, "o")}${ST ? `<div class="btR"><span>Weeks</span><span>${got()}/${ST.L.length}</span></div><div class="btR"><span>NOT FOUND</span><span>${ST.L.filter(q => ST.no.has(key(q))).length}</span></div>` : ""}
      ${got() && S.busy !== "o" ? `<div class="fBar">${[["dhoisend", "📤 Send"], ["dhoisave", "💾 Save"]].map(([a, t]) => `<button type="button" data-act="${a}" class="scrGo" ${busy ? "disabled" : ""}>${t}</button>`).join("")}</div>` : ""}${note ? `<div class="fBar"><span class="fStatus">${K.esc(note)}</span></div>` : ""}</div>`;
  }
  const tile = () => S.busy === "o" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${ST ? got() + " weeks" : "Collect data"}</span><small>Nifty 50 · 1 year</small>`;
  window.mzOi = { run, page, tile, act, _test: { plan, one, dies, roll, collect, state, reset: () => { ST = null; reading = null; note = ""; }, note: () => note } };
})();
