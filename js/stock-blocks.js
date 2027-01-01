/* ===================== BILLET STOCK FORMAT / DAILY STOCK: how big is a day's block? =====================
   01-Jan-2027 (user): from January the sheets have fewer rows (Billet Stock 22 rows a day instead of 32, Daily Stock 13 instead of 18), and rows
   may be added again. So no fixed row numbers any more: every block is measured from its own lines - sizes up to "Total", the
   "Opening Stock" table, "Monthly production". Old months (32 / 18 rows) give the same numbers as before.
   ro = row offset inside the block (title line = 0). top = sheet row of the title line. */
const sbSheet = (wb, name) => `${wb}/worksheets('${encodeURIComponent(String(name).replace(/'/g, "''"))}')`;

// rows = column A as text (first sheet row first) -> [{ top, iso, dateText, total, head, bar, mhead, period }]
function sbBilletGeom(rows) {
  const t = rows.map(r => String((Array.isArray(r) ? r[0] : r) ?? "").trim()), starts = [];
  t.forEach((s, i) => { const m = /as\s*on\s+(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/i.exec(s); if (m) starts.push({ i, text: s, iso: `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` }); });
  return starts.map((st, k) => {
    const top0 = st.i - 1, end = k + 1 < starts.length ? starts[k + 1].i - 1 : Math.min(t.length, st.i + 120);
    const find = (re, from, dflt) => { for (let i = top0 + from; i < end; i++) if (re.test(t[i])) return i - top0; return dflt; };
    const total = find(/^total$/i, 4, 23), head = find(/^opening\s*stock$/i, total + 1, total + 1), bar = find(/^monthly\s*production/i, total + 1, total + 5), mhead = find(/^opening\s*stock\s*of\b/i, total + 1, bar + 1);
    return { top: top0 + 1, iso: st.iso, dateText: st.text, total, head, bar, mhead, period: mhead + 3 };
  });
}
// vals / texts = column A -> [{ top, iso, total, period, compact }]; the line after the last size is the total line
function sbDailyGeom(vals, texts) {
  const iso = (v, x) => { if (typeof v === "number") return v > 40000 && v < 80000 ? excelSerialToISODate(v) : ""; const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(String(x ?? v ?? "").trim()); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };
  const B = []; vals.forEach((r, i) => { const d = iso(r[0], texts && texts[i] ? texts[i][0] : ""); if (d) B.push({ top: i + 1, iso: d, num: typeof r[0] === "number" }); });
  B.forEach((b, k) => {
    let i = b.top - 1 + 3; while (i < vals.length && String(vals[i][0] ?? "").trim() !== "" && !(B[k + 1] && i >= B[k + 1].top - 1)) i++;
    b.total = i - (b.top - 1);
    if (B[k + 1]) b.period = B[k + 1].top - b.top;
    else { const p = B[k - 1]; b.period = b.total + (p ? Math.min(6, Math.max(1, p.period - p.total)) : b.total === 14 ? 4 : 2); }
    b.compact = b.period - b.total < 4;      // the old sheet has 3 empty lines under the total and its days are laid out in advance
  });
  return B;
}
async function sbBilletBlocks(wb, sheetName, token, fresh) {
  const a = await graphFetch(`${sbSheet(wb, sheetName)}/range(address='A1:A2000')?$select=text`, token, fresh ? { noCache: true } : {});
  return sbBilletGeom(a.text);
}
async function sbDailyBlocks(wb, token, fresh) {
  const a = await graphFetch(`${sbSheet(wb, "Daily Stock")}/range(address='A1:A2000')?$select=values,text,formulas`, token, fresh ? { noCache: true } : {});
  const B = sbDailyGeom(a.values, a.text); B.forEach(b => { b.formula = String(a.formulas[b.top - 1][0] || "").startsWith("="); });
  return B;
}
// the new Billet Stock block carries its links in the hidden columns K:Q and its small table in S:V, and only the days made so far
// are in the sheet -> the whole A:V goes to the next day (old months: A:I and X:AA, the rest is there already)
async function sbBilletCompact(wb, sheetName, token, b) {
  const g = (await graphFetch(`${sbSheet(wb, sheetName)}/range(address='A${b.top}:K${b.top + 1}')?$select=formulas`, token)).formulas;
  return /^=.*TEXT\(\s*\$?K\$?\d+/i.test(String(g[1][0] || "")) || (b.period !== 32 && String(g[0][10] ?? "") !== "");
}
// merged cells of a compact block, from its own lines (Excel on OneDrive does not tell them)
function sbBilletMerges(b, top, formulas) {
  const A = (c1, r1, c2, r2) => `${c1}${top + r1}:${c2}${top + r2}`, L = [A("A", 0, "I", 0), A("A", 1, "I", 1), A("E", 3, "G", 3), A("A", b.total, "F", b.total), A("A", b.bar, "G", b.bar), A("D", b.head + 3, "F", b.head + 3), A("D", b.mhead + 2, "E", b.mhead + 2)];
  "ABCDHI".split("").forEach(c => L.push(A(c, 3, c, 4)));
  if (b.head + 2 < b.bar) "ABCDEFGHI".split("").forEach(c => L.push(A(c, b.head, c, b.head + 1)));
  formulas.forEach((r, ro) => {
    const m = /^=SUM\(\$?H\$?(\d+):\$?H\$?(\d+)\)$/i.exec(String(r[8] || "")); if (m && ro < b.total && +m[2] > +m[1] && +m[1] === b.top + ro) L.push(A("I", ro, "I", ro + (+m[2] - +m[1])));
    if (/^hold details$/i.test(String(r[18] || "").trim())) L.push(A("S", ro, "T", ro), A("U", ro, "V", ro));
  });
  return L;
}
const sbDailyMerges = top => [`A${top}:S${top}`, `A${top + 1}:A${top + 2}`, `U${top + 2}:V${top + 2}`].concat(["B:C", "D:E", "F:G", "H:I", "J:K", "L:M", "N:O", "P:Q", "R:S"].map(x => x.replace(/[A-Z]/g, c => c + (top + 1))));
// row heights like the day before, then the merges
async function sbFinish({ wb, sheetName, token, srcTop, destTop, nRows, merges, label }) {
  const sh = sbSheet(wb, sheetName), got = await graphBatchRead(token, Array.from({ length: nRows }, (_, r) => ({ url: `${sh}/range(address='A${srcTop + r}')/format?$select=rowHeight` }))), Q = [];
  for (let r = 0; r < nRows;) { const h = got[r] && got[r].body && got[r].body.rowHeight; let e = r; while (e + 1 < nRows && got[e + 1] && got[e + 1].body && got[e + 1].body.rowHeight === h) e++; if (typeof h === "number" && h > 0) Q.push({ method: "PATCH", url: `${sh}/range(address='A${destTop + r}:A${destTop + e}')/format`, body: { rowHeight: h } }); r = e + 1; }
  merges.forEach(a => Q.push({ method: "POST", url: `${sh}/range(address='${a}')/merge`, body: { across: false } }));
  (await graphBatchWrite(token, Q)).forEach(m => _nextDayWarn.push(`${label} ${m}`));
}
