/* ===================== Reports → ⏱️ TAT (15-Dec-2026) =====================
   Turn-around time of the sponge iron Lumps / Fines vehicles: weighbridge In → Out ("Time Diff" of the weighbridge
   Excel the user uploads - one sheet per material, e.g. "Lumps." and "Fines."). Target 7 hours.
   Left out of the TAT:
   - (16-Dec-2026) a vehicle in after 5 PM or before 8 AM is NOT left out: its TAT is counted from 8 AM (the next
     morning / the same morning), so it should be tested by 3 PM unless it has a proper reason (debit note, yard full);
     one that was tested at night (out before that 8 AM) is counted with its real weighbridge time ("tested at night"),
   - a vehicle with a debit note (SI Debit Note file - late because of the complaint): same invoice (Challan No = Invoice No),
     or the same truck no. with the invoice date = the challan date / 0-5 days before it came in,
   - a 2nd slip of a truck (In → Out under 30 minutes, e.g. 5.5 MT + 35.14 MT of one load).
   The weighbridge Excel is read straight from the laptop's OneDrive (newest "TAT…" Excel, Desktop first) - no upload. ===== */
(function tatReport() {
  const $ = id => document.getElementById(id);
  if (!$("tatCard") || typeof AOP_ROOT === "undefined") return;
  const DIR = AOP_ROOT.replace(/\/AOP$/, "/TAT");
  const YB = "Yard full / vehicle breakdown";   // the reason for the yard rule (hours, or a 🚧 day)
  let YARD_H = 15;   // vehicles over this many hours = yard full / vehicle breakdown (base 15 h); − / + buttons, saved in OneDrive TAT/yard-rule.json
  const TARGET = 7, LATE_IN_HOUR = 17, EARLY_IN_HOUR = 8, SLIP_MIN_H = 0.5, DN_DAYS = 5;
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const MONN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const S = { name: "", at: null, rows: null, dn: null, dnErr: "", yard: null };
  const YARD = `${DIR}/yard-rule.json`;   // new file (15-Dec-2026): starts again at the 15 h base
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
        .map((r, i) => ({ row: i + 2, party: String(r[1] || ""), truckRaw: String(r[4] || ""), invRaw: String((typeof r[5] === "number" && !Number.isInteger(r[5]) && r[6] ? r[6] : r[5]) || ""), truck: norm(r[4]),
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

  /* ---------- the weighbridge Excel on the laptop (OneDrive) ---------- */
  // No upload (15-Dec-2026): the file stays on the laptop (OneDrive Desktop) - the newest Excel whose name starts with "TAT"
  // (e.g. TAT_APR-NOV26.xlsx) is read from there; looked for on the Desktop first, then anywhere in OneDrive.
  const G = "https://graph.microsoft.com/v1.0/me/drive";
  // 16-Dec-2026: a report downloaded from this tile (TAT_Report_….xlsx) is never read as the weighbridge file
  const isTat = x => x && x.file && /^tat(?![a-z])/i.test(x.name) && !/^tat[\s_-]*report/i.test(x.name) && /\.xls[xm]?$/i.test(x.name) && !/\/Apps\//i.test((x.parentReference && x.parentReference.path) || "");
  async function list() {
    const token = await getToken(); if (!token) throw new Error("sign in first");
    const sel = "$select=id,name,lastModifiedDateTime,file,parentReference&$top=200";
    const get = async url => { const r = await fetch(url, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      if (r.status === 404) return []; if (!r.ok) throw new Error("OneDrive " + r.status); return ((await r.json()).value || []).filter(isTat); };
    // 16-Dec-2026: the Desktop's own file list first - OneDrive search can still show a renamed / deleted file for hours
    let f = await get(`${G}/root:/Desktop:/children?${sel.replace("$top=200", "$top=999")}`);
    if (!f.length) f = await get(`${G}/root:/Desktop:/search(q='TAT')?${sel}`);
    if (!f.length) f = await get(`${G}/root/search(q='TAT')?${sel}`);
    return f.sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)));
  }
  const where = f => { const p = ((f.parentReference && f.parentReference.path) || "").replace(/^.*?root:\/?/, ""); return (p ? p + "/" : "") + f.name; };

  /* ---------- yard full / breakdown hours (OneDrive TAT/yard-rule.json, same on every phone) ---------- */
  async function yardLoad(force) {
    if (S.yard && !force) return S.yard;
    const token = await getToken();
    const r = await fetch(`${YARD}:/content`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    const j = r.ok ? await r.json().catch(() => ({})) : {};
    S.yard = [];   // the 🚧 yard full days list was taken out (15-Dec-2026) - only the hours rule is left
    if (+j.hours > TARGET) YARD_H = +j.hours;
    $("tatYardH").value = YARD_H;
    return S.yard;
  }
  async function yardSave() {
    const token = await getToken();
    const r = await fetch(`${YARD}:/content`, { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ days: S.yard, hours: YARD_H, at: new Date().toISOString() }) });
    if (!r.ok) throw new Error("not saved (" + r.status + ")");
  }

  /* ---------- open + show ---------- */
  async function open(force) {
    st("", "Reading…");
    try {
      const files = await list();
      if (!files.length) { $("tatInfo").textContent = ""; st("aovWarn", 'TAT Excel not found in OneDrive - keep it on the laptop Desktop with a name starting with "TAT" (e.g. TAT_APR-NOV26.xlsx).'); render(null); return; }
      if (force || !S.rows || S.id !== files[0].id || S.at !== files[0].lastModifiedDateTime) {
        const token = await getToken(); let err = "";
        for (const f of files.slice(0, 5)) {   // the newest one that is a weighbridge sheet
          try {
            const r = await fetch(`${G}/items/${f.id}/content`, { headers: { Authorization: "Bearer " + token } });
            if (!r.ok) throw new Error("not readable (" + r.status + ")");
            S.rows = parse(XLSX.read(new Uint8Array(await r.arrayBuffer()), { type: "array" }));
            S.name = where(f); S.id = f.id; S.at = f.lastModifiedDateTime; err = ""; break;
          } catch (e) { err = err || f.name + ": " + (e && e.message || e); }
        }
        if (err) throw new Error(err);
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
      const dnl = A.hit.get(r);
      if (dnl) why = "Debit note";
      // came in 5 PM - 8 AM: the clock starts at 8 AM (weighbridge time minus the night wait);
      // 16-Dec-2026: out before that 8 AM = tested at night → its real weighbridge time is the TAT (was 0 h before)
      const nightIn = r.inH != null && (r.inH >= LATE_IN_HOUR || r.inH < EARLY_IN_HOUR);
      const wait = !nightIn ? 0 : r.inH >= LATE_IN_HOUR ? 24 - r.inH + EARLY_IN_HOUR : EARLY_IN_HOUR - r.inH;
      const wb = r.tat, nt = nightIn && wb != null && wb < wait, night = nightIn && !nt;
      const tat = wb == null ? null : nt ? wb : Math.max(0, wb - wait);
      if (!dnl && wb != null && wb < SLIP_MIN_H) why = "2nd slip";
      else if (!dnl && tat == null) why = "No time";
      else if (!dnl && tat > YARD_H) why = YB;
      return Object.assign({}, r, { why, night, nt, wb, tat, dnInv: dnl ? dnl.invRaw : "", mk: r.inIso.slice(0, 7) });
    }).sort((a, b) => a.inIso.localeCompare(b.inIso) || (a.inH || 0) - (b.inH || 0));
  }
  const pc = v => v == null ? "-" : (Math.round(v * 10) / 10) + "%";
  const mLabel = mk => MONN[+mk.slice(5, 7) - 1] + "-" + mk.slice(2, 4);
  function stats(list) {
    const c = list.filter(r => !r.why), late = c.filter(r => r.tat > TARGET);
    const ex = k => list.filter(r => r.why === k).length;
    return { n: list.length, c: c.length, avg: c.length ? c.reduce((s, r) => s + r.tat, 0) / c.length : null, late: late.length,
      pct: c.length ? (c.length - late.length) / c.length * 100 : null, x5: c.filter(r => r.night || r.nt).length, xdn: ex("Debit note"), xs: ex("2nd slip") + ex("No time"), xy: ex(YB) };
  }
  function render(all) {
    S.all = all;
    if (!all) { $("tatSum").innerHTML = $("tatTable").innerHTML = $("tatLate").innerHTML = $("tatEx").innerHTML = ""; return; }
    const mats = [...new Set(all.map(r => r.mat))].sort((a, b) => (a === "Lumps" ? 0 : a === "Fines" ? 1 : 2) - (b === "Lumps" ? 0 : b === "Fines" ? 1 : 2)), months = [...new Set(all.map(r => r.mk))].sort();
    const BOTH = mats.length > 1 ? mats.join(" + ") : "";
    $("tatSum").innerHTML = `<div class="aovSum cvpSum">` + (BOTH ? [BOTH] : []).concat(mats).map(m => { const s = stats(m === BOTH ? all : all.filter(r => r.mat === m));
      return `<div><small>${esc(m)} · ${s.c} of ${s.n} vehicles counted</small><b>${hm(s.avg)} h</b><small>avg TAT</small>` +
        `<small style="color:#15803d;font-weight:700">✅ Within ${TARGET} h: ${pc(s.pct)} (${s.c - s.late})</small><small style="color:#b91c1c;font-weight:700">⏰ Over ${TARGET} h: ${pc(s.pct == null ? null : 100 - s.pct)} (${s.late})</small></div>`; }).join("") +
      (() => { const s = stats(all); return `<div><small>Left out</small><b>${s.xdn + s.xs + s.xy}</b><small>debit note ${s.xdn} · 2nd slip ${s.xs}${s.xy ? " · yard full / breakdown " + s.xy : ""}</small><small>Yard full / vehicle breakdown = every vehicle over ${YARD_H} h (TAT time)</small><small>🌙 ${s.x5} night vehicle(s) (in 5 PM - 8 AM): TAT from 8 AM, or the real time if tested at night</small></div>`; })() + `</div>`;
    const td = v => `<td style="text-align:right">${v}</td>`;
    const row = (label, mat, s, bold) => `<tr${bold ? ' style="font-weight:700"' : ""}><th>${label}</th><td>${esc(mat)}</td>${td(s.c + " / " + s.n)}${td(s.x5)}${td(s.xdn)}${td(s.xs)}${td(s.xy)}${td(`<b>${hm(s.avg)}</b>`)}${td(s.c - s.late)}${td(`<b style="color:#15803d">${pc(s.pct)}</b>`)}${td(s.late)}${td(`<b style="color:#b91c1c">${pc(s.pct == null ? null : 100 - s.pct)}</b>`)}</tr>`;
    let body = "";
    const both = (label, list, bold) => row(label, BOTH, stats(list)).replace("<tr>", '<tr style="background:rgba(234,88,12,.08);font-weight:700">');
    months.forEach(mk => { mats.forEach((m, i) => { body += row(i ? "" : mLabel(mk), m, stats(all.filter(r => r.mk === mk && r.mat === m))); });
      if (BOTH) body += both("", all.filter(r => r.mk === mk)); });
    mats.forEach((m, i) => { body += row(i ? "" : "Total", m, stats(all.filter(r => r.mat === m)), true); });
    if (BOTH) body += both("", all);
    $("tatTable").innerHTML = `<table class="matrixTable"><thead><tr><th>Month</th><th>Material</th><th>Counted / all</th><th>🌙 Night in (5 PM - 8 AM)</th><th>Debit note</th><th>2nd slip</th><th>Yard full / breakdown</th><th>Avg TAT (h:mm)</th><th>Within ${TARGET} h</th><th>% within</th><th>Over ${TARGET} h</th><th>% over</th></tr></thead><tbody>${body}</tbody></table>`;
    const ms = $("tatMonth"), mt = $("tatMat"), keepM = ms.value, keepT = mt.value;
    ms.innerHTML = `<option value="">All months</option>` + months.map(mk => `<option value="${mk}">${mLabel(mk)}</option>`).join("");
    mt.innerHTML = `<option value="">Lumps + Fines</option>` + mats.map(m => `<option>${esc(m)}</option>`).join("");
    if ([...ms.options].some(o => o.value === keepM)) ms.value = keepM; if ([...mt.options].some(o => o.value === keepT)) mt.value = keepT;
    lists();
  }
  function lists() {
    const all = S.all || [], m = $("tatMonth").value, t = $("tatMat").value;
    const pick = all.filter(r => (!m || r.mk === m) && (!t || r.mat === t));
    const dt = r => r.inIso.slice(8, 10) + "-" + r.inIso.slice(5, 7) + "-" + r.inIso.slice(2, 4);
    const line = (r, last) => `<tr><td>${dt(r)}</td><td>${esc(r.mat)}</td><td>${esc(r.truck)}</td><td title="${esc(r.party)}">${esc(r.party.length > 24 ? r.party.slice(0, 22) + "…" : r.party)}</td><td>${r.night || r.nt ? "🌙 " : ""}${hm(r.inH)}</td><td>${r.outIso ? r.outIso.slice(8, 10) + "-" + r.outIso.slice(5, 7) + " " + hm(r.outH) : "-"}</td><td style="text-align:right"><b>${hm(r.tat)}</b></td>${last}</tr>`;
    const late = pick.filter(r => !r.why && r.tat > TARGET).sort((a, b) => b.tat - a.tat);
    $("tatLate").innerHTML = late.length ? `<div class="aovNote">${late.length} vehicle(s) over ${TARGET} h</div><table class="matrixTable tatList"><thead><tr><th>In date</th><th>Material</th><th>Truck</th><th>Party</th><th>In</th><th>Out</th><th>TAT</th></tr></thead><tbody>` +
      late.map(r => line(r, "")).join("") + `</tbody></table>` : `<div class="aovNote">No vehicle over ${TARGET} h.</div>`;
    const ex = pick.filter(r => r.why);
    $("tatEx").innerHTML = ex.length ? `<details><summary>Left out of the TAT: ${ex.length} vehicle(s)</summary><table class="matrixTable tatList"><thead><tr><th>In date</th><th>Material</th><th>Truck</th><th>Party</th><th>In</th><th>Out</th><th>TAT</th><th>Why</th></tr></thead><tbody>` +
      ex.map(r => line(r, `<td>${esc(r.why)}</td>`)).join("") + `</tbody></table></details>` : "";
  }

  /* ---------- ⬇️ the whole report: Excel / PDF, every vehicle with its remark ---------- */
  const REMARK = {
    "Debit note": "Out of TAT - debit note (complaint)",
    "2nd slip": "Out of TAT - 2nd slip of the same load",
    "No time": "Out of TAT - no out time",
  };
  REMARK[YB] = "Out of TAT - yard full / vehicle breakdown";
  function remarkOf(r) {
    if (r.why) return REMARK[r.why] + (r.why === "Debit note" && r.dnInv ? ` (Inv ${r.dnInv})` : "");
    return (r.tat > TARGET ? `Late - over ${TARGET} h` : `Within ${TARGET} h`) + (r.night ? " (from 8 AM)" : r.nt ? " (tested at night)" : "");
  }
  const tod = h => { const t = hm(h); return /^\d:/.test(t) ? "0" + t : t; };   // time of day as 07:33
  const dmy = iso => iso ? iso.slice(8, 10) + "-" + iso.slice(5, 7) + "-" + iso.slice(0, 4) : "";
  function reportData() {
    const all = S.all; if (!all || !all.length) throw new Error("open the TAT file first");
    const mats = [...new Set(all.map(r => r.mat))].sort((a, b) => (a === "Lumps" ? 0 : a === "Fines" ? 1 : 2) - (b === "Lumps" ? 0 : b === "Fines" ? 1 : 2));
    const BOTH = mats.length > 1 ? mats.join(" + ") : "", months = [...new Set(all.map(r => r.mk))].sort();
    const line = (label, mat, s) => [label, mat, s.n, s.x5, s.xdn, s.xs, s.xy, s.c, hm(s.avg), s.c - s.late, pc(s.pct), s.late, pc(s.pct == null ? null : 100 - s.pct)];
    const sum = [];
    months.forEach(mk => { mats.forEach((m, i) => sum.push(line(i ? "" : mLabel(mk), m, stats(all.filter(r => r.mk === mk && r.mat === m)))));
      if (BOTH) sum.push(line("", BOTH, stats(all.filter(r => r.mk === mk)))); });
    mats.forEach((m, i) => sum.push(line(i ? "" : "Total", m, stats(all.filter(r => r.mat === m)))));
    if (BOTH) sum.push(line("", BOTH, stats(all)));
    const head = ["Month", "Material", "All vehicles", "Night in (5 PM - 8 AM)", "Debit note", "2nd slip", "Yard full / breakdown", "Counted", "Avg TAT (h:mm)", `Within ${TARGET} h`, "% within", `Over ${TARGET} h`, "% over"];
    const vhead = ["S.No", "In date", "In time", "Out date", "Out time", "Material", "Wslip No", "Truck No", "Party", "Challan No", "WB time", "TAT (h:mm)", "In TAT", "Remarks"];
    const veh = all.map((r, i) => [i + 1, dmy(r.inIso), tod(r.inH), dmy(r.outIso), tod(r.outH), r.mat, r.slip, r.truck, r.party, r.chal, hm(r.wb), hm(r.tat), r.why ? "No" : "Yes", remarkOf(r)]);
    const range = mLabel(months[0]) + (months.length > 1 ? " to " + mLabel(months[months.length - 1]) : "");
    const notes = [`Target ${TARGET} h (weighbridge In to Out). A vehicle in after 5 PM or before 8 AM: TAT counted from 8 AM ("from 8 AM" in the remarks), or its real weighbridge time if it was tested at night (out before 8 AM, "tested at night"); WB time = weighbridge In to Out.`,
      "Out of TAT: debit note vehicles (late because of the complaint), 2nd slip of a load (under 30 min),",
      `and yard full / vehicle breakdown: every vehicle over ${YARD_H} h of TAT.`,
      "% within / % over are of the counted vehicles only."];
    return { head, sum, vhead, veh, range, notes, file: `TAT_Report_${range.replace(/\s+/g, "_")}` };
  }
  function xls() {
    try {
      const D = reportData(), wb = XLSX.utils.book_new();
      const s1 = XLSX.utils.aoa_to_sheet([[`TAT Report - Sponge Iron Lumps / Fines (${D.range})`], [`From ${S.name}`], [], D.head].concat(D.sum, [[]], D.notes.map(n => [n])));
      s1["!cols"] = [10, 16, 12, 13, 11, 9, 20, 10, 14, 11, 10, 11, 10].map(w => ({ wch: w }));
      s1["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }];
      const s2 = XLSX.utils.aoa_to_sheet([D.vhead].concat(D.veh));
      s2["!cols"] = [6, 11, 8, 11, 8, 8, 13, 13, 36, 18, 11, 10, 7, 52].map(w => ({ wch: w }));
      s2["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: D.veh.length, c: 13 } }) };
      XLSX.utils.book_append_sheet(wb, s1, "Summary");
      XLSX.utils.book_append_sheet(wb, s2, "Vehicles");
      XLSX.writeFile(wb, D.file + ".xlsx");
    } catch (e) { st("err", "Excel: " + (e && e.message || e)); }
  }
  function pdf() {
    try {
      const D = reportData(), { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
      const pw = doc.internal.pageSize.getWidth(), M = 28, NAVY = [31, 56, 100], GOLD = [201, 162, 39], MUTED = [105, 112, 125];
      const L1 = v => String(v == null ? "" : v).replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "").trim();
      let y = 42;
      doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.setTextColor(...NAVY);
      doc.text(L1(`TAT Report - Sponge Iron Lumps / Fines (${D.range})`), M, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
      doc.text(L1(`From ${S.name} - weighbridge In to Out, target ${TARGET} h`), M, y + 15);
      doc.setDrawColor(...GOLD); doc.setLineWidth(1.2); doc.line(M, y + 23, pw - M, y + 23);
      y += 36;
      const both = D.sum.map(r => /\+/.test(r[1]));
      doc.autoTable({ startY: y, head: [D.head], body: D.sum.map(r => r.map(L1)), theme: "grid", margin: { left: M, right: M, bottom: 30 },
        styles: { fontSize: 8.2, cellPadding: 3, lineColor: [154, 165, 184], lineWidth: 0.4, halign: "right", valign: "middle" },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold", halign: "center" }, columnStyles: { 0: { halign: "left", fontStyle: "bold" }, 1: { halign: "left" } },
        didParseCell: c => { if (c.section !== "body") return;
          if (both[c.row.index]) { c.cell.styles.fillColor = [253, 236, 222]; c.cell.styles.fontStyle = "bold"; }
          if (String(D.sum[c.row.index][0]) === "Total" || (c.row.index > 0 && D.sum.slice(0, c.row.index + 1).some(r => r[0] === "Total"))) c.cell.styles.fontStyle = "bold";
          if (c.column.index === 10) c.cell.styles.textColor = [21, 128, 61]; if (c.column.index === 12) c.cell.styles.textColor = [185, 28, 28]; } });
      y = doc.lastAutoTable.finalY + 14;
      doc.setFontSize(8.6); doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal");
      D.notes.forEach(n => { doc.text(L1(n), M, y); y += 11; });
      doc.addPage(); y = 40;
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text("Vehicle-wise list with remarks", M, y); y += 6;
      doc.autoTable({ startY: y, head: [D.vhead], body: D.veh.map(r => r.map(L1)), theme: "grid", margin: { left: M, right: M, bottom: 30 },
        styles: { fontSize: 7.4, cellPadding: 2.4, lineColor: [154, 165, 184], lineWidth: 0.3, valign: "middle", overflow: "linebreak" },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" }, alternateRowStyles: { fillColor: [238, 242, 248] },
        columnStyles: { 0: { cellWidth: 26, halign: "right" }, 1: { cellWidth: 52 }, 2: { cellWidth: 34 }, 3: { cellWidth: 52 }, 4: { cellWidth: 34 }, 5: { cellWidth: 36 },
          6: { cellWidth: 56 }, 7: { cellWidth: 58 }, 8: { cellWidth: 112 }, 9: { cellWidth: 66 }, 10: { cellWidth: 44, halign: "right" }, 11: { cellWidth: 38, halign: "right" }, 12: { cellWidth: 28, halign: "center" } },
        didParseCell: c => { if (c.section !== "body" || c.column.index !== 13) return; const v = String(c.cell.raw);
          c.cell.styles.textColor = /^Within/.test(v) ? [21, 128, 61] : /^Late/.test(v) ? [185, 28, 28] : [105, 112, 125]; if (!/^Out/.test(v)) c.cell.styles.fontStyle = "bold"; } });
      showPdfPreview(doc, D.file + ".pdf", "TAT Report");
    } catch (e) { st("err", "PDF: " + (e && e.message || e)); }
  }

  /* ---------- wiring ---------- */
  $("tatXls").addEventListener("click", xls);
  $("tatPdf").addEventListener("click", pdf);
  $("tatRefresh").addEventListener("click", () => open(true));
  let yardHTimer = 0;
  function yardHSet(v) {
    v = Math.round(Math.min(72, Math.max(TARGET + 1, +v || 15)) * 2) / 2;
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
  $("tatMonth").addEventListener("change", lists);
  $("tatMat").addEventListener("change", lists);
  document.querySelectorAll('[data-subreport="tat"]').forEach(b => b.addEventListener("click", () => open(false)));
  window._tatTest = { parse, classify, stats, isoOf, hoursOf };
})();
