/* ===================== Reports → ⏱️ TAT (15-Dec-2026) =====================
   Turn-around time of the sponge iron Lumps / Fines vehicles (target 8 h) and the Scrap vehicles (16-Dec-2026: "Scrap" sheet,
   target 6 h, no 5 PM - 8 AM rule, only slips under 30 min left out, no debit note matching): weighbridge In → Out ("Time Diff" of the weighbridge
   Excel the user uploads - one sheet per material, e.g. "Lumps." and "Fines."). Target 8 hours (16-Dec-2026, was 7).
   Shown in % of ALL vehicles: within 8 h + over 8 h + each out-of-TAT reason = 100% (16-Dec-2026).
   Rules:
   - (17-Dec-2026) every vehicle's TAT is its real weighbridge In → Out time (the 8 AM start for night vehicles was dropped);
     a Lumps / Fines vehicle in after 5 PM or before 8 AM that goes over 8 h has the reason "came at night (5 PM - 8 AM)",
   - a vehicle with a debit note (SI Debit Note file - late because of the complaint): same invoice (Challan No = Invoice No),
     or the same truck no. with the invoice date = the challan date / 0-5 days before it came in,
   - (16-Dec-2026) a slip with weighbridge In → Out under 3 hours is dropped completely (not counted, not shown): a Lumps /
     Fines vehicle cannot be unloaded and out in under 3 h (2nd slips of a load, wrong entries).
   - (16-Dec-2026) complaint (debit note) and no-out-time vehicles are inside TAT as reasons of "Over 8 h" - no separate list.
   The weighbridge Excel is read straight from the laptop's OneDrive (newest "TAT…" Excel, Desktop first) - no upload. ===== */
