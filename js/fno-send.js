"use strict";
/* 📤 Nifty data as one file (26-Dec-2026, user: "how do I send you the 5 years of data on the phone?"): Moltrix_Nifty_5y.zip with one JSON in it - Nifty's 15-minute
   candles, every Nifty call of "📊 Index backtest" and of "⏳ expiry day" with its real premium of every minute. Read from the phone only, nothing is asked from Dhan.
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
  // one file in a zip (deflate)
  const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ c >>> 8; return (c ^ 0xFFFFFFFF) >>> 0; };
  async function zip(name, text) {
    const raw = new TextEncoder().encode(text), z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()), n = new TextEncoder().encode(name), c = crc(raw), d = new Date(), tm = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, dt = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
    const head = (sig, mid, end) => { const L = [[4, sig], ...mid, [2, 20], [2, 0], [2, 8], [2, tm], [2, dt], [4, c], [4, z.length], [4, raw.length], [2, n.length], [2, 0], ...end], b = new DataView(new ArrayBuffer(L.reduce((a, x) => a + x[0], 0))); let p = 0; L.forEach(([s, v]) => { s === 4 ? b.setUint32(p, v, true) : b.setUint16(p, v, true); p += s; }); return new Uint8Array(b.buffer); };
    const A = head(0x04034b50, [], []), C = head(0x02014b50, [[2, 20]], [[2, 0], [2, 0], [2, 0], [4, 0], [4, 0]]), at = A.length + n.length + z.length, E = new DataView(new ArrayBuffer(22)); E.setUint32(0, 0x06054b50, true); E.setUint16(8, 1, true); E.setUint16(10, 1, true); E.setUint32(12, C.length + n.length, true); E.setUint32(16, at, true);
    const parts = [A, n, z, C, n, new Uint8Array(E.buffer)], out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let p = 0; parts.forEach(x => { out.set(x, p); p += x.length; }); return out;
  }
  let msg = "", busy = false;
  async function send(save) {
    if (busy) return; busy = true; msg = "Making the file…"; F.redraw();
    try { const D = await collect(), z = await zip(NAME + ".json", JSON.stringify(D)), m = window.MoltrixApp, s = b64(z); if (save && m && m.saveFile) m.saveFile(NAME + ".zip", "application/zip", s); else if (m && m.shareFile) m.shareFile(NAME + ".zip", "application/zip", s, NAME); else throw new Error("Only in the Moltrix app");
      msg = `${NAME}.zip · ${(z.length / 1048576).toFixed(1)} MB · ${D.index.rows.length} + ${D.expiry.rows.length} calls · ${D.candles.t.length} candles`; }
    catch (e) { msg = "⚠️ " + String(e && e.message || e); } finally { busy = false; F.redraw(); }
  }
  const bar = () => `<div class="fBar" style="flex-wrap:wrap"><button type="button" data-act="dhsend" class="scrGo" ${busy ? "disabled" : ""}>📤 Send data</button><button type="button" data-act="dhsave" class="scrGo" ${busy ? "disabled" : ""}>💾 Save data</button>${msg ? `<span class="fStatus">${K.esc(msg)}</span>` : ""}</div>`;
  window.mzSend = { bar, send, _test: { collect, zip } };
})();
