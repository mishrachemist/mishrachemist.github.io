// Moltrix Bot - makes the app's own PDF reports in the cloud (headless Chrome running the app itself, so each PDF is
// exactly what the app makes) and puts them in the OneDrive app folder for the Telegram bot (Google Apps Script):
//   one report  (REQ "report|YYYY-MM-DD|YYYY-MM-DD") -> bot/<job>.pdf + bot/<job>_p1.jpg.. (each page) + bot/<job>.json
//   SOP / WI    (REQ "sopall")                       -> bot/sop/<id>_en.pdf + _hi.pdf + bot/sop/index.json (the app's own
//                printable SOP / WI page, printed to A4 PDF by Chrome - the same as "Print / PDF" in the app; only
//                documents whose text changed are made again)
//   ready set   (REQ "batch")                         -> bot/ready/<report>.pdf|.jpg + bot/ready/index.json  (yesterday's
//                reports, the Dashboard JPGs, this month's MIS - the bot sends these at once when asked)
// Dashboard reports (dash_*) are the app's own "JPG (sticky note)" images, so those files are .jpg.
// PING (optional): the bot's web app URL - called when done, so the bot sends the PDF at once (no secret is sent).
// Started by .github/workflows/moltrix-bot-report.yml. Env: JOB, REQ, MS_REFRESH_TOKEN (or MS_ACCESS_TOKEN for a test),
// PW_DIR (playwright-core), APP_URL (default the live app), CHROME (optional).
// The repo is public: nothing from the reports is written to the log - only report names, OK / error and sizes.
import fs from "node:fs";
import { createRequire } from "node:module";

const CLIENT_ID = "0602bf34-628d-4364-97a9-ae6f0f2327ce";
const SCOPE = "offline_access https://graph.microsoft.com/Files.ReadWrite https://graph.microsoft.com/User.Read";
const APP_URL = process.env.APP_URL || "https://mishrachemist.github.io/";
const GRAPH = process.env.GRAPH_BASE || "https://graph.microsoft.com";
const job = String(process.env.JOB || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 40);
const REQ = String(process.env.REQ || "");
const PING = String(process.env.PING || "");
const out = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + "\n\n"); };

// India dates
const isoIST = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function batchList() {   // the ready set: what the bot's "Yesterday" buttons (and Today's Summary / this month's MIS) ask for
  const t = isoIST(), y = addDays(t, -1);
  const range = ["logsheet", "billetstock", "stripmill", "bisdoc", "tc", "rmscrap", "slag", "offspec", "rmstock", "rmdesc", "debitnote"];
  const ms = t.slice(0, 8) + "01";
  // 15-Dec-2026: ERP Production is month-wise in the bot (whole months) - its ready copy is this month (1st .. today)
  return [["dash_daily", y, y], ["dash_period", ms, t], ["dash_mom", ms, t], ["dash_cal", t, t], ["mis", ms, t], ["erpprod", ms, t]].concat(range.map(k => [k, y, y]));
}

// ---------- Microsoft token (the cloud sync's sign-in; only read here, the sync keeps it fresh) ----------
async function msToken() {
  if (process.env.MS_ACCESS_TOKEN) return { token: process.env.MS_ACCESS_TOKEN, exp: Date.now() + 3600e3 };
  const r = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, grant_type: "refresh_token", refresh_token: process.env.MS_REFRESH_TOKEN || "", scope: SCOPE })
  });
  const tk = await r.json().catch(() => ({}));
  if (!tk.access_token) throw new Error("Microsoft sign-in of the cloud sync has expired - run \"Moltrix Microsoft login\" again.");
  console.log("::add-mask::" + tk.access_token);
  if (tk.refresh_token) console.log("::add-mask::" + tk.refresh_token);
  return { token: tk.access_token, exp: Date.now() + (Number(tk.expires_in) || 3600) * 1000 };
}

