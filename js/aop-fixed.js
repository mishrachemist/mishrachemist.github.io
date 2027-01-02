/* ===================== NEXT FY AOP IN THE FINAL FORMAT (A-AA) =====================
   02-Jan-2027 (user): AOP_SMS-QAD_FY_27-28 is the last format. It holds indents and consumption till October; whatever comes later must update
   this same sheet, with no column and no row added or taken out. So only single cells change, inside his own file (styles, formulas, Check Points stay):
     H  Consumption Upto <month> (A)   = the file's figure + what was issued after it (SRN: indented)
     I  To be consume upto March (B)   = average of the months so far x months left, where his figure followed that rule; else his figure less what was used since
     G  Actual Consumption Rate        = the newest issue (SRN: indent) after October          R New Rate: only where it says NOT FOUND
     L  Expected Opening Qty           = a stock file newer than the heading                   M Pending Indent Qty = the indent file
   and the dates in the headings of what was updated. J K N-Q T-X are the sheet's own formulas. F S Y AA, codes, names, order: never touched.
   Every later month is remembered on its own (OneDrive AOP/wip_months.json), so a month given again replaces itself and never counts twice,
   and a file with only the new months works like one from April. */
(function () {
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], SIDE = () => AOP_ROOT + "/wip_months.json:/content";
  const one = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim(), r4 = v => Math.round(v * 1e4) / 1e4, mk2 = k => `${MON[k % 12]}-${Math.floor(k / 12)}`;
  const norm = x => String(x == null ? "" : x).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const cellAt = (ws, r, c) => ws[XLSX.utils.encode_cell({ r, c })], tx = c => c && c.v != null ? one(c.v) : "";
  const is = ws => !!(ws && ws["!ref"] && /^s\.?\s*no/i.test(tx(ws.A1)) && /^Consumption Upto\b.*\(A\)/i.test(tx(ws.H1)) && /^Annual Inventory Budget Value/i.test(tx(ws.X1)));
  const COL = h => /^Item Code$/i.test(h) ? "code" : /^Item Name$/i.test(h) ? "name" : /^UM$/i.test(h) ? "um" : /^Annual Consumption Budget Qty FY \d\d-\d\d$/i.test(h) ? "F" : /^Actual Consumption Rate/i.test(h) ? "G"
    : /^Consumption Upto/i.test(h) ? "H" : /^To be consume upto/i.test(h) ? "I" : /^Expected Opening Qty/i.test(h) ? "L" : /^Pending Indent Qty/i.test(h) ? "M" : /^New Rate/i.test(h) ? "R" : "";
  function read(ws) {   // heading rows, and the item rows under them
    const rg = XLSX.utils.decode_range(ws["!ref"]), heads = [], rows = [];
    for (let r = 0; r <= rg.e.r; r++) {
      if (!/^s\.?\s*no/i.test(tx(cellAt(ws, r, 0)))) continue;
      const m = {}; for (let c = 0; c <= rg.e.c; c++) { const k = COL(tx(cellAt(ws, r, c))); if (k && m[k] === undefined) m[k] = c; }
      heads.push({ r, m }); let title = ""; for (let k = r - 1; k >= 0 && k >= r - 3 && !title; k--) title = tx(cellAt(ws, k, 0));
      for (let i = r + 1; i <= rg.e.r && /^\d+$/.test(tx(cellAt(ws, i, 0))); i++) rows.push({ r: i, m, title });
    }
    const mon = h => { const x = /([A-Z][a-z]{2})[a-z]*-(\d{4})/.exec(h), i = x ? MON.indexOf(x[1]) : -1; return i < 0 ? -1 : +x[2] * 12 + i; };
    const h0 = heads[0], H = k => tx(cellAt(ws, h0.r, h0.m[k]));
    return { heads, rows, tillK: mon(H("H")), stockK: mon(H("L")) - 1 };   // "Opening Qty Till 01st Nov" = the stock of the end of October
  }
  async function side(token, put) {
    if (put) { const r = await fetch(SIDE(), { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(put) }); if (!r.ok) throw new Error("OneDrive save failed (" + r.status + ")"); return put; }
    const r = await fetch(SIDE(), { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (r.status === 404) return {}; if (!r.ok) throw new Error("the month list could not be read (" + r.status + ")"); return (await r.json()) || {};
  }
  /* what: { res, stock: { rows, asOn }, stockOf, packStep, upTo, monthOf } -> { edits, side, msg } ; nothing is written here */
  function plan(ws, name, all, what) {
    const A = read(ws), { res } = what, aprK = (2000 + res.fyStart) * 12 + 3, resK = aprK + res.cm - 1, edits = {}, put = (r, c, v) => { edits[XLSX.utils.encode_cell({ r, c })] = v; };
    if (A.tillK < 0 || !A.rows.length) throw new Error(`${name}: the month in "Consumption Upto ..." could not be read - not changed`);
    const val = (r, c) => { const x = cellAt(ws, r, c); return x && typeof x.v === "number" ? x.v : (x && x.v != null && String(x.v).trim() !== "" && isFinite(+x.v) ? +x.v : 0); };
    const keyOf = o => { const c = norm(o.code); return /^[A-Z]\d{5,}$/.test(c) ? c : "N:" + norm(o.name); }, codeOf = r => ({ code: tx(cellAt(ws, r.r, r.m.code)), name: tx(cellAt(ws, r.r, r.m.name)), um: tx(cellAt(ws, r.r, r.m.um)) });
    // the start: his figures at the file's own month. Another month in the heading than the one remembered = another copy was put in -> start from it
    let D = all[name]; if (!D || D.tillK !== A.tillK) D = { baseK: A.tillK, tillK: A.tillK, base: {}, wrote: {}, cons: {}, ind: {} };
    D = JSON.parse(JSON.stringify(D));
    const list = A.rows.map(r => { const it = codeOf(r); return Object.assign({}, r, { it, key: keyOf(it), svc: /^J/i.test(it.code) || /\bSRN\b/i.test(r.title) }); });
    list.forEach(x => { const h = r4(val(x.r, x.m.H)), i = r4(val(x.r, x.m.I)), b = D.base[x.key], w = D.wrote[x.key];
      if (!b) { D.base[x.key] = { h, i }; return; }
      if (w && Math.abs(w.h - h) > 1e-6) b.h = r4(b.h + h - w.h);               // typed by him after the last update: his change stays in
      if (w && Math.abs(w.i - i) > 1e-6) { b.i = r4(i + (w.add || 0)); b.hand = 1; } });
    // the line of the sheet a report line belongs to: its item code, else (no code in the sheet, "-") the item's name
    const keys = new Set(list.map(x => x.key)), idOf = l => { const t = l.target || l, c = keyOf({ code: l.code || t.code, name: t.name || l.name }); if (keys.has(c)) return c; const n = ["N:" + norm(t.name), "N:" + norm(l.name)].find(z => keys.has(z)); return n || c; };
    // months in the two reports after the start month: each replaces what was remembered of it
    const inY = k => k != null && k > D.baseK && k <= resK, mSet = new Set();
    const take = (lines, qty, box, month) => { const M = {}; lines.forEach(l => { const k = month(l); if (!inY(k)) return; (M[k] = M[k] || {}); const id = idOf(l); M[k][id] = r4((M[k][id] || 0) + qty(l)); }); Object.keys(M).forEach(k => { box[k] = M[k]; mSet.add(+k); }); };
    take(res.cLines, l => l.qty, D.cons, l => l.mk); if (res.hasInd) take(res.lines, l => l.net, D.ind, l => what.monthOf(l.date));
    const tillK = Math.max(A.tillK, resK > D.baseK ? resK : -1), cm = tillK - aprK + 1, cm0 = D.baseK - aprK + 1, newCons = resK > D.baseK;
    const sd = what.stock && what.stock.rows && /^(\d{2})-(\d{2})-(\d{4})$/.exec(what.stock.asOn || ""), sK = sd ? +sd[3] * 12 + +sd[2] - 1 : -1, newStock = sK > D.baseK && sK >= A.stockK;
    if (!newCons && !newStock) return { edits: {}, msg: `ℹ️ Next FY AOP (${name}) kept as it is: it has the data till ${mk2(A.tillK)}. It is updated when consumption, indents or stock after that come in.` };
    const added = (x, upK) => { const box = x.svc ? D.ind : D.cons; let s = 0; Object.keys(box).forEach(k => { if (+k > D.baseK && +k <= upK) s += box[k][x.key] || 0; }); return r4(s); };
    const late = what.late, seen = new Set(), dup = new Set(); let n = 0;
    list.forEach(x => {
      if (seen.has(x.key)) { dup.add(x.it.code || x.it.name); return; } seen.add(x.key);
      const b = D.base[x.key], F = val(x.r, x.m.F), before = Object.keys(edits).length, set = (k, v) => { const c = cellAt(ws, x.r, x.m[k]); if (!c || typeof c.v !== "number" || Math.abs(c.v - v) > 1e-9) put(x.r, x.m[k], v); };
      const same = l => idOf(l) === x.key, cL = res.cLines.filter(same), iL = res.lines.filter(same);
      if (newCons) {
        const add = added(x, tillK), h = r4(b.h + add), step = what.packStep(x.it, iL, cL), up = v => what.upTo(Math.round(v * 100) / 100, step), raw0 = b.h > 0 && cm0 > 0 && cm0 < 12 ? b.h / cm0 * (12 - cm0) : -1;
        const byRule = !x.svc && !b.hand && raw0 >= 0 && b.i >= raw0 - 1e-6 && b.i <= up(raw0) + 1e-6;
        const i = cm >= 12 ? 0 : byRule ? up(h / cm * (12 - cm)) : Math.max(0, r4(b.i - add));
        set("H", h); set("I", i); D.wrote[x.key] = { h, i, add };
        if (res.hasInd && !x.svc && iL.length) set("M", r4(iL.reduce((s, l) => s + (l.net > 0 ? l.pend : 0), 0)));
        const li = late(x.svc ? [] : cL, "qty", "val", D.baseK), ln = late(iL, "net", "val", D.baseK), g = li || (x.svc || !(val(x.r, x.m.G) > 0) ? ln : 0);
        if (g > 0) set("G", r4(g));
        if (!(val(x.r, x.m.R) > 0) && /NOT FOUND/i.test(tx(cellAt(ws, x.r, x.m.R))) && (ln || li) > 0) set("R", r4(ln || li));
      }
      if (newStock && !x.svc) set("L", r4(what.stockOf(x.it) || 0));
      if (Object.keys(edits).length > before) n++;
    });
    A.heads.forEach(({ r, m }) => { const head = (k, f) => { const t = String(cellAt(ws, r, m[k]).v), u = f(t); if (u !== t) put(r, m[k], u); }, d1 = /\b(\d{1,2})(st)?([\s-]+)[A-Z][a-z]{2}[a-z]*-\d{4}/;
      if (newCons) { head("H", t => t.replace(/[A-Z][a-z]{2}[a-z]*-\d{4}/, mk2(tillK))); if (cm < 12) head("I", t => t.replace(d1, (a, d, s, g) => `${d}${s || ""}${g}${mk2(tillK + 1)}`)); if (res.hasInd) head("M", t => t.replace(d1, (a, d, s, g) => `${d}${s || ""}${g}${mk2(tillK + 1)}`)); }
      if (newStock) head("L", t => t.replace(d1, (a, d, s, g) => `${d}${s || ""}${g}${mk2(sK + 1)}`)); });
    D.tillK = tillK; const out = new Set();
    [D.cons, D.ind].forEach(box => Object.keys(box).forEach(k => Object.keys(box[k]).forEach(id => { if (!keys.has(id) && box[k][id] > 0) out.add(id.replace(/^N:/, "")); })));
    const few = s => [...s].slice(0, 8).join(", ") + (s.size > 8 ? " ..." : ""), L0 = newStock ? sK : A.stockK, gap = []; for (let k = D.baseK + 1; k <= tillK; k++) if (!D.cons[k]) gap.push(mk2(k));
    return { edits, side: Object.assign({}, all, { [name]: D }), n, msg: `♻️ Next FY AOP (${name}) updated` + (newCons ? `: consumption till ${mk2(tillK)}${res.hasInd ? ", pending indents" : ""}` : "") + (newStock ? `${newCons ? "," : ":"} stock as on ${what.stock.asOn}` : "") +
      ` - ${n} of ${list.length} item(s) changed; rows and columns the same.` + (newCons && !res.hasInd ? "\nℹ️ No indent file: pending indent qty and SRN kept." : "") +
      (newCons && gap.length ? `\n⚠️ No consumption found for ${gap.join(", ")}.` : "") +
      (newCons && L0 !== tillK ? `\n⚠️ Opening stock is still of the end of ${mk2(L0)} - upload the stock file as on the last day of ${mk2(tillK)}, otherwise the indent and inventory figures are not right.` : "") +
      (out.size ? `\nℹ️ ${out.size} item(s) not in this sheet left out: ${few(out)}.` : "") + (dup.size ? `\n⚠️ Same item twice in the sheet, only the first line updated: ${few(dup)}.` : "") };
  }
  window.aopFixed = { is, read, plan, side };
})();
