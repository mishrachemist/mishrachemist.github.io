/* ===================== Reports → ⏱️ TAT (15-Dec-2026) =====================
   Turn-around time of the sponge iron Lumps / Fines vehicles: weighbridge In → Out ("Time Diff" of the weighbridge
   Excel the user uploads - one sheet per material, e.g. "Lumps." and "Fines."). Target 7 hours.
   Left out of the TAT:
   - a vehicle in after 5 PM (its testing is done the next day),
   - a vehicle with a debit note (SI Debit Note file - late because of the complaint): same invoice (Challan No = Invoice No),
     or the same truck no. with the invoice date = the challan date / 0-5 days before it came in,
   - a 2nd slip of a truck (In → Out under 30 minutes, e.g. 5.5 MT + 35.14 MT of one load).
   The uploaded file is kept in OneDrive (app folder TAT/); a new upload moves the older one to TAT/Old. ===== */
(function tatReport() {
  const $ = id => document.getElementById(id);
  if (!$("tatCard") || typeof AOP_ROOT === "undefined") return;
  const DIR = AOP_ROOT.replace(/\/AOP$/, "/TAT");
  let YARD_H = 12;   // vehicles over this many hours = yard full; set with the − / + buttons, saved with the yard full days
  const TARGET = 7, LATE_IN_HOUR = 17, SLIP_MIN_H = 0.5, DN_DAYS = 5;
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const MONN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const S = { name: "", at: null, rows: null, dn: null, dnErr: "", yard: null };
  const YARD = `${DIR}/yard-full-days.json`;
  const esc = v => (typeof _escH === "function" ? _escH(v) : String(v == null ? "" : v));
  const st = (cls, t) => { const el = $("tatSt"); el.className = "aovNote" + (cls ? " " + cls : ""); el.textContent = t || ""; };
  const norm = v => String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const hm = h => { if (h == null || !isFinite(h)) return "-"; const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };

  /* ---------- dates ---------- */
  function isoOf(v) {   // "01-APR-2026", "01/04/2026", a Date, or an Excel serial -> "2026-04-01"
    if (v == null || v === "") return "";
    if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if (typeof v === "number" && v > 20000) return new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10);
    const s = String(v).trim();
    let m = s.match(/^(\d{1,2})[-\/ ]([A-Za-z]{3})[A-Za-z]*[-\/ ](\d{2,4})/);
    if (m) { const mo = MON.indexOf(m[2].toUpperCase()); if (mo >= 0) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${String(mo + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
    m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
    if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
    return "";
  }
  function hoursOf(v) {   // "08:46:14" / a day fraction / "39:42:22" (Time Diff) -> hours
    if (v == null || v === "") return null;
    if (typeof v === "number") return v < 5 ? v * 24 : null;
    if (v instanceof Date) return v.getHours() + v.getMinutes() / 60 + v.getSeconds() / 3600;
    const m = String(v).trim().match(/(\d+):(\d+)(?::(\d+))?/); if (!m) return null;
    return +m[1] + +m[2] / 60 + (+m[3] || 0) / 3600;
  }
  const dayNo = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;

  /* ---------- the weighbridge workbook ---------- */
  function parse(wb) {
    const out = [];
    for (const sn of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null });
      let hr = rows.findIndex(r => r && r.some(c => /^wslip no$/i.test(String(c || "").trim())));
      if (hr < 0) continue;
      const H = rows[hr].map(c => String(c == null ? "" : c).replace(/\s+/g, " ").trim().toLowerCase());
      const col = (...names) => { for (const n of names) { const i = H.indexOf(n); if (i >= 0) return i; } return -1; };
      const C = { slip: col("wslip no"), truck: col("truck no"), inD: col("in date"), inT: col("in time"), outD: col("out date"), outT: col("out time"),
        diff: col("time diff"), party: col("party remark"), pcode: col("party"), chal: col("challan no"), chalD: col("date"), wt: col("net wt."), item: col("item name") };
      const mat = (/fine/i.test(sn) ? "Fines" : /lump/i.test(sn) ? "Lumps" : sn.replace(/[.\s]+$/, "").trim()) || sn;
      for (let r = hr + 1; r < rows.length; r++) {
        const x = rows[r]; if (!x || !x[C.slip]) continue;
        const inIso = isoOf(x[C.inD]), outIso = isoOf(x[C.outD]); if (!inIso) continue;
        const inH = hoursOf(x[C.inT]), outH = hoursOf(x[C.outT]);
        let tat = C.diff >= 0 ? hoursOf(x[C.diff]) : null;
        if (tat == null && outIso && inH != null && outH != null) tat = (dayNo(outIso) - dayNo(inIso)) * 24 + outH - inH;
        out.push({ mat, slip: String(x[C.slip]), truck: String(x[C.truck] || ""), inIso, inH, outIso, outH, tat,
          party: String((C.party >= 0 && x[C.party]) || (C.pcode >= 0 && x[C.pcode]) || ""), chal: C.chal >= 0 ? String(x[C.chal] || "") : "",
          chalIso: C.chalD >= 0 ? isoOf(x[C.chalD]) : "", wt: C.wt >= 0 && typeof x[C.wt] === "number" ? x[C.wt] : null });
      }
    }
    if (!out.length) throw new Error('no weighbridge rows found (a sheet with a "Wslip No" heading)');
    return out;
  }

  /* ---------- SI Debit Note vehicles (Desktop/Debit Note Data 26-27.xlsm: E V.No, F Invoice No, G Inv Date) ---------- */
  async function debitNotes() {
    if (S.dn) return S.dn;
    try {
      const token = await getToken();
      const wb = await resolveWorkbook(token, DEBIT_NOTE_FILE_PATH);
      const sh = await graphFetch(`${wb}/worksheets?$select=name`, token);
      const name = sh.value[0].name;
      const data = await graphFetch(`${wb}/worksheets('${encodeURIComponent(String(name).replace(/'/g, "''"))}')/range(address='A1:Q5000')?$select=values`, token);
      S.dn = (data.values || []).slice(1).filter(r => r && (r[4] || r[5]))
        .map((r, i) => ({ row: i + 2, party: String(r[1] || ""), truckRaw: String(r[4] || ""), invRaw: String(r[5] || ""), truck: norm(r[4]),
          invs: [r[5], typeof r[6] === "string" && !dnDates(r[6]).length ? r[6] : ""].map(norm).filter(Boolean),   // F (a row typed one column out has it in G)
          dates: [r[6], r[7]].flatMap(dnDates), mail: isoOf(r[16]) }));
      S.dnErr = "";
    } catch (e) { S.dn = []; S.dnErr = "Debit Note file not read (" + (e && e.message || e) + ") - debit note vehicles are not left out."; }
    return S.dn;
  }
  // the invoice date in the Debit Note file is sometimes a real date read day-for-month (2 Apr saved as 4 Feb): both are tried
  function dnDates(v) {
    if (typeof v === "number" && v > 20000) { const a = isoOf(v), d = +a.slice(8, 10), m = +a.slice(5, 7);
      return d <= 12 && d !== m ? [a, `${a.slice(0, 4)}-${String(d).padStart(2, "0")}-${String(m).padStart(2, "0")}`] : [a]; }
    const a = typeof v === "string" && /^\s*\d{1,2}[-\/.]\d{1,2}[-\/.]\d{4}/.test(v) ? isoOf(v) : ""; return a ? [a] : [];
  }
  const invSame = (a, b) => a && b && (a === b || (a.length >= 3 && b.length >= 3 && /^\d+$/.test(a.length < b.length ? a : b) && (a.length < b.length ? b.endsWith(a) : a.endsWith(b))));
  // each Debit Note line -> the weighbridge slip it belongs to:
  // 1) same truck + same invoice (Challan No), 2) same truck + in 0-5 days after the invoice date, 3) same truck + in 0-7 days before the mail date,
  // 4) same invoice (truck no. typed wrong in the file) + in 0-10 days before the mail date
  function dnAssign(rows, dn) {
    const hit = new Map(), miss = [];
    const lastIn = rows.reduce((m, r) => r.inIso > m ? r.inIso : m, ""), firstIn = rows.reduce((m, r) => !m || r.inIso < m ? r.inIso : m, "");
    for (const d of dn) {
      const same = rows.filter(r => norm(r.truck) === d.truck), days = r => d.dates.map(x => dayNo(r.inIso) - dayNo(x)).filter(n => n >= 0 && n <= DN_DAYS);
      const toMail = r => d.mail ? dayNo(d.mail) - dayNo(r.inIso) : -1;
      let t = same.find(r => d.invs.some(iv => invSame(norm(r.chal), iv)));
      if (!t) t = same.filter(r => days(r).length).sort((a, b) => Math.min(...days(a)) - Math.min(...days(b)))[0];
      if (!t) t = same.filter(r => toMail(r) >= 0 && toMail(r) <= 7).sort((a, b) => toMail(a) - toMail(b))[0];
      if (!t) t = rows.filter(r => d.invs.some(iv => norm(r.chal) === iv) && toMail(r) >= 0 && toMail(r) <= 10)[0];
      const near = d.dates.filter(x => d.mail && dayNo(d.mail) - dayNo(x) >= 0 && dayNo(d.mail) - dayNo(x) <= 15);   // the real invoice date: just before the mail
      if (t) hit.set(t, d); else miss.push(Object.assign({ outside: !!d.mail && (d.mail < firstIn || (d.mail > lastIn && (near.length ? near.every(x => x > lastIn) : dayNo(d.mail) - dayNo(lastIn) > 7))) }, d));
    }
    return { hit, miss };
  }

  /* ---------- OneDrive ---------- */
  async function list() {
    const token = await getToken(); if (!token) throw new Error("sign in first");
    const r = await fetch(`${DIR}:/children?$select=name,lastModifiedDateTime,file&$top=200`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error("OneDrive " + r.status);
    return ((await r.json()).value || []).filter(x => x.file && /\.xls[xm]?$/i.test(x.name)).sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)));
  }
  async function upload(file) {
    const token = await getToken(); if (!token) throw new Error("sign in first");
    st("", "Uploading " + file.name + "…");
    const r = await fetch(`${DIR}/${encodeURIComponent(file.name)}:/content`, { method: "PUT", headers: { Authorization: "Bearer " + token }, body: file });
    if (!r.ok) throw new Error("upload failed (" + r.status + ")");
    let moved = 0;
    try { const olds = (await list()).map(x => x.name).filter(n => n !== file.name); if (olds.length && typeof aopArchive === "function") moved = await aopArchive(DIR, olds); } catch (e) {}
    S.at = null; S.name = "";
    return moved;
  }

  /* ---------- yard full days (OneDrive TAT/yard-full-days.json, same on every phone) ---------- */
  async function yardLoad(force) {
    if (S.yard && !force) return S.yard;
    const token = await getToken();
    const r = await fetch(`${YARD}:/content`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    const j = r.ok ? await r.json().catch(() => ({})) : {};
    S.yard = (j.days || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    if (+j.hours > TARGET) YARD_H = +j.hours;
    $("tatYardH").value = YARD_H;
    yardShow(); return S.yard;
  }
  async function yardSave() {
    const token = await getToken();
    const r = await fetch(`${YARD}:/content`, { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ days: S.yard, hours: YARD_H, at: new Date().toISOString() }) });
    if (!r.ok) throw new Error("not saved (" + r.status + ")");
  }
  function yardShow() {
    const y = S.yard || [], all = S.all || [];
    $("tatYardCnt").textContent = y.length ? `(${y.length} day${y.length > 1 ? "s" : ""})` : "";
    $("tatYardList").innerHTML = y.map(d => { const n = all.filter(r => r.why === "Yard full" && r.inIso === d).length;
      return `<span class="aovNote" style="border:1px solid #ccc;border-radius:14px;padding:3px 8px">${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)} · ${n} vehicle(s) <button type="button" data-yarddel="${d}" style="border:0;background:none;color:#b91c1c;font-weight:700">✕</button></span>`; }).join("");
  }

  /* ---------- open + show ---------- */
  async function open(force) {
    st("", "Reading…");
    try {
      const files = await list();
      if (!files.length) { $("tatInfo").textContent = ""; st("aovWarn", "No TAT file yet - tap 📥 Upload TAT Excel."); render(null); return; }
      const f = files[0];
      if (force || S.name !== f.name || S.at !== f.lastModifiedDateTime || !S.rows) {
        const token = await getToken();
        const r = await fetch(`${DIR}/${encodeURIComponent(f.name)}:/content`, { headers: { Authorization: "Bearer " + token } });
        if (!r.ok) throw new Error(f.name + " not readable (" + r.status + ")");
        S.rows = parse(XLSX.read(new Uint8Array(await r.arrayBuffer()), { type: "array" }));
        S.name = f.name; S.at = f.lastModifiedDateTime;
      }
      if (force) { S.dn = null; S.yard = null; }
      const dn = await debitNotes();
      await yardLoad();
      $("tatInfo").textContent = `📄 ${S.name} · ${S.rows.length} vehicle slip(s)`;
      render(classify(S.rows, dn));
      if (S.dnErr) st("aovWarn", S.dnErr);
      else { const out = S.dnMiss.filter(d => d.outside).length, nf = S.dnMiss.filter(d => !d.outside);
        st(nf.length ? "aovWarn" : "", `Debit Note file: ${dn.length - S.dnMiss.length} of ${dn.length} lines found on the weighbridge - ${S.dnHit} slip(s) left out of the TAT` +
          (out ? ` · ${out} line(s) are from dates outside this file` : "") + (nf.length ? ` · ⚠️ not found: ` + nf.map(d => `row ${d.row} ${d.truckRaw} (${d.invRaw})`).join(", ") : "")); }
    } catch (e) { st("err", "TAT: " + (e && e.message || e)); }
  }
  function classify(rows, dn) {
    const A = dnAssign(rows, dn); S.dnMiss = A.miss; S.dnHit = A.hit.size;
    return rows.map(r => {
      let why = "";
      if (A.hit.has(r)) why = "Debit note";
      else if (r.tat != null && r.tat < SLIP_MIN_H) why = "2nd slip";
      else if (r.inH != null && r.inH >= LATE_IN_HOUR) why = "In after 5 PM";
      else if (r.tat == null) why = "No time";
      else if (r.tat > YARD_H) why = `Yard full (over ${YARD_H} h)`;
      else if (r.tat > TARGET && S.yard && S.yard.includes(r.inIso)) why = "Yard full";
      return Object.assign({}, r, { why, mk: r.inIso.slice(0, 7) });
    }).sort((a, b) => (a.inIso + hm(a.inH)).localeCompare(b.inIso + hm(b.inH)));
  }
  const pc = v => v == null ? "-" : (Math.round(v * 10) / 10) + "%";
  const mLabel = mk => MONN[+mk.slice(5, 7) - 1] + "-" + mk.slice(2, 4);
  function stats(list) {
    const c = list.filter(r => !r.why), late = c.filter(r => r.tat > TARGET);
    const ex = k => list.filter(r => r.why === k).length;
    return { n: list.length, c: c.length, avg: c.length ? c.reduce((s, r) => s + r.tat, 0) / c.length : null, late: late.length,
      pct: c.length ? (c.length - late.length) / c.length * 100 : null, x5: ex("In after 5 PM"), xdn: ex("Debit note"), xs: ex("2nd slip") + ex("No time"), xy: ex("Yard full") + ex(`Yard full (over ${YARD_H} h)`) };
  }
  function render(all) {
    S.all = all;
    if (!all) { $("tatSum").innerHTML = $("tatTable").innerHTML = $("tatLate").innerHTML = $("tatEx").innerHTML = ""; return; }
    const mats = [...new Set(all.map(r => r.mat))].sort((a, b) => (a === "Lumps" ? 0 : a === "Fines" ? 1 : 2) - (b === "Lumps" ? 0 : b === "Fines" ? 1 : 2)), months = [...new Set(all.map(r => r.mk))].sort();
    const BOTH = mats.length > 1 ? mats.join(" + ") : "";
    $("tatSum").innerHTML = `<div class="aovSum cvpSum">` + (BOTH ? [BOTH] : []).concat(mats).map(m => { const s = stats(m === BOTH ? all : all.filter(r => r.mat === m));
      return `<div><small>${esc(m)} · ${s.c} of ${s.n} vehicles counted</small><b>${hm(s.avg)} h</b><small>avg TAT</small>` +
        `<small style="color:#15803d;font-weight:700">✅ Within ${TARGET} h: ${pc(s.pct)} (${s.c - s.late})</small><small style="color:#b91c1c;font-weight:700">⏰ Over ${TARGET} h: ${pc(s.pct == null ? null : 100 - s.pct)} (${s.late})</small></div>`; }).join("") +
      (() => { const s = stats(all); return `<div><small>Left out</small><b>${s.x5 + s.xdn + s.xs + s.xy}</b><small>after 5 PM ${s.x5} · debit note ${s.xdn} · 2nd slip ${s.xs}${s.xy ? " · yard full " + s.xy : ""}</small><small>Yard full = no space in the yard: every vehicle over ${YARD_H} h${S.yard && S.yard.length ? " + over " + TARGET + " h on the 🚧 days" : ""}</small></div>`; })() + `</div>`;
    const td = v => `<td style="text-align:right">${v}</td>`;
    const row = (label, mat, s, bold) => `<tr${bold ? ' style="font-weight:700"' : ""}><th>${label}</th><td>${esc(mat)}</td>${td(s.c + " / " + s.n)}${td(s.x5)}${td(s.xdn)}${td(s.xs)}${td(s.xy)}${td(`<b>${hm(s.avg)}</b>`)}${td(s.c - s.late)}${td(`<b style="color:#15803d">${pc(s.pct)}</b>`)}${td(s.late)}${td(`<b style="color:#b91c1c">${pc(s.pct == null ? null : 100 - s.pct)}</b>`)}</tr>`;
    let body = "";
    const both = (label, list, bold) => row(label, BOTH, stats(list)).replace("<tr>", '<tr style="background:rgba(234,88,12,.08);font-weight:700">');
    months.forEach(mk => { mats.forEach((m, i) => { body += row(i ? "" : mLabel(mk), m, stats(all.filter(r => r.mk === mk && r.mat === m))); });
      if (BOTH) body += both("", all.filter(r => r.mk === mk)); });
    mats.forEach((m, i) => { body += row(i ? "" : "Total", m, stats(all.filter(r => r.mat === m)), true); });
    if (BOTH) body += both("", all);
    $("tatTable").innerHTML = `<table class="matrixTable"><thead><tr><th>Month</th><th>Material</th><th>Counted / all</th><th>After 5 PM</th><th>Debit note</th><th>2nd slip</th><th>Yard full</th><th>Avg TAT (h:mm)</th><th>Within ${TARGET} h</th><th>% within</th><th>Over ${TARGET} h</th><th>% over</th></tr></thead><tbody>${body}</tbody></table>`;
    const ms = $("tatMonth"), mt = $("tatMat"), keepM = ms.value, keepT = mt.value;
    ms.innerHTML = `<option value="">All months</option>` + months.map(mk => `<option value="${mk}">${mLabel(mk)}</option>`).join("");
    mt.innerHTML = `<option value="">Lumps + Fines</option>` + mats.map(m => `<option>${esc(m)}</option>`).join("");
    if ([...ms.options].some(o => o.value === keepM)) ms.value = keepM; if ([...mt.options].some(o => o.value === keepT)) mt.value = keepT;
    lists();
    if (S.yard) yardShow();
  }
  function lists() {
    const all = S.all || [], m = $("tatMonth").value, t = $("tatMat").value;
    const pick = all.filter(r => (!m || r.mk === m) && (!t || r.mat === t));
    const dt = r => r.inIso.slice(8, 10) + "-" + r.inIso.slice(5, 7) + "-" + r.inIso.slice(2, 4);
    const line = (r, last) => `<tr><td>${dt(r)}</td><td>${esc(r.mat)}</td><td>${esc(r.truck)}</td><td title="${esc(r.party)}">${esc(r.party.length > 24 ? r.party.slice(0, 22) + "…" : r.party)}</td><td>${hm(r.inH)}</td><td>${r.outIso ? r.outIso.slice(8, 10) + "-" + r.outIso.slice(5, 7) + " " + hm(r.outH) : "-"}</td><td style="text-align:right"><b>${hm(r.tat)}</b></td>${last}</tr>`;
    const late = pick.filter(r => !r.why && r.tat > TARGET).sort((a, b) => b.tat - a.tat);
    $("tatLate").innerHTML = late.length ? `<div class="aovNote">${late.length} vehicle(s) over ${TARGET} h</div><table class="matrixTable tatList"><thead><tr><th>In date</th><th>Material</th><th>Truck</th><th>Party</th><th>In</th><th>Out</th><th>TAT</th></tr></thead><tbody>` +
      late.map(r => line(r, "")).join("") + `</tbody></table>` : `<div class="aovNote">No vehicle over ${TARGET} h.</div>`;
    const ex = pick.filter(r => r.why);
    $("tatEx").innerHTML = ex.length ? `<details><summary>Left out of the TAT: ${ex.length} vehicle(s)</summary><table class="matrixTable tatList"><thead><tr><th>In date</th><th>Material</th><th>Truck</th><th>Party</th><th>In</th><th>Out</th><th>TAT</th><th>Why</th></tr></thead><tbody>` +
      ex.map(r => line(r, `<td>${esc(r.why)}</td>`)).join("") + `</tbody></table></details>` : "";
  }

  /* ---------- wiring ---------- */
  $("tatUploadBtn").addEventListener("click", () => { $("tatFile").value = ""; $("tatFile").click(); });
  $("tatFile").addEventListener("change", async () => {
    const f = $("tatFile").files && $("tatFile").files[0]; if (!f) return;
    try {
      parse(XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: "array" }));   // check it first
      const moved = await upload(f);
      await open(true);
      if (moved) st("ok", `${f.name} uploaded - the older TAT file moved to OneDrive TAT/Old.`);
    } catch (e) { st("err", "Upload: " + (e && e.message || e)); }
  });
  $("tatRefresh").addEventListener("click", () => open(true));
  $("tatYardAdd").addEventListener("click", async () => {
    const d = $("tatYardDate").value; if (!d) return;
    try { await yardLoad(); if (!S.yard.includes(d)) { S.yard = S.yard.concat(d).sort(); await yardSave(); } $("tatYardDate").value = ""; if (S.rows) render(classify(S.rows, S.dn || [])); yardShow(); }
    catch (e) { st("err", "Yard full day: " + (e && e.message || e)); }
  });
  let yardHTimer = 0;
  function yardHSet(v) {
    v = Math.round(Math.min(72, Math.max(TARGET + 1, +v || 12)) * 2) / 2;
    YARD_H = v; $("tatYardH").value = v;
    if (S.rows) render(classify(S.rows, S.dn || []));
    $("tatYardHSt").textContent = "saving…";
    clearTimeout(yardHTimer);
    yardHTimer = setTimeout(async () => {
      try { if (!S.yard) await yardLoad(); YARD_H = v; $("tatYardH").value = v; await yardSave(); $("tatYardHSt").textContent = "✓ saved"; }
      catch (e) { $("tatYardHSt").textContent = "not saved: " + (e && e.message || e); }
    }, 900);
  }
  $("tatYardHMinus").addEventListener("click", () => yardHSet(YARD_H - 1));
  $("tatYardHPlus").addEventListener("click", () => yardHSet(YARD_H + 1));
  $("tatYardH").addEventListener("change", () => yardHSet($("tatYardH").value));
  $("tatYardList").addEventListener("click", async ev => {
    const b = ev.target.closest("[data-yarddel]"); if (!b) return;
    try { S.yard = S.yard.filter(x => x !== b.dataset.yarddel); await yardSave(); if (S.rows) render(classify(S.rows, S.dn || [])); yardShow(); }
    catch (e) { st("err", "Yard full day: " + (e && e.message || e)); }
  });
  $("tatMonth").addEventListener("change", lists);
  $("tatMat").addEventListener("change", lists);
  document.querySelectorAll('[data-subreport="tat"]').forEach(b => b.addEventListener("click", () => open(false)));
  window._tatTest = { parse, classify, stats, isoOf, hoursOf };
})();