async function put(token, name, body, type) {   // OneDrive app folder: bot/<name>
  const base = `${GRAPH}/v1.0/me/drive/special/approot:/bot/${name}`;
  if (body.length <= 4 * 1024 * 1024) {
    const r = await fetch(base + ":/content", { method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": type }, body });
    if (!r.ok) throw new Error("OneDrive upload " + r.status);
    return;
  }
  const s = await fetch(base + ":/createUploadSession", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }) });
  const { uploadUrl } = await s.json();
  for (let i = 0; i < body.length; i += 5 * 1024 * 1024) {
    const part = body.subarray(i, Math.min(i + 5 * 1024 * 1024, body.length));
    const r = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Range": `bytes ${i}-${i + part.length - 1}/${body.length}` }, body: part });
    if (!r.ok && r.status !== 202) throw new Error("OneDrive upload part " + r.status);
  }
}

async function getJson(token, name) {   // OneDrive app folder: bot/<name> as JSON (null if missing)
  const r = await fetch(`${GRAPH}/v1.0/me/drive/special/approot:/bot/${name}:/content`, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) return null;
  return r.json().catch(() => null);
}

// every SOP / WI in English and Hindi as PDF (the app's own printable page); unchanged ones are skipped
async function sopAll(ctx, page, token) {
  const crypto = await import("node:crypto");
  // the documents: OneDrive app folder SOP/sop_list.json (09-Dec-2026: no longer in the public website)
  const sr = await fetch(`${GRAPH}/v1.0/me/drive/special/approot:/SOP/sop_list.json:/content`, { headers: { Authorization: "Bearer " + token } });
  if (!sr.ok) throw new Error("SOP/sop_list.json not readable in OneDrive (" + sr.status + ")");
  const local = await sr.json();
  await page.evaluate(async (L) => {
    if (L) { SOP_LIST = L; SOP_LOADED = true; }
    for (let i = 0; i < 100 && !SOP_LOADED; i++) await new Promise(r => setTimeout(r, 300));
    SIGNATURE_IMG = "";   // the SOP / WI footer already writes the name "Durgesh Mishra" under Prepared By - no signature picture
  }, local);
  const docs = await page.evaluate(() => SOP_LIST.map(x => ({ id: x.id, no: x.no, type: x.type, cat: x.cat || "",
    en: (x.en && x.en.short_title) || "", hi: (x.hi && x.hi.short_title) || "", hasHi: !!x.hi })));
  if (!docs.length) throw new Error("no SOP / WI documents found");
  const old = (await getJson(token, "sop/index.json")) || { docs: [] };
  const oldSum = {}; (old.docs || []).forEach(d => { oldSum[d.id] = d.sum || {}; });
  const pp = await ctx.newPage();
  const index = { at: Date.now(), docs: [] };
  let made = 0, kept = 0, bad = 0;
  for (const d of docs) {
    const e = { id: d.id, no: d.no, type: d.type, cat: d.cat, en: d.en, hi: d.hi, sum: {} };
    for (const lang of d.hasHi ? ["en", "hi"] : ["en"]) {
      const html = await page.evaluate(([id, l]) => sopPrintableHtml(SOP_LIST.find(x => x.id === id), l), [d.id, lang]);
      const sum = crypto.createHash("sha1").update(html).digest("hex").slice(0, 16);
      e.sum[lang] = sum;
      if (oldSum[d.id] && oldSum[d.id][lang] === sum) { kept++; continue; }
      try {
        await pp.setContent(html, { waitUntil: "load", timeout: 60000 });
        await pp.evaluate(() => document.fonts.ready);
        const pdf = await pp.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
        await put(token, `sop/${d.id}_${lang}.pdf`, pdf, "application/pdf");
        made++;
      } catch (x) { bad++; delete e.sum[lang]; out(`⚠️ ${d.no} ${lang}: ${String(x && x.message || x).slice(0, 120)}`); }
    }
    index.docs.push(e);
  }
  await put(token, "sop/index.json", Buffer.from(JSON.stringify(index)), "application/json");
  out(`✅ SOP / WI: ${docs.length} documents - ${made} PDF made, ${kept} unchanged${bad ? ", " + bad + " failed" : ""}.`);
  if (bad) process.exitCode = 1;
}

async function ping(what) {   // tell the bot to look now (its web app); harmless if anyone else calls it
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(PING)) return;
  try { await fetch(PING + "?ping=" + what, { method: "POST", body: "{}", redirect: "manual" }); } catch (e) {}
}