(function tatReport() {
  const $ = id => document.getElementById(id);
  if (!$("tatCard") || typeof AOP_ROOT === "undefined") return;
  const DIR = AOP_ROOT.replace(/\/AOP$/, "/TAT");
  // 16-Dec-2026: the yard full / vehicle breakdown rule (vehicles over 15 h left out) was removed - with the 8 h target
  // every such vehicle is simply counted "over 8 h" (OneDrive TAT/yard-rule.json is no longer read)
  const TARGET = 8, LATE_IN_HOUR = 17, EARLY_IN_HOUR = 8, MIN_WB_H = 3, DN_DAYS = 5;
  // 16-Dec-2026: Scrap - target 6 h, TAT from the real In time (no 8 AM rule), only a 2nd slip (under 30 min) is left out
  const isScrap = m => /scrap/i.test(m || "");
  const TGT = m => isScrap(m) ? 6 : TARGET, MINWB = m => isScrap(m) ? 0.5 : MIN_WB_H;
  const tl = list => { const t = [...new Set(list.map(r => TGT(r.mat)))]; return t.length === 1 ? t[0] + " h" : "TAT"; };   // "8 h" / "6 h" / "TAT" (mixed)
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const MONN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const S = { name: "", at: null, rows: null, dn: null, dnErr: "" };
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
      const mat = (/fine/i.test(sn) ? "Fines" : /lump/i.test(sn) ? "Lumps" : /scrap/i.test(sn) ? "Scrap" : sn.replace(/[.\s]+$/, "").trim()) || sn;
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

  /* ---------- open + show ---------- */
  async function read(files, force) {      // the newest weighbridge Excel into S.rows (only when it has changed)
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
  }
  async function open(force) {
    st("", "Reading…");
    try {
      const files = await list();
      if (!files.length) { $("tatInfo").textContent = ""; st("aovWarn", 'TAT Excel not found in OneDrive - keep it on the laptop Desktop with a name starting with "TAT" (e.g. TAT_APR-NOV26.xlsx).'); render(null); return; }
      await read(files, force);
      if (force) S.dn = null;
      const dn = await debitNotes();
      const vehicles = classify(S.rows, dn);
      $("tatInfo").textContent = `📄 ${S.name} · ${vehicles.length} vehicle(s)`;
      render(vehicles);
      if (S.dnErr) st("aovWarn", S.dnErr);
      else { const out = S.dnMiss.filter(d => d.outside).length, nf = S.dnMiss.filter(d => !d.outside);
        st(nf.length ? "aovWarn" : "", `Debit Note file: ${dn.length - S.dnMiss.length} of ${dn.length} lines found on the weighbridge - ${S.dnHit} slip(s) left out of the TAT` +
          (out ? ` · ${out} line(s) are from dates outside this file` : "") + (nf.length ? ` · ⚠️ not found: ` + nf.map(d => `row ${d.row} ${d.truckRaw} (${d.invRaw})`).join(", ") : "")); }
    } catch (e) { st("err", "TAT: " + (e && e.message || e)); }
  }
  function classify(rows, dn) {
    // 16-Dec-2026: In → Out under 3 h is not possible for a Lumps / Fines vehicle (Scrap: under 30 min) - the same truck is
    // weighed again: 2 bills of the same material in one truck (weighed twice), or it comes in again after unloading
    // (empty weight done) to load a finished product for dispatch. Such slips, and slips with no Out time,
    // are left out of the TAT; they are listed only in the Excel's "Excluded" sheet (S.excl), with the reason.
    const EXR = { short: r => `Not a raw material TAT - In to Out ${hm(r.tat)} (under ${isScrap(r.mat) ? "30 min" : MIN_WB_H + " h"}): the same truck weighed again - 2 bills of the same material in one truck, or in again after unloading (empty weight) for finished product dispatch`,
      noOut: () => "No Out time on the weighbridge - TAT cannot be worked out" };
    S.excl = rows.filter(r => r.tat != null && r.tat < MINWB(r.mat)).map(r => Object.assign({}, r, { wb: r.tat, ex: EXR.short(r) }));
    rows = rows.filter(r => !(r.tat != null && r.tat < MINWB(r.mat)));
    const A = dnAssign(rows.filter(r => !isScrap(r.mat)), dn); S.dnMiss = A.miss; S.dnHit = A.hit.size;   // the SI debit notes: Lumps / Fines only
    const mapped = rows.map(r => {
      let why = "";
      const dnl = A.hit.get(r);
      if (dnl) why = "Debit note";
      // 17-Dec-2026: normal counting for everyone (real In → Out); a Lumps / Fines vehicle in 5 PM - 8 AM is only marked
      // (night) so that, if it goes over 8 h, its reason is "came at night (5 PM - 8 AM)"
      const night = !isScrap(r.mat) && r.inH != null && (r.inH >= LATE_IN_HOUR || r.inH < EARLY_IN_HOUR);
      const wb = r.tat, nt = false, tat = wb;
      return Object.assign({}, r, { why, night, nt, wb, tat, dnInv: dnl ? dnl.invRaw : "", mk: r.inIso.slice(0, 7) });
    });
    mapped.filter(r => !(r.why || r.tat != null)).forEach(r => S.excl.push(Object.assign({}, r, { ex: EXR.noOut() })));
    S.excl.sort((a, b) => a.inIso.localeCompare(b.inIso) || (a.inH || 0) - (b.inH || 0));
    return mapped.filter(r => r.why || r.tat != null)   // 16-Dec-2026: a slip with no Out time (no TAT, no complaint) is not counted or shown
      .sort((a, b) => a.inIso.localeCompare(b.inIso) || (a.inH || 0) - (b.inH || 0)).map((r, i, all) => {
      // 16-Dec-2026: the app's own reason for a vehicle over the target (from its dates / times only), and how many
      // vehicles (Lumps + Fines) were already in the yard when it came in - for every vehicle
      // over 8 h, complaint included
      if (!r.why && (r.tat == null || r.tat <= TGT(r.mat))) return r;
      if (isScrap(r.mat) && !r.why) { r.lr = "quality"; return r; }   // 16-Dec-2026: a Scrap vehicle over 6 h = Quality issue (nothing else)
      const at = x => dayNo(x.inIso) * 24 + (x.inH || 0), out = x => x.outIso && x.outH != null ? dayNo(x.outIso) * 24 + x.outH : Infinity, t0 = at(r);
      r.yard = all.filter(x => x !== r && isScrap(x.mat) === isScrap(r.mat) && at(x) < t0 && out(x) > t0).length;   // Scrap counted with Scrap, Lumps with Fines
      if (r.why) return r;
      // 16-Dec-2026: only two reasons (the plant works on Sundays too): came in at night, otherwise vehicle breakdown / halted at weighbridge / no space in yard
      r.lr = (r.night || r.nt) ? "night" : "yard";
      return r;
    });
  }
  const pc = v => v == null ? "-" : (Math.round(v * 10) / 10) + "%";
  const mLabel = mk => MONN[+mk.slice(5, 7) - 1] + "-" + mk.slice(2, 4);
  // 16-Dec-2026: every % is of ALL the vehicles: within 8 h + over 8 h = 100%; over 8 h = came at night + breakdown / yard +
  // complaint (debit note)
  function stats(list) {
    const c = list.filter(r => !r.why), late = c.filter(r => r.tat > TGT(r.mat));
    const ex = k => list.filter(r => r.why === k).length, n = list.length, P = k => n ? k / n * 100 : null;
    const o = { n, c: c.length, avg: c.length ? c.reduce((s, r) => s + r.tat, 0) / c.length : null, late: late.length, within: c.length - late.length,
      x5: c.filter(r => r.night || r.nt).length, xdn: ex("Debit note"),
    };
    o.over = n - o.within;
    Object.assign(o, { pWithin: P(o.within), pOver: P(o.over), pLate: P(o.late), pDn: P(o.xdn) });
    LATE().forEach(([, , k, pk, , code]) => { o[k] = late.filter(r => r.lr === code).length; o[pk] = P(o[k]); });   // the over-8 h vehicles by reason
    return o;
  }
  // the reasons, in order, for the % lines / columns
  // why a vehicle took over 8 h (the app works it out from the in / out dates and times) - together = Over 8 h
  const LATE = () => [["🌙", "Came at night (5 PM - 8 AM)", "lNight", "plNight", "#b91c1c", "night"], ["🚧", "Vehicle breakdown / halted at weighbridge / no space in yard", "lYard", "plYard", "#b91c1c", "yard"],
    ["🔍", "Quality issue (Scrap)", "lQual", "plQual", "#b91c1c", "quality"]];
  const LR = { night: "came at night (5 PM - 8 AM)", yard: "vehicle breakdown / halted at weighbridge / no space in yard", quality: "Quality issue" };
  const PARTS = () => [["✅", "Within TAT", "within", "pWithin", "#15803d"], ["⏰", "Over TAT", "over", "pOver", "#b91c1c"]];
  // the reasons inside Over 8 h (together = Over 8 h)
  const REASONS = () => LATE().concat([["📝", "Complaint (debit note)", "xdn", "pDn", "#b91c1c"]]);
  function render(all) {
    S.all = all;
    if (!all) { $("tatSum").innerHTML = $("tatTable").innerHTML = $("tatLate").innerHTML = $("tatEx").innerHTML = ""; return; }
    const mats = [...new Set(all.map(r => r.mat))].sort((a, b) => (a === "Lumps" ? 0 : a === "Fines" ? 1 : 2) - (b === "Lumps" ? 0 : b === "Fines" ? 1 : 2)), months = [...new Set(all.map(r => r.mk))].sort();
    const BOTH = mats.length > 1 ? mats.join(" + ") : "";
    // 16-Dec-2026: only Within / Over on the card; tap Over to see its reasons
    $("tatSum").innerHTML = `<div class="aovSum cvpSum">` + (BOTH ? [BOTH] : []).concat(mats).map(m => { const s = stats(m === BOTH ? all : all.filter(r => r.mat === m));
      const L = tl(m === BOTH ? all : all.filter(r => r.mat === m));
      return `<div><small>${esc(m)} · ${s.n} vehicles</small>` +
        `<b style="color:#15803d">✅ ${pc(s.pWithin)}</b><small style="color:#15803d;font-weight:700">Within ${L} (${s.within})</small>` +
        `<details class="tatOver"><summary style="cursor:pointer;list-style:none"><b style="color:#b91c1c">⏰ ${pc(s.pOver)}</b><small style="color:#b91c1c;font-weight:700;display:block">Over ${L} (${s.over}) ▾</small></summary>` +
        REASONS().filter(r => s[r[2]]).map(([ic, label, k, pk]) => `<small style="color:#b91c1c;display:block;padding-left:6px">↳ ${ic} ${label}: ${pc(s[pk])} (${s[k]})</small>`).join("") +
        `</details></div>`; }).join("") + `</div>`;
    const td = v => `<td style="text-align:right">${v}</td>`;
    const cnt = (s, k, pk, col) => td(`${s[k]} <b${col ? ` style="color:${col}"` : ""}>(${pc(s[pk])})</b>`);
    const row = (label, mat, s, bold) => `<tr${bold ? ' style="font-weight:700"' : ""}><th>${label}</th><td>${esc(mat)}</td>${td(s.n)}` +
      PARTS().concat(REASONS()).map(p => cnt(s, p[2], p[3], p[4])).join("") + `${td(`<b>${hm(s.avg)}</b>`)}</tr>`;
    let body = "";
    const both = (label, list, bold) => row(label, BOTH, stats(list)).replace("<tr>", '<tr style="background:rgba(234,88,12,.08);font-weight:700">');
    months.forEach(mk => { mats.forEach((m, i) => { body += row(i ? "" : mLabel(mk), m, stats(all.filter(r => r.mk === mk && r.mat === m))); });
      if (BOTH) body += both("", all.filter(r => r.mk === mk)); });
    mats.forEach((m, i) => { body += row(i ? "" : "Total", m, stats(all.filter(r => r.mat === m)), true); });
    if (BOTH) body += both("", all);
    $("tatTable").innerHTML = `<table class="matrixTable"><thead><tr><th>Month</th><th>Material</th><th>All vehicles</th>${PARTS().map(p => `<th>${p[0]} ${p[1]} (%)</th>`).join("")}${REASONS().map(p => `<th>⏰ ${p[0]} ${p[1]} (%)</th>`).join("")}<th>Avg TAT (h:mm)</th></tr></thead><tbody>${body}</tbody></table>`;
    const ms = $("tatMonth"), mt = $("tatMat"), keepM = ms.value, keepT = mt.value;
    ms.innerHTML = `<option value="">All months</option>` + months.map(mk => `<option value="${mk}">${mLabel(mk)}</option>`).join("");
    mt.innerHTML = `<option value="">${esc(BOTH || "All")}</option>` + mats.map(m => `<option>${esc(m)}</option>`).join("");
    if ([...ms.options].some(o => o.value === keepM)) ms.value = keepM; if ([...mt.options].some(o => o.value === keepT)) mt.value = keepT;
    lists();
  }
  function lists() {
    const all = S.all || [], m = $("tatMonth").value, t = $("tatMat").value;
    const pick = all.filter(r => (!m || r.mk === m) && (!t || r.mat === t));
    const dt = r => r.inIso.slice(8, 10) + "-" + r.inIso.slice(5, 7) + "-" + r.inIso.slice(2, 4);
    const line = (r, last) => `<tr><td>${dt(r)}</td><td>${esc(r.mat)}</td><td>${esc(r.truck)}</td><td title="${esc(r.party)}">${esc(r.party.length > 24 ? r.party.slice(0, 22) + "…" : r.party)}</td><td>${r.night || r.nt ? "🌙 " : ""}${hm(r.inH)}</td><td>${r.outIso ? r.outIso.slice(8, 10) + "-" + r.outIso.slice(5, 7) + " " + hm(r.outH) : "-"}</td><td style="text-align:right"><b>${hm(r.tat)}</b></td>${last}</tr>`;
    const why = r => r.why === "Debit note" ? "complaint (debit note)" : LR[r.lr] || "";
    const late = pick.filter(r => r.why || r.tat > TGT(r.mat)).sort((a, b) => (b.tat == null ? 1e9 : b.tat) - (a.tat == null ? 1e9 : a.tat));
    $("tatLate").innerHTML = late.length ? `<div class="aovNote">${late.length} vehicle(s) over TAT (Lumps / Fines ${TARGET} h, Scrap ${TGT("Scrap")} h)</div><table class="matrixTable tatList"><thead><tr><th>In date</th><th>Material</th><th>Truck</th><th>Party</th><th>In</th><th>Out</th><th>TAT</th><th>Reason</th><th>In yard</th></tr></thead><tbody>` +
      late.map(r => line(r, `<td>${esc(why(r))}</td><td style="text-align:right">${r.yard == null ? "-" : r.yard}</td>`)).join("") + `</tbody></table>` : `<div class="aovNote">No vehicle over TAT.</div>`;
    $("tatEx").innerHTML = "";   // 16-Dec-2026: no separate "left out" list - complaint vehicles are in the list above
  }

  /* ---------- ⬇️ the whole report: Excel / PDF, every vehicle with its remark ---------- */
  const REMARK = {
    "Debit note": "Over TAT - complaint (debit note)",
  };
  function remarkOf(r) {
    if (r.lr === "quality") return "Quality issue";   // 16-Dec-2026: Scrap over 6 h - this remark only
    // 16-Dec-2026: a complaint vehicle always takes over the target - one within it means the debit note found the wrong slip
    const dnChk = r.why === "Debit note" && r.tat != null && r.tat <= TGT(r.mat) ? ` ⚠️ check the debit note match (TAT only ${hm(r.tat)})` : "";
    if (r.why) return REMARK[r.why] + (r.why === "Debit note" && r.dnInv ? ` (Inv ${r.dnInv})` : "") + dnChk + (r.yard ? `, ${r.yard} vehicle(s) in the yard when it came` : "");
    return (r.tat > TGT(r.mat) ? `Over ${TGT(r.mat)} h - ${LR[r.lr]}` + (r.yard ? `, ${r.yard} vehicle(s) in the yard when it came` : "") : `Within ${TGT(r.mat)} h`);
  }
  const tod = h => { const t = hm(h); return /^\d:/.test(t) ? "0" + t : t; };   // time of day as 07:33
  const dmy = iso => iso ? iso.slice(8, 10) + "-" + iso.slice(5, 7) + "-" + iso.slice(0, 4) : "";
  function reportData() {
    const all = S.all; if (!all || !all.length) throw new Error("open the TAT file first");
    const mats = [...new Set(all.map(r => r.mat))].sort((a, b) => (a === "Lumps" ? 0 : a === "Fines" ? 1 : 2) - (b === "Lumps" ? 0 : b === "Fines" ? 1 : 2));
    const BOTH = mats.length > 1 ? mats.join(" + ") : "", months = [...new Set(all.map(r => r.mk))].sort();
    const line = (label, mat, s) => [label, mat, s.n].concat(...PARTS().concat(REASONS()).map(p => [s[p[2]], pc(s[p[3]])]), [hm(s.avg)]);
    const sum = [];
    months.forEach(mk => { mats.forEach((m, i) => sum.push(line(i ? "" : mLabel(mk), m, stats(all.filter(r => r.mk === mk && r.mat === m)))));
      if (BOTH) sum.push(line("", BOTH, stats(all.filter(r => r.mk === mk)))); });
    mats.forEach((m, i) => sum.push(line(i ? "" : "Total", m, stats(all.filter(r => r.mat === m)))));
    if (BOTH) sum.push(line("", BOTH, stats(all)));
    const head = ["Month", "Material", "All vehicles"].concat(...PARTS().map(p => [p[1], "% " + p[1]]), ...REASONS().map(p => ["Over TAT - " + p[1], "%"]), ["Avg TAT (h:mm)"]);
    const vhead = ["S.No", "In date", "In time", "Out date", "Out time", "Material", "Wslip No", "Truck No", "Party", "Challan No", "WB time", "TAT (h:mm)", "Remarks"];
    const veh = all.map((r, i) => [i + 1, dmy(r.inIso), tod(r.inH), dmy(r.outIso), tod(r.outH), r.mat, r.slip, r.truck, r.party, r.chal, hm(r.wb), hm(r.tat), remarkOf(r)]);
    const xhead = ["S.No", "In date", "In time", "Out date", "Out time", "Material", "Wslip No", "Truck No", "Party", "Challan No", "WB time", "Why left out"];
    const xcl = (S.excl || []).map((r, i) => [i + 1, dmy(r.inIso), tod(r.inH), dmy(r.outIso), tod(r.outH), r.mat, r.slip, r.truck, r.party, r.chal, hm(r.wb), r.ex]);
    const dnBad = all.filter(r => r.why === "Debit note" && r.tat != null && r.tat <= TGT(r.mat)).length;
    const range = mLabel(months[0]) + (months.length > 1 ? " to " + mLabel(months[months.length - 1]) : "");
    const notes = [`Target: Lumps / Fines ${TARGET} h, Scrap ${TGT("Scrap")} h (weighbridge In to Out). Slips under 3 h (Scrap: under 30 min) are left out. TAT = weighbridge In to Out (normal counting for every vehicle).`,
      `Every % is of all the vehicles: within TAT + over TAT = 100%. Avg TAT is of the vehicles with a TAT time (complaint not included).`,
      "Over TAT by reason: came at night (in after 5 PM or before 8 AM) + vehicle breakdown / halted at weighbridge / no space in yard + complaint (debit note) = Over TAT. Slips with no Out time are left out.",
      `Left out of the TAT: ${xcl.length} slip(s) - see the "Excluded" sheet (same truck weighed again - 2 bills of the same material in one truck, or in again for finished product dispatch after unloading - or no Out time).` +
      (dnBad ? ` ⚠️ ${dnBad} complaint (debit note) vehicle(s) within the target - check the debit note match (remark in the Vehicles sheet).` : "")];
    return { head, sum, vhead, veh, xhead, xcl, range, notes, mats: mats.join(" / "), file: `TAT_Report_${range.replace(/\s+/g, "_")}` };
  }
  function xls() {
    try {
      const D = reportData(), wb = XLSX.utils.book_new();
      const s1 = XLSX.utils.aoa_to_sheet([[`TAT Report - ${D.mats} (${D.range})`], [`From ${S.name}`], [], D.head].concat(D.sum, [[]], D.notes.map(n => [n])));
      s1["!cols"] = [10, 16, 12, 10, 10, 10, 10, 22, 7, 44, 7, 20, 7, 22, 7, 14].map(w => ({ wch: w }));
      s1["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: D.head.length - 1 } }];
      const s2 = XLSX.utils.aoa_to_sheet([D.vhead].concat(D.veh));
      s2["!cols"] = [6, 11, 8, 11, 8, 8, 13, 13, 36, 18, 11, 10, 60].map(w => ({ wch: w }));
      s2["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: D.veh.length, c: 12 } }) };
      XLSX.utils.book_append_sheet(wb, s1, "Summary");
      XLSX.utils.book_append_sheet(wb, s2, "Vehicles");
      // 16-Dec-2026: the slips left out of the TAT, with the reason - only in the Excel (audit trail)
      const s3 = XLSX.utils.aoa_to_sheet([D.xhead].concat(D.xcl.length ? D.xcl : [["", "", "", "", "", "", "", "", "", "", "", "No slip left out"]]));
      s3["!cols"] = [6, 11, 8, 11, 8, 8, 13, 13, 36, 18, 9, 90].map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, s3, "Excluded");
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
      doc.text(L1(`TAT Report - ${D.mats} (${D.range})`), M, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
      doc.text(L1(`From ${S.name} - weighbridge In to Out, target: Lumps / Fines ${TARGET} h, Scrap ${TGT("Scrap")} h`), M, y + 15);
      doc.setDrawColor(...GOLD); doc.setLineWidth(1.2); doc.line(M, y + 23, pw - M, y + 23);
      y += 36;
      const both = D.sum.map(r => /\+/.test(r[1]));
      doc.autoTable({ startY: y, head: [D.head], body: D.sum.map(r => r.map(L1)), theme: "grid", margin: { left: M, right: M, bottom: 30 },
        styles: { fontSize: 6.8, cellPadding: 2.2, lineColor: [154, 165, 184], lineWidth: 0.4, halign: "right", valign: "middle" },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold", halign: "center" }, columnStyles: { 0: { halign: "left", fontStyle: "bold" }, 1: { halign: "left" } },
        didParseCell: c => { if (c.section !== "body") return;
          if (both[c.row.index]) { c.cell.styles.fillColor = [253, 236, 222]; c.cell.styles.fontStyle = "bold"; }
          if (String(D.sum[c.row.index][0]) === "Total" || (c.row.index > 0 && D.sum.slice(0, c.row.index + 1).some(r => r[0] === "Total"))) c.cell.styles.fontStyle = "bold";
          if (c.column.index === 3 || c.column.index === 4) c.cell.styles.textColor = [21, 128, 61]; if (c.column.index === 5 || c.column.index === 6) c.cell.styles.textColor = [185, 28, 28];
          if (c.column.index >= 7 && c.column.index <= 14) c.cell.styles.textColor = [185, 28, 28]; } });
      y = doc.lastAutoTable.finalY + 14;
      doc.setFontSize(8.6); doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal");
      D.notes.forEach(n => { doc.text(L1(n), M, y); y += 11; });
      doc.addPage(); y = 40;
      doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text("Vehicle-wise list with remarks", M, y); y += 6;
      doc.autoTable({ startY: y, head: [D.vhead], body: D.veh.map(r => r.map(L1)), theme: "grid", margin: { left: M, right: M, bottom: 30 },
        styles: { fontSize: 7.4, cellPadding: 2.4, lineColor: [154, 165, 184], lineWidth: 0.3, valign: "middle", overflow: "linebreak" },
        headStyles: { fillColor: NAVY, textColor: 255, fontStyle: "bold" }, alternateRowStyles: { fillColor: [238, 242, 248] },
        columnStyles: { 0: { cellWidth: 26, halign: "right" }, 1: { cellWidth: 52 }, 2: { cellWidth: 34 }, 3: { cellWidth: 52 }, 4: { cellWidth: 34 }, 5: { cellWidth: 36 },
          6: { cellWidth: 56 }, 7: { cellWidth: 58 }, 8: { cellWidth: 112 }, 9: { cellWidth: 66 }, 10: { cellWidth: 44, halign: "right" }, 11: { cellWidth: 38, halign: "right" } },
        didParseCell: c => { if (c.section !== "body" || c.column.index !== 12) return; const v = String(c.cell.raw);
          c.cell.styles.textColor = /^Within/.test(v) ? [21, 128, 61] : [185, 28, 28]; c.cell.styles.fontStyle = "bold"; } });
      showPdfPreview(doc, D.file + ".pdf", "TAT Report");
    } catch (e) { st("err", "PDF: " + (e && e.message || e)); }
  }

  /* ---------- wiring ---------- */
  $("tatXls").addEventListener("click", xls);
  $("tatPdf").addEventListener("click", pdf);
  $("tatRefresh").addEventListener("click", () => open(true));
  $("tatMonth").addEventListener("change", lists);
  $("tatMat").addEventListener("change", lists);
  document.querySelectorAll('[data-subreport="tat"]').forEach(b => b.addEventListener("click", () => open(false)));
  // for Kashvi (28-Dec-2026): the same vehicles and the same totals as this page, nothing is shown or changed
  window.tatData = async () => { const files = await list(); if (!files.length) throw new Error("TAT Excel not found on the OneDrive Desktop"); await read(files, false); const dn = await debitNotes(), keep = [S.excl, S.dnMiss, S.dnHit], L = classify(S.rows, dn); [S.excl, S.dnMiss, S.dnHit] = keep; return { name: S.name, list: L, stats, warn: S.dnErr, first: L.length ? L[0].inIso : "", last: L.length ? L[L.length - 1].inIso : "" }; };
  window._tatTest = { parse, classify, stats, isoOf, hoursOf };
})();
