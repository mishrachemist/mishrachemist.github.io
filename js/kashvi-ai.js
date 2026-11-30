/* Kashvi AI - the agentic Kashvi (owner accounts only).
   The thinking happens in the bot's Google Apps Script ("brain": checks the Microsoft sign-in belongs to an owner,
   asks the open-source model on Groq, keeps the API key private). Everything Kashvi DOES happens here, with the
   app's own code: figures from the Reports Excel, the app's own reports (PDF / Dashboard JPG), opening screens,
   filling forms. A button (Save, Apply...) is pressed only after the user taps "Yes" in the chat.
   If the brain cannot be reached, the old Kashvi (fixed rules) answers. */
(function () {
  const BRAIN = "https://script.google.com/macros/s/AKfycbwkwsK06D2AEQNkgahm-tz5JrRHIBoq8u4idrEZ65gxpmxxFAaiOzOPrGP7fnPCvTjf/exec";
  const MAX_ROUNDS = 6;
  let hist = [];           // this session's conversation with the brain
  let busy = false;
  let lastReportAt = 0;    // set when a PDF / JPG preview opens
  let closeAfter = false;  // a screen was opened for the user: close the chat after the answer so it can be seen

  // ---------- the app's reports (same map as the cloud runner tools/bot-report.mjs) ----------
  const REPORTS = {
    today:      { run: () => printTodaySummary() },
    logsheet:   { ids: ["logFromDate", "logToDate"], run: () => downloadLogsheetPDF() },
    billetstock:{ ids: ["stockFromDate", "stockToDate"], run: () => downloadBilletStockPDF() },
    stripmill:  { ids: ["stripFromDate", "stripToDate"], run: () => downloadStripMillPDF() },
    bisdoc:     { ids: ["bisFromDate", "bisToDate"], run: () => downloadBisDocPDF() },
    tc:         { ids: ["tcFromDate", "tcToDate"], run: () => downloadTCPDF() },
    rmscrap:    { ids: ["rmReportFromDate", "rmReportToDate"], run: () => downloadRMReportPDF() },
    slag:       { ids: ["slagReportFromDate", "slagReportToDate"], run: () => downloadSlagReportPDF() },
    offspec:    { ids: ["chemSpecFromDate", "chemSpecToDate"], run: () => downloadChemSpecReportPDF() },
    mis:        { month: "misMonth", run: () => downloadMonthlyMisPDF() },
    rmstock:    { ids: ["stockFromDateStock", "stockToDateStock"], run: async () => { await loadStockReport(); clickId("stockReportPdfBtn"); } },
    rmdesc:     { ids: ["rmDashFromDate", "rmDashToDate"], run: async () => { await loadRawMaterialDashboard(); clickId("rmDashPdfBtn"); } },
    erpprod:    { ids: ["erpProdFromDate", "erpProdToDate"], run: async () => { await loadErpProduction(); clickId("erpProdPdfBtn"); } },
    debitnote:  { ids: ["debitFromDate", "debitToDate"], run: async () => { await loadDebitNoteData(); clickId("debitPdfBtn"); } },
    billetcum:  { run: () => clickId("bcPdfBtn") },
    // Dashboard as the app's own "JPG (sticky note)"; wait for the count-up (0.7 s) so the picture has the final numbers
    dash_daily: { one: "dashDate", run: async () => { await loadDashboard(); loadedOk(); await waitInsight(); await sleep(900); clickId("dashDailyJpgBtn"); } },
    dash_period:{ ids: ["dashFromDate", "dashToDate"], run: async () => { await loadMonthlyDashboard(); loadedOk(); await sleep(900); clickId("dashPeriodJpgBtn"); } },
    dash_mom:   { month: "momMonth", run: async () => { await loadMonthOverMonth(); loadedOk(); await sleep(900); clickId("momJpgBtn"); } },
    dash_cal:   { run: async () => { await loadContributionCalendar(); loadedOk(); await sleep(900); clickId("calendarJpgBtn"); } }
  };
  const SUB_GROUPS = ["subdash", "subwhatsapp", "subreport", "subiso", "substock", "suberp", "subtrend", "subelem", "subaop", "submkt", "subgs"];

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = id => document.getElementById(id);
  function clickId(id) { const b = $(id); if (!b) throw new Error("button " + id + " not found"); b.click(); }
  function loadedOk() { const st = $("status"); if (st && st.className === "err") throw new Error(st.textContent); }
  async function waitInsight() { for (let i = 0; i < 40; i++) { const b = $("insightsNarrative"); if (b && !b.classList.contains("hidden") && b.textContent.trim()) return; await sleep(200); } }
  const todayIso = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return d.toISOString().slice(0, 10); };
  const addDaysIso = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const cleanDate = s => { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(s || "").trim()); if (!m) throw new Error("date must be YYYY-MM-DD"); return m[1] + "-" + String(+m[2]).padStart(2, "0") + "-" + String(+m[3]).padStart(2, "0"); };
  const r3 = v => Math.round(v * 1000) / 1000;

  // know when the app shows a report (wrap its two preview functions once)
  function hookPreviews() {
    if (window.__kvHooked) return; window.__kvHooked = true;
    ["showPdfPreview", "showStickyJpgs"].forEach(name => {
      const orig = window[name]; if (typeof orig !== "function") return;
      window[name] = function () { lastReportAt = Date.now(); return orig.apply(this, arguments); };
    });
  }

  /* ===================== the chat ===================== */
  function say(text, fromUser) { _askChatTarget = "kashviChat"; return askDataAppendMessage(text, fromUser); }
  function card(text, buttons) {   // a message with tap buttons; resolves with the tapped button's value
    const bubble = say(text, false);
    return new Promise(resolve => {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;";
      buttons.forEach(([label, value]) => {
        const b = document.createElement("button");
        b.textContent = label;
        b.style.cssText = "padding:6px 14px;border-radius:8px;border:1px solid var(--navy);background:var(--navy);color:var(--navy-text);font-weight:700;cursor:pointer;";
        b.addEventListener("click", () => { row.querySelectorAll("button").forEach(x => { x.disabled = true; x.style.opacity = .5; }); b.style.opacity = 1; resolve(value); });
        row.appendChild(b);
      });
      bubble.appendChild(row);
      const chat = $("kashviChat"); if (chat) chat.scrollTop = chat.scrollHeight;
      setTimeout(() => resolve("timeout"), 180000);
    });
  }
  function currentScreen() {
    const sec = document.querySelector(".sectionPanel:not(.hidden)");
    if (!sec) return "home";
    const sub = sec.querySelector('[id^="sub"]:not(.hidden)[id*="-"]');
    return sec.id.replace(/^section-/, "") + (sub ? "/" + sub.id.split("-").slice(1).join("-") : "");
  }

  async function ask(question) {
    say(question, true);
    if (busy) { say("Please wait - I am still working on the last request.", false); return; }
    busy = true; closeAfter = false; hookPreviews();
    hist.push({ role: "user", content: question });
    const thinking = say("Thinking...", false);
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const res = await brain();
        if (!res.ok) throw Object.assign(new Error(res.error || "no reply"), { soft: !res.limit });
        const m = res.message;
        if (m.tool_calls && m.tool_calls.length) {
          hist.push({ role: "assistant", content: m.content || "", tool_calls: m.tool_calls });
          for (const c of m.tool_calls) {
            let result;
            try { result = await runTool(c.function.name, JSON.parse(c.function.arguments || "{}")); }
            catch (e) { result = { error: String(e && e.message || e).slice(0, 300) }; }
            hist.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result).slice(0, 4500) });
          }
          continue;
        }
        thinking.remove();
        const answer = String(m.content || "").trim() || "NOT FOUND";
        hist.push({ role: "assistant", content: answer });
        say(answer, false);
        trimHistory();
        if (closeAfter && typeof closeKashvi === "function") setTimeout(closeKashvi, 1800);
        return;
      }
      thinking.remove();
      say("I could not finish this - please ask in simpler steps.", false);
    } catch (e) {
      thinking.remove();
      hist = hist.filter(x => x.role === "user" || (x.role === "assistant" && !x.tool_calls)).slice(-6);
      if (e.soft !== false && typeof answerAnyQuery === "function" && !/owner/.test(e.message)) {
        busy = false;
        const box = $("kashviChat"); if (box && box.lastChild) box.lastChild.remove();   // answerAnyQuery shows the question again
        return answerAnyQuery(question);   // the old Kashvi answers
      }
      say("⚠️ " + e.message, false);
    } finally { busy = false; }
  }
  function trimHistory() {   // keep the last few exchanges, starting at a user message
    if (hist.length <= 16) return;
    let i = hist.length - 16; while (i < hist.length && hist[i].role !== "user") i++;
    hist = hist.slice(i);
  }
  async function brain() {
    const token = await getToken();
    const r = await fetch(BRAIN + "?kashvi=1", { method: "POST", body: JSON.stringify({ token: token, messages: hist, lang: typeof uiLang === "function" ? uiLang() : "en", screen: currentScreen() }) });
    if (!r.ok) throw new Error("Kashvi's brain did not answer (" + r.status + ")");
    return r.json();
  }

  /* ===================== tools (all with the app's own code) ===================== */
  async function runTool(name, a) {
    switch (name) {
      case "get_production": return getProduction(cleanDate(a.from), cleanDate(a.to));
      case "get_heat": return getHeat(String(a.heat_no || ""));
      case "get_offspec": return getOffspec(cleanDate(a.from), cleanDate(a.to));
      case "list_sheets": return listSheets(String(a.month || ""));
      case "read_range": return readRange(String(a.month || ""), String(a.sheet || ""), String(a.range || ""));
      case "make_report": return makeReport(String(a.report || ""), a.from, a.to);
      case "open_screen": { const r = await openScreen(String(a.screen || "")); closeAfter = true; return { opened: r.opened }; }
      case "get_form": return getForm(String(a.screen || ""));
      case "fill_form": return fillForm(String(a.screen || ""), a.values || {});
      case "press_button": return pressButton(String(a.screen || ""), String(a.button_id || ""));
      case "get_market": return getMarket();
    }
    return { error: "unknown tool " + name };
  }

  // ---------- Reports Excel ----------
  const _wb = {};
  async function workbook(y, m0) {
    const k = y + "-" + m0;
    if (k in _wb) return _wb[k];
    const token = await getToken();
    const path = await detectFilePathForMonth(token, y, m0);
    return (_wb[k] = path ? { wb: await resolveWorkbook(token, path), path: path } : null);
  }
  function monthOf(s) { const m = /^(\d{4})-(\d{1,2})/.exec(s); if (!m) throw new Error("month must be YYYY-MM"); return [+m[1], +m[2] - 1]; }
  async function sheetNames(wb) { const token = await getToken(); return ((await graphFetch(wb + "/worksheets?$select=name", token)).value || []).map(x => x.name); }
  async function rangeValues(wb, sheet, addr) {
    const token = await getToken();
    const d = await graphFetch(wb + "/worksheets('" + encodeURIComponent(sheet.replace(/'/g, "''")) + "')/range(address='" + encodeURIComponent(addr) + "')?$select=values", token);
    return d.values || [];
  }
  function monthsIn(from, to) { const out = []; let y = +from.slice(0, 4), m = +from.slice(5, 7) - 1; const ey = +to.slice(0, 4), em = +to.slice(5, 7) - 1; while (y < ey || (y === ey && m <= em)) { out.push([y, m]); if (++m > 11) { m = 0; y++; } } return out; }
  const serialIso = v => { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); };
  const num = v => typeof v === "number" ? v : null;
  // the Prod. sheet(s) in [from, to], read exactly as the Dashboard's Daily Summary does (getDaySummary):
  // a day block starts at the date in A; its heat rows count only when really filled (isRealHeatRow);
  // the day's figures come from the block's Total row (AB = Total Prod, U = Hot Charging, AA = Bypass, AH = Hot Out,
  // O of the MAX + Total rows = RHF) - not from adding up the heat rows.
  const realHeat = r => typeof isRealHeatRow === "function" ? isRealHeatRow(r) :
    !!(r && r[1] != null && String(r[1]).trim() !== "" && [27, 2, 3, 4, 5, 6].some(i => typeof r[i] === "number" && r[i] > 0));
  async function heatsIn(from, to) {
    if (from > to) [from, to] = [to, from];
    const heats = [], days = [], missing = [];
    for (const [y, m0] of monthsIn(from, to).slice(0, 13)) {
      const w = await workbook(y, m0);
      if (!w) { missing.push(MONTH_ABBR[m0] + " " + y); continue; }
      const names = (await sheetNames(w.wb)).filter(n => /^Prod\.( [A-J])?$/.test(n));
      for (const sheet of (names.length ? names : ["Prod."])) {
        const v = await rangeValues(w.wb, sheet, "A1:AH2000");
        const first = v.findIndex(x => typeof x[0] === "number" && x[0] > 40000);
        const n = first < 0 ? 12 : (typeof heatsAt === "function" ? heatsAt(v, first) : 12);   // heats per day, as prodHeatsFor
        for (let i = 0; i < v.length; i++) {
          if (typeof v[i][0] !== "number" || v[i][0] < 40000) continue;
          const date = serialIso(v[i][0]);
          if (date < from || date > to) continue;
          const real = v.slice(i, i + n).filter(realHeat);
          real.forEach(r => heats.push({ date: date, sheet: sheet, heat: String(r[1]).trim(), c: num(r[2]), mn: num(r[3]), si: num(r[4]), s: num(r[5]), p: num(r[6]) }));
          const maxRow = v[i + n + 1] || [], tot = v[i + n + 2] || [], z = x => typeof x === "number" ? x : 0;
          days.push({ date: date, sheet: sheet, heats: real.length, heat_rows: n, total_prod_mt: r3(z(tot[27])), hot_charging_mt: r3(z(tot[20])), bypass_mt: r3(z(tot[26])),
                      rhf_mt: r3(z(maxRow[14]) + z(tot[14])), hot_out_mt: r3(z(tot[33])) });
        }
      }
    }
    return { heats, days, missing };
  }
  const SPEC = [["C", "c", 0.12], ["S", "s", 0.05], ["P", "p", 0.1]];
  const offOf = h => SPEC.filter(([, k, max]) => typeof h[k] === "number" && Math.round(h[k] * 1000) / 1000 > max).map(([K, k, max]) => K + "=" + (Math.round(h[k] * 1000) / 1000) + " (max " + max + ")").join(", ");
  async function getProduction(from, to) {
    const { days, missing } = await heatsIn(from, to), byDate = {};
    days.forEach(d => {   // two-furnace / crucible sheets: add the sheets of the same date
      const t = byDate[d.date] || (byDate[d.date] = { date: d.date, heats: 0, total_prod_mt: 0, hot_charging_mt: 0, bypass_mt: 0, rhf_mt: 0, hot_out_mt: 0 });
      ["heats", "total_prod_mt", "hot_charging_mt", "bypass_mt", "rhf_mt", "hot_out_mt"].forEach(k => { t[k] = r3(t[k] + d[k]); });
    });
    const list = Object.values(byDate).sort((a, b) => a.date < b.date ? -1 : 1);
    const rows = {}; days.forEach(d => { rows[d.date] = (rows[d.date] || 0) + d.heat_rows; });
    list.forEach(d => {   // fewer filled heats than the day's heat rows: the day's data is not all in the Excel yet
      if (d.heats < rows[d.date]) d.note = d.heats ? "only " + d.heats + " of " + rows[d.date] + " heats filled so far - figures so far, the rest not entered yet" : "no heat filled yet";
    });
    return { basis: "Dashboard Daily Summary (Total row)", days: list, total_prod_mt: r3(list.reduce((a, d) => a + d.total_prod_mt, 0)),
             total_heats: list.reduce((a, d) => a + d.heats, 0), files_not_found: missing };
  }
  async function getOffspec(from, to) {
    const { heats, missing } = await heatsIn(from, to);
    const bad = heats.map(h => Object.assign({ issues: offOf(h) }, h)).filter(h => h.issues).map(({ sheet, ...h }) => h);   // real heats only
    return { heats_scanned: heats.length, offspec_count: bad.length, offspec: bad.slice(0, 40), files_not_found: missing };
  }
  async function getHeat(no) {
    const q = /^\s*(?:F\s*-?\s*([A-J])\s*-\s*)?0*(\d{1,2})\s*\.\s*0*(\d{1,2})\s*\.\s*0*(\d{1,2})\s*$/i.exec(no);
    if (!q) return { error: "heat no. must look like 5.11.3 or F-A-5.11.3" };
    const mon = +q[3]; if (mon < 1 || mon > 12) return { error: "month part must be 1-12" };
    const t = todayIso(), y = +t.slice(0, 4) - (mon > +t.slice(5, 7) ? 1 : 0);
    const from = y + "-" + String(mon).padStart(2, "0") + "-01", end = new Date(Date.UTC(y, mon, 0)).toISOString().slice(0, 10);
    const { heats } = await heatsIn(from, end);
    const key = (+q[2]) + "." + (+q[3]) + "." + (+q[4]), fur = (q[1] || "").toUpperCase();
    const hit = heats.filter(h => { const m = /(?:F\s*-?\s*([A-J])\s*-\s*)?0*(\d{1,2})\.0*(\d{1,2})\.0*(\d{1,2})/i.exec(h.heat); return m && (+m[2]) + "." + (+m[3]) + "." + (+m[4]) === key && (!fur || (m[1] || "A").toUpperCase() === fur); });
    return hit.length ? { found: hit.map(h => Object.assign({ offspec: offOf(h) || "none" }, h)) } : { found: "NOT FOUND" };
  }
  async function listSheets(month) { const [y, m0] = monthOf(month); const w = await workbook(y, m0); return w ? { file: w.path, sheets: await sheetNames(w.wb) } : { error: "NOT FOUND - no Reports file for " + month }; }
  async function readRange(month, sheet, range) {
    const [y, m0] = monthOf(month); const w = await workbook(y, m0);
    if (!w) return { error: "NOT FOUND - no Reports file for " + month };
    if (!/^[A-Z]{1,3}\d{1,5}(:[A-Z]{1,3}\d{1,5})?$/i.test(range)) return { error: "range like A1:M40" };
    let v = (await rangeValues(w.wb, sheet, range)).slice(0, 80).map(r => r.slice(0, 26));
    while (v.length && v[v.length - 1].every(c => c === "" || c == null)) v.pop();
    return { sheet: sheet, range: range, values: v };
  }

  // ---------- reports ----------
  async function makeReport(rep, from, to) {
    const R = REPORTS[rep]; if (!R) return { error: "unknown report " + rep };
    const y = addDaysIso(todayIso(), -1);
    from = from ? cleanDate(from) : y; to = to ? cleanDate(to) : from;
    if (from > to) [from, to] = [to, from];
    const set = (id, v) => { const el = $(id); if (!el) throw new Error("input " + id + " missing"); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
    if (R.ids) { set(R.ids[0], from); set(R.ids[1], to); }
    if (R.one) set(R.one, to);
    if (R.month) set(R.month, from.slice(0, 7));
    const st = $("status"); if (st) { st.className = ""; st.textContent = ""; }
    const started = Date.now(); let err = "";
    const note = say("📄 Making " + rep + "...", false);
    Promise.resolve().then(R.run).catch(e => { err = String(e && e.message || e); });
    while (Date.now() - started < 180000) {
      await sleep(400);
      if (lastReportAt >= started) { note.remove(); if (typeof closeKashvi === "function") closeKashvi(); return { shown: true, report: rep, from: from, to: to }; }
      if (err || (st && st.className === "err")) break;
    }
    note.remove();
    return { shown: false, error: err || (st && st.textContent) || "the report did not open in 3 minutes" };
  }

  // ---------- market (Market Health screen) ----------
  // gold / silver rates (bullion.json saved hourly by the cloud sync), F&O screener signals (this phone's log) and the
  // day's mantra. The Market Health dashboards are Google Sheet pages shown inside the app - their numbers cannot be read.
  async function getMarket() {
    const out = {};
    let D = null; try { D = JSON.parse(localStorage.getItem("bxCache") || "null"); } catch (e) {}
    try {
      const r = await fetch("https://graph.microsoft.com/v1.0/me/drive/special/approot:/bullion.json:/content?t=" + Date.now(), { headers: { Authorization: "Bearer " + await getToken() }, cache: "no-store" });
      if (r.ok) { const j = await r.json(); if (j && Array.isArray(j.gold) && j.gold.length) D = j; }
    } catch (e) {}
    if (D) {
      const g = (D.gold || []).find(x => x.k === 24) || (D.gold || [])[0], sv = (D.silver || []).find(x => x.p === 999) || (D.silver || [])[0];
      const head = m => D.head && D.head[m] ? { change_rs: D.head[m].chg, change_pct: D.head[m].pct } : undefined;
      if (g) out.gold_24k_inr = { per_10g: g.g10, per_1g: g.g1, today: head("gold") };
      if (sv) out.silver_999_inr = { per_kg: sv.kg, per_10g: sv.g10, today: head("silver") };
      out.rates_as_on = D.updated || null;
      out.news = (D.news || []).slice(0, 5).map(n => n.t);
    } else out.gold_silver = "NOT FOUND";
    let L = []; try { L = JSON.parse(localStorage.getItem("fnoSigLog") || "[]"); } catch (e) {}
    if (L.length) {
      const lastDay = L[L.length - 1].day;
      out.fno_signals = { day: lastDay, list: L.filter(x => x.day === lastDay).slice(-15).map(x => {
        const o = {}; Object.keys(x).forEach(k => { if (k !== "key" && k !== "at" && (typeof x[k] !== "object" || x[k] === null)) o[k] = x[k]; }); return o; }) };
    } else out.fno_signals = "NOT FOUND on this device (the F&O screener runs in the Moltrix phone app)";
    const mantra = $("mkNoteText"); if (mantra && mantra.textContent.trim()) out.todays_mantra = mantra.textContent.trim();
    out.dashboards = "Market Health India / USA / Intraday are Google Sheet pages: open them with open_screen marketdash/ind, marketdash/us, marketdash/intra (their numbers cannot be read)";
    return out;
  }

  // ---------- screens and forms ----------
  function screenParts(screen) {
    const [sec, sub] = String(screen).toLowerCase().replace(/^section-/, "").split("/");
    const panel = $("section-" + sec);
    if (!panel) throw new Error("unknown screen " + screen);
    return { sec, sub, panel };
  }
  async function openScreen(screen) {
    const { sec, sub, panel } = screenParts(screen);
    const nav = document.querySelector('#mainSidebar > .navItem[data-section="' + sec + '"]') || document.querySelector('.navItem[data-section="' + sec + '"]');
    if (!nav) throw new Error("screen " + sec + " is not available");
    if (panel.classList.contains("hidden")) { nav.click(); await sleep(400); }
    let box = panel;
    if (sec === "marketdash" && (sub === "gold" || sub === "silver")) {   // the gold / silver rate card
      if (window.bxDebug && typeof bxDebug.open === "function") { bxDebug.open(sub); await sleep(300); }
      return { opened: sec + "/" + sub, box: panel };
    }
    if (sub) {
      let btn = null, grp = "";
      for (const g of SUB_GROUPS) { btn = panel.querySelector("[data-" + g + '="' + sub + '"]'); if (btn) { grp = g; break; } }
      if (!btn) throw new Error("unknown screen " + screen);
      const target = $(grp + "-" + sub);
      if (!target || target.classList.contains("hidden")) { btn.click(); await sleep(400); }
      box = $(grp + "-" + sub) || panel;
    }
    return { opened: sec + (sub ? "/" + sub : ""), box: box };
  }
  const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  function labelOf(el) {
    const t = s => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (el.labels && el.labels[0]) return t(el.labels[0].textContent);
    if (el.getAttribute("aria-label")) return t(el.getAttribute("aria-label"));
    const wrap = el.closest("label"); if (wrap) return t(wrap.textContent);
    let p = el.previousElementSibling; for (let i = 0; p && i < 3; i++, p = p.previousElementSibling) if (p.textContent.trim()) return t(p.textContent);
    const par = el.parentElement; if (par && par.firstChild && par.firstChild.nodeType === 3 && par.firstChild.textContent.trim()) return t(par.firstChild.textContent);
    return t(el.placeholder || el.id);
  }
  async function getForm(screen) {
    const { opened, box } = await openScreen(screen);
    const fields = [], buttons = [];
    box.querySelectorAll("input, select, textarea").forEach(el => {
      if (!el.id || !visible(el) || ["file", "hidden", "button", "submit"].includes(el.type)) return;
      const f = { id: el.id, label: labelOf(el), type: el.tagName === "SELECT" ? "select" : (el.type || "text") };
      if (el.type === "checkbox") f.value = el.checked; else f.value = String(el.value || "").slice(0, 120);
      if (el.tagName === "SELECT") f.options = [...el.options].slice(0, 40).map(o => o.value === o.textContent ? o.value : o.value + "=" + o.textContent.trim());
      fields.push(f);
    });
    box.querySelectorAll("button").forEach(b => { if (b.id && visible(b) && !b.disabled) buttons.push({ id: b.id, label: b.textContent.replace(/\s+/g, " ").trim().slice(0, 50) }); });
    return { screen: opened, fields: fields.slice(0, 40), buttons: buttons.slice(0, 25) };
  }
  async function fillForm(screen, values) {
    const { opened, box } = await openScreen(screen);
    const done = [], problems = [];
    for (const [id, val] of Object.entries(values)) {
      const el = box.querySelector("#" + CSS.escape(id));
      if (!el || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.type === "file") { problems.push(id + ": no such field on this screen"); continue; }
      if (el.type === "checkbox") el.checked = val === true || /^(true|yes|1)$/i.test(String(val));
      else if (el.tagName === "SELECT") {
        const opt = [...el.options].find(o => o.value === String(val)) || [...el.options].find(o => o.textContent.trim().toLowerCase() === String(val).toLowerCase());
        if (!opt) { problems.push(id + ": '" + val + "' is not one of its options"); continue; }
        el.value = opt.value;
      } else el.value = String(val);
      el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
      el.style.outline = "3px solid var(--gold, #f5a623)"; setTimeout(() => { el.style.outline = ""; }, 6000);
      done.push(labelOf(el) + " = " + (el.type === "checkbox" ? el.checked : el.value));
    }
    if (done.length) card("✏️ Filled on " + opened + ":\n• " + done.join("\n• "), [["👁️ Check the form", "see"]]).then(v => { if (v === "see" && typeof closeKashvi === "function") closeKashvi(); });
    return { screen: opened, filled: done, problems: problems, saved: false, note: "not saved - the user saves (or asks you to press the save button)" };
  }
  async function pressButton(screen, id) {
    const { opened, box } = await openScreen(screen);
    const b = box.querySelector("#" + CSS.escape(id));
    if (!b || b.tagName !== "BUTTON") return { pressed: false, error: "no button " + id + " on " + opened };
    const label = b.textContent.replace(/\s+/g, " ").trim().slice(0, 50) || id;
    const v = await card("Press \"" + label + "\" on " + opened + "?", [["✅ Yes", "yes"], ["❌ No", "no"]]);
    if (v !== "yes") return { pressed: false, reason: v === "no" ? "the user said No" : "no answer from the user" };
    const st = $("status"); const before = st ? st.textContent : "";
    b.click();
    for (let i = 0; i < 30; i++) { await sleep(500); if (st && st.textContent !== before && st.className !== "wait") break; }
    return { pressed: true, button: label, app_message: st ? String(st.textContent || "").slice(0, 300) : "" };
  }

  window.kashviAI = ask;
})();
