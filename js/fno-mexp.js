"use strict";
/* 📅 Expiry day of the other indexes (29-Dec-2026, user: a strategy for the big moves on the monthly expiry day of the indexes other than Nifty). This part only collects: for every expiry day of
   Bank Nifty, Fin Nifty and Midcap Nifty of 5 years (NSE's real days, data/fno-index-expiries.json) the real premiums of Dhan of the option that ends THAT day, every minute from 09:15 to 15:29,
   calls and puts from 6 strikes in to 6 strikes out of the money, and the index itself. The monthly expiries come first, then the weekly ones (till November 2024): the same kind of day, more proof.
   The strategy is worked out from the file, on the days before 2025, and judged on the days since. No calls are given by this part.
   Kept on the phone: "mx|<day>|<index>", the 15-minute candles of the indexes "mxc|<index>". Dhan can have no data of a day: it is counted as NOT FOUND, never filled. */
(function () {
  const K = window.mzFnoBt && mzFnoBt.kit; if (!K) return; const { S, F, dbGet, dbPut, dbKeys, add, day, hm } = K, NM = 375, M0 = 555, WAY = 6, NAME = { BANKNIFTY: "Bank Nifty", FINNIFTY: "Fin Nifty", MIDCPNIFTY: "Midcap Nifty" };
  // name, Dhan's id, lowest and highest value it can have (a check that the id is really this index)
  const IX = [["BANKNIFTY", "25", 25000, 110000], ["FINNIFTY", "27", 12000, 60000], ["MIDCPNIFTY", "442", 5000, 30000]], OF = ["open", "high", "low", "close", "strike", "spot"];
  let ST = null, reading = null, note = "", busy = false;
  // every expiry day; mo = 1: the last one of its month (from November 2024 on there are no others)
  function plan(J, today) {
    const L = [], from = add(today, -5 * 365 + 5); IX.forEach(([s, id, lo, hi]) => { const A = (J.m[s] || []).concat(J.next && J.next[s] || []); (J.m[s] || []).forEach(d => { if (d < from || d >= today) return; L.push({ s, id, lo, hi, d, mo: A.some(x => x > d && x.slice(0, 7) === d.slice(0, 7)) ? 0 : 1 }); }); });
    return L.sort((a, b) => b.mo - a.mo || (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  }
  // null: no answer (asked again another time). []: Dhan answered and has nothing, also when it says the request is not possible (HTTP 4xx: it keeps fewer strikes for some contracts)
  let why = "";
  async function roll(id, d, type, flag, off) {
    let j; try { j = await K.dh("rollingoption", { exchangeSegment: "NSE_FNO", interval: "1", securityId: id, instrument: "OPTIDX", expiryFlag: flag, expiryCode: "1", strike: off ? "ATM" + (off > 0 ? "+" : "") + off : "ATM", drvOptionType: type === "CE" ? "CALL" : "PUT", requiredData: OF, fromDate: d, toDate: add(d, 1) }); }
    catch (e) { if (e.fatal || e.message === "stopped") throw e; const t = String(e.message); if (/HTTP 4\d\d/.test(t) && !/HTTP 429/.test(t)) return Object.assign([], { no: 1, t }); why = t; return null; }
    const g = (j.data || j)[type.toLowerCase()] || {}, out = []; (g.timestamp || []).forEach((x, i) => { const h = hm(x), m = +h.slice(0, 2) * 60 + +h.slice(3, 5) - M0; if (m < 0 || m >= NM || day(x) !== d) return; out.push([m, g.high[i], g.low[i], g.close[i], g.strike[i], g.spot ? g.spot[i] : NaN]); }); return out;
  }
  // does this contract end today? then in the last minutes nothing but its intrinsic value is left
  function dies(A) { const z = A.filter(x => x[0] >= 365 && x[5] > 0 && x[3] >= 0); if (z.length < 3) return false; const v = z.map(x => (x[3] - Math.max(0, x[5] - x[4])) / x[5]).sort((a, b) => a - b); return v[v.length >> 1] < 0.001; }
  const u16 = v => v > 0 ? Math.min(65535, Math.max(1, Math.round(v * 20))) : 0;      // steps of ₹0.05
  async function one(q) {      // { k: ["C24000", …], P: high, low, close of every minute x 20 (0 = no trade), spot }
    let A = null, flag = "", said = 0; for (const f of q.mo ? ["MONTH", "WEEK"] : ["WEEK", "MONTH"]) { const x = await roll(q.id, q.d, "CE", f, 0); if (x && !x.no) said = 1; if (x && x.no) why = x.t; if (x && x.length && dies(x)) { A = x; flag = f; break; } }
    const b = { v: 1, d: q.d, s: q.s, mo: q.mo }; if (!A) return Object.assign(b, { none: said ? 1 : 9 }); const sp = A.find(x => x[5] > 0)[5]; if (sp < q.lo || sp > q.hi) return Object.assign(b, { none: 2, sp });
    const spot = new Float32Array(NM), at = new Float32Array(NM), G = new Map(), miss = []; let got = 0, lost = 0; const put = (t, B, n) => { if (!B) lost++; if (!B || !B.length) { miss.push(t + n); return; } got++; B.forEach(x => { if (!(x[4] > 0)) return; const k = t + x[4]; let g = G.get(k); if (!g) G.set(k, g = new Uint16Array(NM * 3)); for (let f = 0; f < 3; f++) g[x[0] * 3 + f] = u16(x[1 + f]); if (x[5] > 0 && !spot[x[0]]) spot[x[0]] = x[5]; }); };
    A.forEach(x => { at[x[0]] = x[4]; }); put("C", A, 0); put("P", await roll(q.id, q.d, "PE", flag, 0), 0); for (let n = -WAY; n <= WAY; n++) if (n) for (const t of ["CE", "PE"]) put(t[0], await roll(q.id, q.d, t, flag, n), n);
    // 29-Dec-2026: a day with fewer strikes is kept when the money and two strikes on both sides are there (what is missing is written down); before, 20 of 26 were asked for and such days came back at every run
    if (lost) return Object.assign(b, { none: 9, got }); if (miss.some(x => Math.abs(+x.slice(1)) <= 2)) return Object.assign(b, { none: 3, got, miss }); const k = [...G.keys()].sort(), P = new Uint16Array(k.length * NM * 3); k.forEach((x, i) => P.set(G.get(x), i * NM * 3)); return Object.assign(b, { flag, k, P, spot, miss });
  }
  const key = q => `mx|${q.d}|${q.s}`, expDays = async () => { const r = await fetch("data/fno-index-expiries.json", { cache: "no-cache" }); if (!r.ok) throw new Error("Expiry days: HTTP " + r.status); return r.json(); };
  async function state() { const L = plan(await expDays(), day(Date.now() / 1000)), have = new Set(await dbKeys("mx|")), no = new Set(await dbGet("mxno").catch(() => null) || []); ST = { L, have, no }; return ST; }
  const run = () => K.job("m", "errM", async () => {
    K.setPx("5"); S.strict = true; S.bad5 = 0; K.say("Expiry days…"); const { L, have, no } = await state(), some = L.some(q => have.has(key(q)) && !no.has(key(q))), tried = new Set(await dbGet("mxtry").catch(() => null) || []), today = day(Date.now() / 1000), miss = IX.filter(x => !L.some(q => q.s === x[0])); if (miss.length) throw new Error("Expiry days NOT FOUND: " + miss.map(x => x[0]).join(", "));
    for (const [s, id] of IX) { const c = await dbGet("mxc|" + s).catch(() => null); if (c && c.at === today) continue; K.say(NAME[s] + "…"); const A = await K.candles(id, "IDX_I", "INDEX", add(today, -5 * 365 + 5), today); if (A && A[0] && A[0].length) await dbPut("mxc|" + s, { at: today, t: Array.from(A[0]), o: Array.from(A[1]), h: Array.from(A[2]), l: Array.from(A[3]), c: Array.from(A[4]) }); }
    const todo = L.filter(q => !have.has(key(q))).sort((a, b) => tried.has(key(a)) - tried.has(key(b))), n0 = L.length - todo.length, mo = L.filter(q => q.mo).length; let n = 0, left = 0, first = some ? null : []; why = "";      // the check that Dhan knows these options at all: only until the first day is in
    await K.pool(todo, 3, async q => { const v = await one(q); if (first) { if (v.P) first = null; else if (first.push(v.none) >= 15) throw Object.assign(new Error(`No option that ends that day on 15 days (${first.join("")}) - send this to Claude`), { fatal: true }); }
      if (v.none === 9) { n++; left++; tried.add(key(q)); await dbPut("mxtry", [...tried]); return; }      // no answer: asked again at the next run, after the others
      if (!first || v.P) { await dbPut(key(q), v); have.add(key(q)); if (v.none) { no.add(key(q)); await dbPut("mxno", [...no]); } } n++; K.say(`Expiry days ${n0 + n}/${L.length} (first ${mo} monthly) · ${NAME[q.s]} ${q.d.split("-").reverse().join("-")}`); });
    note = left ? `${left} day(s) without an answer from Dhan (${why.slice(0, 120)}) - press ▶ Collect once more` : "All days are asked ✓";
  });
  const b64 = u => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }, by = a => b64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  async function collect(s, say) {
    const c = await dbGet("mxc|" + s).catch(() => null), days = [], L = (await dbKeys("mx|")).filter(k => k.endsWith("|" + s)).sort(); for (const k of L) { const v = await dbGet(k); days.push(v.P ? { d: v.d, mo: v.mo, flag: v.flag, k: v.k, P: by(v.P), spot: by(v.spot), miss: v.miss || [] } : { d: v.d, mo: v.mo, none: v.none, sp: v.sp, got: v.got }); if (days.length % 20 === 0) { say(`${days.length}/${L.length} days`); await new Promise(r => setTimeout(r, 0)); } }
    if (!days.some(x => x.P)) throw new Error("Nothing collected yet: press ▶ Collect"); return { v: 1, s, made: new Date().toISOString(), note: "expiring option of the day; P = Uint16 base64, for every k: 375 minutes from 09:15 x (high, low, close) x 20, 0 = no trade; miss = strikes Dhan had nothing for; none: 1 no option ending that day, 2 not this index, 3 too few strikes; spot = Float32 a minute", days, candles: c ? { t: c.t, o: c.o, h: c.h, l: c.l, c: c.c } : null };
  }
  async function send(a) {
    if (busy) return; busy = true; const [w, s] = a.split("~"), say = t => { note = t; F.redraw(); }; try { say("Making the file…"); const nm = "Moltrix_Expiry_" + s, D = await collect(s, say), z = await mzSend._test.zip(nm + ".json", JSON.stringify(D)), m = window.MoltrixApp, b = b64(z); if (w === "dhmsave" && m && m.saveFile) m.saveFile(nm + ".zip", "application/zip", b); else if (m && m.shareFile) m.shareFile(nm + ".zip", "application/zip", b, nm); else throw new Error("Only in the Moltrix app"); note = `${nm}.zip · ${(z.length / 1048576).toFixed(1)} MB · ${D.days.filter(x => x.P).length} days`; }
    catch (e) { note = "⚠️ " + String(e && e.message || e); } finally { busy = false; F.redraw(); }
  }
  const act = a => { if (a === "dhmexp") run(); else if (/^dhm(save|send)~[A-Z]+$/.test(a)) send(a); };
  function page() {
    if (!ST && !reading) reading = state().catch(e => { note = "⚠️ " + String(e && e.message || e); }).then(() => { F.redraw(); });
    const hd = K.CSS + `<div class="fBox"><div class="fHead">📅 Expiry day <small>Bank · Fin · Midcap Nifty</small></div>${K.barD(false, false, "m")}`; if (!ST) return hd + `<div class="fStatus">${note ? K.esc(note) : "Reading…"}</div></div>`;
    const c = (s, mo) => { const A = ST.L.filter(q => q.s === s && q.mo === mo); return `<td>${A.filter(q => ST.have.has(key(q)) && !ST.no.has(key(q))).length}/${A.length}</td>`; }, nf = s => ST.L.filter(q => q.s === s && ST.no.has(key(q))).length, any = s => ST.L.some(q => q.s === s && ST.have.has(key(q)) && !ST.no.has(key(q)));
    return hd + `<div class="fChainWrap"><table class="fChain lStat"><thead><tr><th>Expiry days</th><th>Monthly</th><th>Weekly</th><th>NOT FOUND</th></tr></thead><tbody>${IX.map(([s]) => `<tr><td class="btN">${NAME[s]}</td>${c(s, 1)}${c(s, 0)}<td>${nf(s)}</td></tr>`).join("")}</tbody></table></div>
      ${IX.some(([s]) => any(s)) && S.busy !== "m" ? [["dhmsend", "📤"], ["dhmsave", "💾"]].map(([w, i]) => `<div class="fBar" style="flex-wrap:wrap">${IX.map(([s]) => `<button type="button" data-act="${w}~${s}" class="scrGo" ${busy || !any(s) ? "disabled" : ""}>${i} ${NAME[s].replace(" Nifty", "")}</button>`).join("")}</div>`).join("") : ""}${note ? `<div class="fBar"><span class="fStatus">${K.esc(note)}</span></div>` : ""}
      <small>Collects the real premiums of the option that ends that day, every minute of 5 years. No calls yet: the strategy is made from this data and first tried on days it has not seen.</small></div>`;
  }
  const tile = () => S.busy === "m" ? "<span>Running…</span><small>keep the app open</small>" : `<span>${ST ? ST.L.filter(q => ST.have.has(key(q)) && !ST.no.has(key(q))).length + " days" : "Collect data"}</span><small>Bank · Fin · Midcap</small>`;
  window.mzMexp = { run, page, tile, act, _test: { plan, one, dies, collect, state, IX, NM, st: () => ST, reset: () => { ST = null; reading = null; } } };
})();