// ---------- inside the app page ----------
// once: the app signed in as the main account, its shared settings and logo loaded, every PDF caught
function pageInit({ email, token, exp }) {
  return (async () => {
    await msalReady;
    account = { username: email, homeAccountId: "cloud-runner", localAccountId: "cloud-runner", idTokenClaims: { preferred_username: email } };
    cachedAccessToken = token; cachedTokenExpiry = exp;
    getToken = async () => token;
    try { await waCloudPull(); } catch (e) {}        // the app's shared settings (layout etc.)
    try { await companyLoadCloud(); } catch (e) {}   // the company details saved in the app
    // 07-Dec-2026: reports for Telegram carry NO company logo (nor the Test Certificate letterhead picture), and in place
    // of the owner's signature only his name "Durgesh Mishra" (written where the signature picture goes)
    COMPANY.logo = ""; COMPANY.lw = 0; COMPANY.lh = 0; COMPANY.tc = ""; COMPANY.tcw = 0; COMPANY.tch = 0; COMPANY.gp = ""; COMPANY.gpw = 0; COMPANY.gph = 0;
    window.companyLoadCloud = async () => {};
    const c = document.createElement("canvas"); c.width = 760; c.height = 470;
    const g = c.getContext("2d"); g.fillStyle = "#14213d"; g.textAlign = "center"; g.textBaseline = "middle";
    let fs = 120; do { g.font = "bold " + fs + "px Arial, 'Liberation Sans', sans-serif"; fs -= 4; } while (g.measureText("Durgesh Mishra").width > 720 && fs > 40);
    g.fillText("Durgesh Mishra", c.width / 2, c.height / 2);
    SIGNATURE_IMG = c.toDataURL("image/png");
    window.loadSignature = async () => SIGNATURE_IMG; window.sigMissingWarn = () => {};
    window.showPdfPreview = function (doc, filename, title) {   // the app's one place where every PDF ends up
      try { addVerificationStamp(doc); } catch (e) {}
      window.__pdf = { b64: String(doc.output("datauristring")).split(",").pop(), filename: filename, title: title, ext: "pdf" };
    };
    // the Dashboard counts its numbers up (0.7 s animation); in the cloud the JPG is made at once, so show final values directly
    window.animateNumber = function (id, v, decimals, suffix) {
      const el = document.getElementById(id); if (!el) return;
      const n = parseFloat(v); el.textContent = isNaN(n) ? v : n.toFixed(decimals || 0) + (suffix || "");
    };
    window.showStickyJpgs = function (imgs, title) {   // the app's one place where every sticky-note JPG ends up
      const im = imgs && imgs[0]; if (!im) return;
      const fr = new FileReader();
      fr.onload = () => { window.__pdf = { b64: String(fr.result).split(",").pop(), filename: im.name, title: String(title || "").replace(/ - JPG$/, ""), ext: "jpg" }; };
      fr.readAsDataURL(im.blob);
    };
    return true;
  })();
}
// per report: set its inputs and start the app's own report
function pageRun({ rep, from, to }) {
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
    rmstock:    { ids: ["stockFromDateStock", "stockToDateStock"], run: async () => { await loadStockReport(); document.getElementById("stockReportPdfBtn").click(); } },
    rmdesc:     { ids: ["rmDashFromDate", "rmDashToDate"], run: async () => { await loadRawMaterialDashboard(); document.getElementById("rmDashPdfBtn").click(); } },
    erpprod:    { ids: ["erpProdFromDate", "erpProdToDate"], run: async () => { await loadErpProduction(); document.getElementById("erpProdPdfBtn").click(); } },
    debitnote:  { ids: ["debitFromDate", "debitToDate"], run: async () => { await loadDebitNoteData(); document.getElementById("debitPdfBtn").click(); } },
    billetcum:  { run: () => document.getElementById("bcPdfBtn").click() },
    // the Dashboard, as the app's own "JPG (sticky note)" - only when the data really loaded (never a blank picture)
    dash_daily: { one: "dashDate", run: async () => { await loadDashboard(); loaded(); await insight(); document.getElementById("dashDailyJpgBtn").click(); } },
    dash_period:{ ids: ["dashFromDate", "dashToDate"], run: async () => { await loadMonthlyDashboard(); loaded(); document.getElementById("dashPeriodJpgBtn").click(); } },
    dash_mom:   { month: "momMonth", run: async () => { await loadMonthOverMonth(); loaded(); document.getElementById("momJpgBtn").click(); } },
    dash_cal:   { run: async () => { await loadContributionCalendar(); loaded(); document.getElementById("calendarJpgBtn").click(); } }
  };
  // the app's own load ended with an error (no file, no data for the date...): stop with its message
  function loaded() { const st = document.getElementById("status"); if (st && st.className === "err") throw new Error(st.textContent); }
  // the Daily Summary's month insight line is made in the background - give it up to 8 s so the JPG has it, as in the app
  async function insight() {
    for (let i = 0; i < 40; i++) { const b = document.getElementById("insightsNarrative"); if (b && !b.classList.contains("hidden") && b.textContent.trim()) return; await new Promise(r => setTimeout(r, 200)); }
  }
  const R = REPORTS[rep];
  if (!R) return { err: "unknown report " + rep };
  window.__pdf = null; window.__runErr = "";
  const set = (id, v) => { const el = document.getElementById(id); if (!el) throw new Error("input " + id + " missing"); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  try {
    if (R.ids) { set(R.ids[0], from); set(R.ids[1], to); }
    if (R.one) set(R.one, to);
    if (R.month) set(R.month, from.slice(0, 7));
  } catch (e) { return { err: String(e.message || e) }; }
  ["status", "bcStatus"].forEach(id => { const el = document.getElementById(id); if (el) { el.className = ""; el.textContent = ""; } });
  Promise.resolve().then(R.run).catch(e => { window.__runErr = String(e && e.message || e); });
  return { started: true };
}
function pageState() {
  const st = id => { const el = document.getElementById(id); return el ? { c: el.className, t: String(el.textContent || "").slice(0, 300) } : { c: "", t: "" }; };
  return { pdf: window.__pdf, err: window.__runErr, s: st("status"), b: st("bcStatus") };
}

