/* ===================== AOP → 🎯 PMS Target (12-Dec-2026) =====================
   Reads the SMS AOP workbook (e.g. "SMS AOP FY 26-27 Date 14-05-2026.xlsx"), imported once in the AOP tile (OneDrive AOP folder), and shows:
   1. QAD-SMS's own targets with the actual against them:
      - consumption cost ₹/MT (sheet "Cost Per Ton", QAD-SMS row) - actual from Cons. vs Prod.
      - consumption budget ₹ of the year (sheet "QAD-SMS" SUMMARY) - actual so far from Cons. vs Prod., against the
        budget of the same number of months
      - training man-days and % manpower attrition (sheet "02. AOP Summary", whole SMS) - QAD's share per person:
        SMS target ÷ SMS headcount × QAD headcount (staff / sub-staff kept here, 5 / 8); actual typed month by month
      - Manager Effectiveness Index (score), typed
   2. Every target of the SMS AOP summary as it is in the file, and the new initiatives.
   Month-by-month actuals are kept in OneDrive AOP/PMS/actuals.json. ===== */
(function aopPms() {
  const $ = id => document.getElementById(id);
  if (!$("pmsCard") || typeof AOP_ROOT === "undefined") return;
  const DIR = AOP_ROOT + "/PMS", ACT = DIR + "/actuals.json:/content";
  const IS_SMS = n => /^SMS[\s_-]*AOP/i.test(n || "");     // 13-Dec-2026: the SMS AOP workbook is imported once, in the AOP tile (AOP folder)
  const MON = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
  const S = { name: "", aop: null, act: null, busy: false };
  const ME_SHARE = 0.2, HRS = 8, MD_PER_PERSON = 2;     // 1 man-day = 8 hours; training man-days a person a year (company rule)
  const SHOW_SMS = false, SHOW_TR_SPLIT = false, MEI_TARGET = 3.5;
  const FIELDS = [["pmsTrMe", "trMe"], ["pmsLeft", "left"], ["pmsMei", "mei"]];   // month-by-month entries on the screen            // 12-Dec-2026: only QAD-SMS's data for now (the whole-SMS targets are read but not shown)              // share of QAD-SMS's training given by the manager himself
  const esc = v => (typeof _escH === "function" ? _escH(v) : String(v == null ? "" : v).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";"));
  const num = v => { if (typeof v === "number") return isFinite(v) ? v : null; const s = String(v == null ? "" : v).replace(/,/g, "").trim(); return s !== "" && isFinite(+s) ? +s : null; };
  const f = (v, d) => v == null || !isFinite(v) ? "-" : v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  const rs = v => v == null || !isFinite(v) ? "-" : "₹" + Math.round(v).toLocaleString("en-IN");
  const st = (cls, t) => { const el = $("pmsSt"); el.className = "aovNote" + (cls ? " " + cls : ""); el.textContent = t || ""; };
  const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const mkOf = (fy, i) => (i < 9 ? fy : fy + 1) * 12 + (i + 3) % 12;
  const keyOf = mk => `${Math.floor(mk / 12)}-${String(mk % 12 + 1).padStart(2, "0")}`;

  /* ---------- the workbook ---------- */
  function parse(wb) {
    const SH = re => wb.SheetNames.find(n => re.test(n));
    const tx = c => c && c.v != null ? String(c.v).replace(/ /g, " ").replace(/\s+/g, " ").trim() : "";
    const sheetRows = name => { const ws = wb.Sheets[name]; if (!ws || !ws["!ref"]) return { cell: () => null, rg: { e: { r: -1, c: -1 } } }; return { ws, rg: XLSX.utils.decode_range(ws["!ref"]), cell: (r, c) => ws[XLSX.utils.encode_cell({ r, c })] }; };
    // 1. AOP summary: Parameter | Unit | P/A | FY-25/26 | ... | FY-26/27 | % Change | Apr .. Mar
    const sn = SH(/AOP\s*Summary/i); if (!sn) throw new Error('no "AOP Summary" sheet in this file');
    const A = sheetRows(sn);
    let hr = -1; for (let r = 0; r <= Math.min(A.rg.e.r, 15) && hr < 0; r++) for (let c = 0; c <= 6; c++) if (/^parameter$/i.test(tx(A.cell(r, c)))) { hr = r; break; }
    if (hr < 0) throw new Error('no "Parameter" heading in ' + sn);
    const H = []; for (let c = 0; c <= A.rg.e.c; c++) H.push(tx(A.cell(hr, c)));
    const col = re => H.findIndex(h => re.test(h));
    const cP = col(/^parameter$/i), cU = col(/^unit$/i), cPA = col(/^p\s*\/\s*a$/i);
    const fyCols = H.map((h, c) => { const m = /FY\s*-?\s*(?:20)?(\d{2})\s*[-\/]\s*(\d{2})\b/i.exec(h); return m ? { c, fy: 2000 + +m[1] } : null; }).filter(Boolean);
    let fy = Math.max(...fyCols.map(x => x.fy));
    const title = tx(A.cell(0, 0)), tm = /FY\s*-?\s*(?:20)?(\d{2})\s*[-\/]\s*(\d{2})\b/i.exec(title); if (tm) fy = 2000 + +tm[1];
    const cT = (fyCols.find(x => x.fy === fy) || {}).c, cPrev = (fyCols.find(x => x.fy === fy - 1) || {}).c;
    const monthCols = []; for (let c = 0; c <= A.rg.e.c && monthCols.length < 12; c++) { const h = tx(A.cell(hr + 1, c)); if (new RegExp("^" + MON[monthCols.length] + "$", "i").test(h)) monthCols.push(c); }
    const sms = []; let sec = "";
    for (let r = hr + 1; r <= A.rg.e.r; r++) {
      const name = tx(A.cell(r, cP)), pa = tx(A.cell(r, cPA));
      if (name && !pa && !tx(A.cell(r, cU))) { sec = name; continue; }
      if (!name || !/^plan$/i.test(pa)) continue;
      const g = c => c == null || c < 0 ? null : A.cell(r, c), ga = c => c == null || c < 0 ? null : A.cell(r + 1, c);
      const w = c => c ? (c.w != null ? String(c.w).trim() : tx(c)) : "";
      sms.push({ sec, sn: tx(A.cell(r, 0)), name, unit: tx(A.cell(r, cU)), target: num(g(cT) && g(cT).v), targetW: w(g(cT)), prevW: w(g(cPrev)), prevActW: /^actual$/i.test(tx(A.cell(r + 1, cPA))) ? w(ga(cPrev)) : "",
        months: monthCols.map(c => num(A.cell(r, c) && A.cell(r, c).v)) });
    }
    // 2. Cost Per Ton: the QAD row, the budget column of the AOP year (FY label in the row above "Budgeted")
    let cost = null;
    const cs = SH(/cost\s*per\s*ton/i);
    if (cs) {
      const C = sheetRows(cs);
      for (let r = 0; r <= C.rg.e.r && !cost; r++) for (let c = 0; c <= 4; c++) if (/QAD/i.test(tx(C.cell(r, c)))) {
        let bud = null, prevBud = null, prevAct = null;
        for (let h = r - 1; h >= 0 && bud == null; h--) {
          for (let k = 0; k <= C.rg.e.c; k++) {
            if (!/budget/i.test(tx(C.cell(h, k)))) continue;
            let lab = ""; for (let j = k; j >= 0 && !lab; j--) lab = tx(C.cell(h - 1, j));
            const m = /FY\s*-?\s*(?:20)?(\d{2})\s*[-\/]?\s*(\d{2})/i.exec(lab); if (!m) continue;
            const y = 2000 + +m[1];
            if (y === fy) bud = num(C.cell(r, k) && C.cell(r, k).v);
            if (y === fy - 1) { prevBud = num(C.cell(r, k) && C.cell(r, k).v); prevAct = num(C.cell(r, k + 1) && C.cell(r, k + 1).v); }
          }
        }
        cost = { bud, prevBud, prevAct }; break;
      }
    }
    // 3. QAD-SMS sheet SUMMARY: Description | ... | Annual Consumption Cost FY 26-27 | Annual Indent Cost
    let qad = null;
    const qs = SH(/^QAD/i);
    if (qs) {
      const Q = sheetRows(qs);
      for (let r = 0; r <= Math.min(Q.rg.e.r, 30) && !qad; r++) {
        let cD = -1; for (let c = 0; c <= 6; c++) if (/^description$/i.test(tx(Q.cell(r, c)))) cD = c;
        if (cD < 0) continue;
        let cA = -1, cI = -1; for (let c = 0; c <= Q.rg.e.c; c++) { const h = tx(Q.cell(r, c)); if (cA < 0 && /annual\s*consumption/i.test(h)) cA = c; if (cI < 0 && /annual\s*indent/i.test(h)) cI = c; }
        const cats = []; let total = null;
        for (let k = r + 1; k <= Math.min(Q.rg.e.r, r + 20); k++) {
          const d = tx(Q.cell(k, cD)), a = num(Q.cell(k, cA) && Q.cell(k, cA).v), i = num(Q.cell(k, cI) && Q.cell(k, cI).v);
          if (!d) { if (a != null) { total = a; } break; }
          cats.push({ name: d, annual: a, indent: i });
        }
        if (total == null) total = cats.reduce((t, x) => t + (x.annual || 0), 0);
        qad = { cats, total };
      }
    }
    // 4. New initiatives
    const inits = [];
    const is = SH(/initiative/i);
    if (is) {
      const I = sheetRows(is);
      for (let r = 0; r <= I.rg.e.r; r++) {
        let cD = -1; for (let c = 0; c <= 6; c++) if (/initiative\s*description/i.test(tx(I.cell(r, c)))) cD = c;
        if (cD < 0) continue;
        for (let k = r + 1; k <= I.rg.e.r; k++) {
          const d = tx(I.cell(k, cD)); if (!d) break;
          const dt = c => { const x = I.cell(k, c); return x ? (x.w || tx(x)) : ""; };
          inits.push({ d, from: dt(cD + 1), to: dt(cD + 2), inv: num(I.cell(k, cD + 3) && I.cell(k, cD + 3).v), save: num(I.cell(k, cD + 4) && I.cell(k, cD + 4).v) });
        }
        break;
      }
    }
    return { fy, sms, cost, qad, inits };
  }

  /* ---------- OneDrive ---------- */
  async function list(dir) {
    const token = await getToken(); if (!token) throw new Error("sign in first");
    const r = await fetch(`${dir}:/children?$select=name,lastModifiedDateTime&$top=200`, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error("OneDrive " + r.status);
    return ((await r.json()).value || []).filter(x => /\.xls[xm]$/i.test(x.name)).sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)));
  }
  async function readBytes(dir, name) {
    const token = await getToken();
    const r = await fetch(`${dir}/${encodeURIComponent(name)}:/content`, { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) throw new Error(`${name} not readable (${r.status})`);
    return r.arrayBuffer();
  }
  // the SMS AOP workbook in the AOP folder (the AOP tile's file); one imported earlier in AOP/PMS is copied there once
  async function findFile() {
    let root = (await list(AOP_ROOT)).filter(x => IS_SMS(x.name));
    if (!root.length) {
      const old = (await list(DIR))[0];
      if (old) {
        const bytes = await readBytes(DIR, old.name), token = await getToken();
        const r = await fetch(`${AOP_ROOT}/${encodeURIComponent(old.name)}:/content`, { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }, body: bytes });
        if (r.ok) { root = (await list(AOP_ROOT)).filter(x => IS_SMS(x.name)); if (window._aopMain) window._aopMain.listFiles(window._aopMain.S.name || undefined, true).catch(() => {}); }
      }
    }
    const chosen = window._aopMain && window._aopMain.S && IS_SMS(window._aopMain.S.name) ? root.find(x => x.name === window._aopMain.S.name) : null;
    return chosen || root[0] || null;
  }
  async function loadAct() {
    const token = await getToken();
    const r = await fetch(ACT, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (r.status === 404) return {};
    if (!r.ok) throw new Error("actuals not readable (" + r.status + ")");
    return await r.json();
  }
  async function saveAct() {
    const token = await getToken();
    const r = await fetch(ACT, { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(S.act, null, 1) });
    if (!r.ok) throw new Error("OneDrive save failed (" + r.status + ")");
  }

  /* ---------- QAD's targets ---------- */
  const heads = () => {
    const y = S.act && S.aop && S.act[S.aop.fy] || {};
    return { S: num($("pmsStaff").value) ?? (y.heads && y.heads.S) ?? 5, U: num($("pmsSub").value) ?? (y.heads && y.heads.U) ?? 8 };
  };
  const row = re => S.aop.sms.find(x => re.test(x.name));
  function monthsSoFar(fy) {       // months of the FY up to this month (this month included)
    const now = new Date(), cur = now.getFullYear() * 12 + now.getMonth();
    let n = 0; for (let i = 0; i < 12; i++) if (mkOf(fy, i) <= cur) n++;
    return n;
  }
  function qadRows() {
    const A = S.aop, fy = A.fy, h = heads(), n = monthsSoFar(fy), yAct = (S.act[fy] && S.act[fy].months) || {};
    const sumAct = k => Object.keys(yAct).reduce((t, m) => t + (num(yAct[m][k]) || 0), 0);
    const out = [];
    // consumption ₹/MT and budget - actual from Cons. vs Prod.
    const T = ls.get("cvpTile"), tOk = T && T.fy === fy;
    if (A.cost && A.cost.bud != null) out.push({ name: "Consumption cost per MT billet", unit: "₹/MT", year: f(A.cost.bud, 2), now: f(A.cost.bud, 2),
      act: tOk ? f(T.v, 2) : "-", note: tOk ? `${T.n} month(s) till ${T.till}` : "open Cons. vs Prod. once", ok: tOk ? T.v <= A.cost.bud : null,
      sub: A.cost.prevBud != null ? `FY ${String(fy - 1).slice(2)}-${String(fy).slice(2)}: budget ${f(A.cost.prevBud, 2)}, actual ${f(A.cost.prevAct, 2)}` : "" });
    if (A.qad && A.qad.total) {
      const m = tOk ? T.n : 0, part = A.qad.total * m / 12;
      out.push({ name: "Consumption budget (store issue)", unit: "₹", year: rs(A.qad.total), now: tOk ? rs(part) : "-", act: tOk && T.c != null ? rs(T.c) : "-",
        note: tOk && T.c != null ? `${f(T.c / A.qad.total * 100, 1)}% of the year's budget used` : "", ok: tOk && T.c != null ? T.c <= part : null });
    }
    // training: SMS man-days per person × QAD persons; monthly plan the same way
    const tr = (reT, reH, k, who, hc) => {
      const t = row(reT), hh = row(reH); if (!t || !hh || !hh.target) return;
      const per = t.target / hh.target, perM = t.months.map(v => (v || 0) / hh.target);
      const year = per * hc, soFar = perM.slice(0, n).reduce((a, b) => a + b, 0) * hc, act = sumAct(k);
      out.push({ name: "Training - " + who, unit: "man-days", year: f(year, 1), now: f(soFar, 1), act: f(act, 1), ok: act >= soFar - 1e-9,
        note: `${f(per, 2)} man-day(s) per person a year × ${hc}` });
    };
    // 13-Dec-2026: the staff / sub-staff training cards are not shown any more - only "Training given by me"
    if (SHOW_TR_SPLIT) { tr(/training.*\(\s*staff/i, /^staff\s*headcount\s*num/i, "trS", "staff", h.S); tr(/training.*sub/i, /^sub-?\s*staff\s*headcount\s*num/i, "trU", "sub-staff", h.U); }
    // 13-Dec-2026: training to be given by the manager himself = 20 % of QAD-SMS's training man-hours,
    // the company rule being 2 man-days a person a year: 2 × (staff + sub-staff) × 8 hrs × 20 %; spread evenly over the 12 months
    {
      const qadN = h.S + h.U, md = MD_PER_PERSON * qadN, y = md * HRS * ME_SHARE, nw = y * n / 12, act = sumAct("trMe");   // entered in hours
      out.push({ name: "Training given by me (" + Math.round(ME_SHARE * 100) + "% of QAD-SMS)", unit: "hours", year: `${f(y, 1)} hrs`, now: `${f(nw, 1)} hrs`, act: `${f(act, 1)} hrs`, ok: act >= nw - 1e-9,
        note: `${MD_PER_PERSON} man-days × ${qadN} persons = ${f(md, 0)} man-days (${f(md * HRS, 0)} hrs); ${Math.round(ME_SHARE * 100)}% of it; ${n} of 12 months` });
    }
    // attrition (13-Dec-2026: staff + sub-staff together): the AOP's % for QAD-SMS's 13 persons
    {
      const tS = row(/attrition.*\(\s*staff/i), tU = row(/attrition.*sub/i);
      const frac = v => v == null ? 0 : (v > 1 ? v / 100 : v);
      if (tS || tU) {
        const hc = h.S + h.U, w = (t, k) => t ? frac(t.target) * k : 0, wm = (t, k) => t ? t.months.slice(0, n).reduce((x, v) => x + frac(v), 0) * k : 0;
        const aS = tS ? h.S : 0, aU = tU ? h.U : 0, base = (aS + aU) || 1;
        const a = (w(tS, aS) + w(tU, aU)) / base, aNow = (wm(tS, aS) + wm(tU, aU)) / base;   // weighted by persons if the two % differ
        const allowYear = a * hc, allowNow = aNow * hc, left = sumAct("left") + sumAct("leftS") + sumAct("leftU");
        out.push({ name: "Manpower attrition (staff + sub-staff)", unit: "persons", year: `${f(allowYear, 1)} (${f(a * 100, 2)}%)`, now: `${f(allowNow, 2)} (${f(aNow * 100, 1)}%)`,
          act: `${f(left, 0)} (${f(left / (hc || 1) * 100, 1)}%)`, ok: left <= allowNow + 1e-9 || left === 0, note: `most who may leave, of ${hc} persons` });
      }
    }
    const mei = row(/manager\s*effectiv/i);
    if (mei) mei.target = MEI_TARGET;            // 13-Dec-2026: the manager's own MEI target is 3.5 (the AOP has 4.2 for SMS)
    if (mei && mei.target != null) {
      const ks = Object.keys(yAct).filter(m => num(yAct[m].mei) != null).sort(), last = ks.length ? num(yAct[ks[ks.length - 1]].mei) : null;
      out.push({ name: "Manager Effectiveness Index", unit: "score / 5", year: f(mei.target, 1), now: f(mei.target, 1), act: last == null ? "-" : f(last, 1), ok: last == null ? null : last >= mei.target, note: last == null ? "" : "latest entered" });
    }
    return out;
  }

  /* ---------- screen ---------- */
  function render() {
    const A = S.aop; if (!A) { $("pmsQad").innerHTML = ""; $("pmsSms").innerHTML = ""; $("pmsInit").innerHTML = ""; return; }
    const fyN = `FY ${String(A.fy).slice(2)}-${String(A.fy + 1).slice(2)}`, h = heads();
    const R = qadRows(), mark = ok => ok == null ? "" : ok ? '<b style="color:#0f7a35">✅ On track</b>' : '<b style="color:#c21f1f">⚠️ Behind</b>';
    $("pmsQad").innerHTML = `<h3 class="spxH">QAD-SMS targets - ${fyN} <small>(staff ${h.S}, sub-staff ${h.U})</small></h3>` +
      `<div class="pmsCards">` + R.map(r => `<div class="pmsC ${r.ok == null ? "" : r.ok ? "ok" : "bad"}"><div class="pmsH"><b>${esc(r.name)}</b>${mark(r.ok)}</div>` +
        `<div class="pmsG"><div><small>${fyN} target</small><span>${esc(r.year)}</span></div><div><small>Till this month</small><span>${esc(r.now)}</span></div><div><small>Actual</small><span><b>${esc(r.act)}</b></span></div></div>` +
        `<small class="pmsN">${esc(r.unit)}${r.note ? " · " + esc(r.note) : ""}${r.sub ? " · " + esc(r.sub) : ""}</small></div>`).join("") + `</div>` +
      (A.qad && A.qad.cats.length ? `<div class="tableScroll" style="margin-top:8px"><table class="matrixTable"><thead><tr><th>QAD-SMS budget ${fyN}</th><th>Consumption ₹</th><th>Indent ₹</th></tr></thead><tbody>` +
        A.qad.cats.filter(c => c.annual || c.indent).map(c => `<tr><th style="text-align:left">${esc(c.name)}</th><td style="text-align:right">${rs(c.annual)}</td><td style="text-align:right">${rs(c.indent)}</td></tr>`).join("") +
        `<tr style="font-weight:700"><th style="text-align:left">Total</th><td style="text-align:right">${rs(A.qad.total)}</td><td style="text-align:right">${rs(A.qad.cats.reduce((t, c) => t + (c.indent || 0), 0))}</td></tr></tbody></table></div>` : "");
    let sec = "";
    if (!SHOW_SMS) { $("pmsSms").innerHTML = ""; $("pmsInit").innerHTML = ""; renderAct(); return; }
    $("pmsSms").innerHTML = `<table class="matrixTable"><thead><tr><th>Parameter</th><th>Unit</th><th>FY ${String(A.fy - 1).slice(2)}-${String(A.fy).slice(2)} plan</th><th>FY ${String(A.fy - 1).slice(2)}-${String(A.fy).slice(2)} actual</th><th>${fyN} target</th></tr></thead><tbody>` +
      A.sms.map(r => (r.sec !== sec ? `<tr><th colspan="5" style="text-align:left">${esc(sec = r.sec)}</th></tr>` : "") +
        `<tr><td style="text-align:left">${esc(r.name)}</td><td>${esc(r.unit)}</td><td style="text-align:right">${esc(r.prevW)}</td><td style="text-align:right">${esc(r.prevActW)}</td><td style="text-align:right"><b>${esc(r.targetW)}</b></td></tr>`).join("") + `</tbody></table>`;
    $("pmsInit").innerHTML = A.inits.length ? `<h3 class="spxH">💡 New initiatives (SMS)</h3><div class="tableScroll"><table class="matrixTable"><thead><tr><th>Initiative</th><th>Start</th><th>End</th><th>Investment (₹ lac)</th><th>Saving (₹ lac)</th></tr></thead><tbody>` +
      A.inits.map(x => `<tr><td style="text-align:left">${esc(x.d)}</td><td>${esc(x.from)}</td><td>${esc(x.to)}</td><td style="text-align:right">${f(x.inv, 1)}</td><td style="text-align:right">${f(x.save, 1)}</td></tr>`).join("") + `</tbody></table></div>` : "";
    renderAct();
  }
  function renderAct() {
    const A = S.aop; if (!A) return;
    const sel = $("pmsMonth"), keep = sel.value, n = monthsSoFar(A.fy);
    sel.innerHTML = Array.from({ length: Math.max(1, n) }, (_, i) => { const mk = mkOf(A.fy, i); return `<option value="${keyOf(mk)}">${MON[i]}-${String(Math.floor(mk / 12)).slice(2)}</option>`; }).reverse().join("");
    if (keep && [...sel.options].some(o => o.value === keep)) sel.value = keep;
    fillMonth();
    const M = (S.act[A.fy] && S.act[A.fy].months) || {}, ks = Object.keys(M).sort();
    $("pmsActTable").innerHTML = ks.length ? `<table class="matrixTable"><thead><tr><th>Month</th><th>Training given by me (hrs)</th><th>Persons left</th><th>MEI</th></tr></thead><tbody>` +
      ks.map(k => { const x = M[k], [y, m] = k.split("-"); return `<tr><th>${MON[(+m + 8) % 12]}-${y.slice(2)}</th>${["trMe", "left", "mei"].map(q => { const v = q === "left" ? (x.left != null || x.leftS != null || x.leftU != null ? (num(x.left) || 0) + (num(x.leftS) || 0) + (num(x.leftU) || 0) : null) : x[q]; return `<td style="text-align:right">${v == null || v === "" ? "" : esc(v)}</td>`; }).join("")}</tr>`; }).join("") + `</tbody></table>` : "";
  }
  function fillMonth() {
    const A = S.aop; if (!A) return;
    const x = (S.act[A.fy] && S.act[A.fy].months && S.act[A.fy].months[$("pmsMonth").value]) || {};
    FIELDS.forEach(([id, k]) => $(id).value = x[k] == null ? "" : x[k]);
    if (x.leftS != null || x.leftU != null) $("pmsLeft").value = (num(x.left) || 0) + (num(x.leftS) || 0) + (num(x.leftU) || 0);
  }

  async function open() {
    if (S.busy) return; S.busy = true;
    try {
      st("", "Reading the SMS AOP file…");
      const fsel = await findFile();
      if (!fsel) { S.aop = null; render(); $("pmsInfo").textContent = ""; st("aovWarn", "No SMS AOP file yet - import it in the AOP tile (📥 Import AOP)."); return; }
      if (!S.aop || S.name !== fsel.name || S.at !== fsel.lastModifiedDateTime) {
        const [bytes, act] = await Promise.all([readBytes(AOP_ROOT, fsel.name), loadAct().catch(() => ({}))]);
        S.aop = parse(XLSX.read(new Uint8Array(bytes), { type: "array" })); S.act = act || {}; S.name = fsel.name; S.at = fsel.lastModifiedDateTime;
      }
      $("pmsInfo").innerHTML = `📄 <b>${esc(fsel.name)}</b> <small>(from the AOP tile)</small>`;
      const y = S.act[S.aop.fy] = S.act[S.aop.fy] || { months: {}, heads: { S: 5, U: 8 } };
      $("pmsStaff").value = y.heads && y.heads.S != null ? y.heads.S : 5; $("pmsSub").value = y.heads && y.heads.U != null ? y.heads.U : 8;
      render(); st("", "");
    } catch (e) { st("aovWarn", "⚠️ " + (e.message || e)); }
    finally { S.busy = false; }
  }

  // ---- buttons ----
  $("pmsReload").addEventListener("click", () => { S.at = null; open(); });
  $("pmsMonth").addEventListener("change", fillMonth);
  ["pmsStaff", "pmsSub"].forEach(id => $(id).addEventListener("change", async () => {
    if (!S.aop) return; const y = S.act[S.aop.fy]; y.heads = { S: num($("pmsStaff").value) ?? 5, U: num($("pmsSub").value) ?? 8 }; render();
    try { await saveAct(); } catch (e) { st("aovWarn", "⚠️ " + e.message); }
  }));
  $("pmsSave").addEventListener("click", async () => {
    if (!S.aop) return;
    const y = S.act[S.aop.fy], k = $("pmsMonth").value, x = Object.assign({}, y.months[k] || {});   // fields not on the screen (old staff / sub-staff training) are kept
    FIELDS.forEach(([id, q]) => { const v = num($(id).value); if (v != null) x[q] = v; else delete x[q]; });
    delete x.leftS; delete x.leftU;          // now one "persons left" for staff + sub-staff
    if (Object.keys(x).length) y.months[k] = x; else delete y.months[k];
    try { st("", "Saving…"); await saveAct(); render(); st("", "✅ Saved " + $("pmsMonth").selectedOptions[0].textContent + "."); }
    catch (e) { st("aovWarn", "⚠️ " + e.message); }
  });
  document.querySelectorAll('[data-subaop="pms"]').forEach(b => b.addEventListener("click", () => open()));
  window._pms = { parse, open, S, qadRows };
})();