// 14-Dec-2026: Telegram gets reports as JPG pictures, not PDF - every page of the app's own PDF drawn to a JPG
// (pdf.js in the page, ~1800 px on the long side), at most MAX_JPG pages; the PDF is still saved next to them.
const MAX_JPG = 40;
async function pageJpgs({ b64, max }) {
  const lib = await loadPdfJs();
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const pdf = await lib.getDocument({ data: u8 }).promise, jpgs = [];
  if (pdf.numPages > 1) return { pages: pdf.numPages, jpgs };   // 15-Dec-2026: a report of more than one page goes as the PDF
  for (let i = 1; i <= Math.min(pdf.numPages, max); i++) {
    const pg = await pdf.getPage(i), v1 = pg.getViewport({ scale: 1 });
    const v = pg.getViewport({ scale: Math.min(3, 2200 / Math.max(v1.width, v1.height)) });
    const c = document.createElement("canvas"); c.width = Math.round(v.width); c.height = Math.round(v.height);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: v }).promise;
    // 15-Dec-2026: only the part of the page that has the report (the white rest of the page cut off), with a small margin
    let out = c;
    try {
      const W = c.width, H = c.height, px = g.getImageData(0, 0, W, H).data, ink = (x, y) => { const k = (y * W + x) * 4; return px[k] < 235 || px[k + 1] < 235 || px[k + 2] < 235; };
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (ink(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 > x0 && y1 > y0) {
        const m = Math.round(Math.max(W, H) * 0.012);
        x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
        // a tall white gap inside (e.g. between the table and the footer at the bottom of the page) shrinks to a small one
        const rowInk = y => { for (let x = x0; x <= x1; x += 2) if (ink(x, y)) return true; return false; };
        const gap = m * 2, bands = [];
        let y = y0, run = 0, from = y0;
        for (; y <= y1; y++) {
          if (rowInk(y)) { if (run > gap) { bands.push([from, y - run + gap / 2]); from = y - gap / 2; } run = 0; }
          else run++;
        }
        bands.push([from, y1 + 1]);
        const outH = bands.reduce((t, b) => t + Math.max(0, Math.round(b[1] - b[0])), 0), outW = x1 - x0 + 1;
        if (outW * outH < W * H * 0.97) {
          out = document.createElement("canvas"); out.width = outW; out.height = outH;
          const o = out.getContext("2d"); o.fillStyle = "#fff"; o.fillRect(0, 0, outW, outH);
          let oy = 0;
          for (const [a, b] of bands) { const h = Math.max(0, Math.round(b - a)); if (h) o.drawImage(c, x0, Math.round(a), outW, h, 0, oy, outW, h); oy += h; }
        }
      }
    } catch (e) {}
    // a very wide, short picture is cut at both sides in the Telegram chat: white above / below up to 2.3 : 1
    if (out.width / out.height > 2.3) {
      const p2 = document.createElement("canvas"); p2.width = out.width; p2.height = Math.ceil(out.width / 2.3);
      const q = p2.getContext("2d"); q.fillStyle = "#fff"; q.fillRect(0, 0, p2.width, p2.height);
      q.drawImage(out, 0, Math.round((p2.height - out.height) / 2)); out = p2;
    }
    jpgs.push(out.toDataURL("image/jpeg", 0.9).split(",").pop());
  }
  return { pages: pdf.numPages, jpgs };
}
async function toJpgs(page, r) {   // r = makeOne's result; adds r.jpgs (Buffers) + r.pages for a PDF
  if (!r.ok || r.ext !== "pdf") return r;
  try {
    const j = await page.evaluate(pageJpgs, { b64: r.buf.toString("base64"), max: MAX_JPG });
    r.pages = j.pages; if (j.jpgs.length) r.jpgs = j.jpgs.map(x => Buffer.from(x, "base64"));
  } catch (e) { out("⚠️ JPG pages not made: " + String(e && e.message || e).slice(0, 200)); }
  return r;
}
async function putJpgs(token, base, r) {   // bot/<base>_p1.jpg, _p2.jpg ...
  for (let i = 0; i < (r.jpgs || []).length; i++) await put(token, `${base}_p${i + 1}.jpg`, r.jpgs[i], "image/jpeg");
}

// one report in the open page -> { ok, buf, file, title } or { ok:false, error }
async function makeOne(page, dialogs, rep, from, to, maxMs) {
  dialogs.length = 0;
  const s = await page.evaluate(pageRun, { rep, from, to });
  if (s.err) return { ok: false, error: s.err };
  const until = Date.now() + maxMs;
  let st = null, okSince = 0;
  while (Date.now() < until) {
    await page.waitForTimeout(300);
    st = await page.evaluate(pageState);
    if (st.pdf) break;
    if (st.err || st.s.c === "err" || st.b.c === "err" || dialogs.length) break;
    // finished without a PDF (e.g. "No out-of-spec heats found ...") - the app's own message is the answer
    if (st.s.c === "ok" || st.b.c === "ok") { okSince = okSince || Date.now(); if (Date.now() - okSince > 2500) return { ok: false, info: true, error: (st.s.c === "ok" ? st.s.t : st.b.t).slice(0, 400) }; }
  }
  if (st && st.pdf) return { ok: true, buf: Buffer.from(st.pdf.b64, "base64"), file: st.pdf.filename, title: st.pdf.title, ext: st.pdf.ext || "pdf" };
  const why = (st && (st.err || (st.s.c === "err" && st.s.t) || (st.b.c === "err" && st.b.t))) || dialogs[0] || "no PDF in time" + (st && st.s.t ? " (" + st.s.t + ")" : "");
  return { ok: false, error: String(why).slice(0, 400) };
}

async function main() {
  if (!job || !REQ) throw new Error("JOB / REQ missing");
  const { token, exp } = await msToken();
  const me = await (await fetch(`${GRAPH}/v1.0/me?$select=userPrincipalName,mail`, { headers: { Authorization: "Bearer " + token } })).json().catch(() => ({}));
  const email = String(me.userPrincipalName || me.mail || "").toLowerCase();
  if (!email) throw new Error("Could not read the signed-in Microsoft account.");
  console.log("::add-mask::" + email);

  const { chromium } = createRequire((process.env.PW_DIR || "/tmp/mx") + "/")("playwright-core");
  const exe = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(p => p && fs.existsSync(p));
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    const ctx = await browser.newContext({ timezoneId: "Asia/Kolkata", locale: "en-IN", serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(em => {
      try {
        localStorage.setItem("roleCache:" + em, JSON.stringify({ r: "owner", t: Date.now() }));
        localStorage.setItem("ownerCfg", JSON.stringify({ owners: [em], viewers: [], revoke: [] }));
        localStorage.setItem("waSlotOn", "0");
      } catch (e) {}
    }, email);
    if (process.env.ROUTE_HOOK) await (await import(process.env.ROUTE_HOOK)).default(ctx);   // tests only
    const page = await ctx.newPage();
    const dialogs = [];
    page.on("dialog", d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
    await page.goto(APP_URL, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => typeof msalReady !== "undefined" && typeof showPdfPreview === "function" && typeof companyLoadCloud === "function", null, { timeout: 120000 });
    await page.evaluate(pageInit, { email, token, exp });

    if (REQ === "sopall") await sopAll(ctx, page, token);
    else if (REQ === "batch") {
      const index = { at: Date.now(), reports: {} };
      for (const [rep, from, to] of batchList()) {
        const r = await toJpgs(page, await makeOne(page, dialogs, rep, from, to, 90000));
        if (r.ok) { await put(token, "ready/" + rep + "." + r.ext, r.buf, r.ext === "jpg" ? "image/jpeg" : "application/pdf"); await putJpgs(token, "ready/" + rep, r); }
        index.reports[rep] = r.ok ? { ok: true, from, to, file: r.file, title: r.title, ext: r.ext, jpgs: (r.jpgs || []).length, pages: r.pages || 1, at: Date.now() } : { ok: false, info: !!r.info, from, to, error: r.error, at: Date.now() };
        out(`${r.ok ? "✅" : "⚠️"} ${rep}${r.ok ? " (" + Math.round(r.buf.length / 1024) + " KB" + (r.jpgs ? ", " + r.jpgs.length + " JPG" : "") + ")" : ""}`);
      }
      await put(token, "ready/index.json", Buffer.from(JSON.stringify(index)), "application/json");
      // SOP / WI list changed in OneDrive since the bot's SOP PDFs were made? -> the workflow starts "sopall" next
      try {
        const m = await fetch(`${GRAPH}/v1.0/me/drive/special/approot:/SOP/sop_list.json?$select=lastModifiedDateTime`, { headers: { Authorization: "Bearer " + token } });
        const at = m.ok ? Date.parse((await m.json()).lastModifiedDateTime) : 0, si = await getJson(token, "sop/index.json");
        if (at && (!si || !si.at || at > si.at) && process.env.GITHUB_OUTPUT) { fs.appendFileSync(process.env.GITHUB_OUTPUT, "sop_changed=1\n"); out("ℹ️ SOP / WI list changed - SOP PDFs will be made again."); }
      } catch (e) {}
    } else {
      const [rep, from, to] = REQ.split("|");
      const r = await toJpgs(page, await makeOne(page, dialogs, rep, from, to, 240000));
      if (r.ok) { await put(token, job + "." + r.ext, r.buf, r.ext === "jpg" ? "image/jpeg" : "application/pdf"); await putJpgs(token, job, r); }
      await put(token, job + ".json", Buffer.from(JSON.stringify(r.ok ? { ok: true, file: r.file, title: r.title, ext: r.ext, size: r.buf.length, jpgs: (r.jpgs || []).length, pages: r.pages || 1 } : { ok: false, info: !!r.info, error: r.error })), "application/json");
      out(r.ok ? `✅ ${rep}: ${r.ext.toUpperCase()} made (${Math.round(r.buf.length / 1024)} KB${r.jpgs ? ", " + r.jpgs.length + " JPG" : ""}).` : `⚠️ ${rep}: not made.`);
      await ping("job");
    }
  } finally { await browser.close(); }
}

main().catch(async e => {
  out("❌ " + (e && e.message || e));
  if (REQ !== "batch" && REQ !== "sopall") {
    try { const { token } = await msToken(); await put(token, job + ".json", Buffer.from(JSON.stringify({ ok: false, error: String(e && e.message || e).slice(0, 400) })), "application/json"); } catch (x) {}
    await ping("job");
  }
  process.exit(1);
});
