// Moltrix Bot - makes one of the app's own PDF reports in the cloud (headless Chrome running the app itself,
// so the PDF is exactly what the app makes) and puts it in the OneDrive app folder: bot/<job>.pdf + bot/<job>.json.
// The Telegram bot (Google Apps Script) picks it up from there and sends it. Started by .github/workflows/moltrix-bot-report.yml.
// Env: JOB (id), REQ ("report|YYYY-MM-DD|YYYY-MM-DD"), MS_REFRESH_TOKEN (or MS_ACCESS_TOKEN for a test), PW_DIR (playwright-core),
//      APP_URL (default the live app), CHROME (path, optional).
// The repo is public: nothing from the report is written to the log - only the report name, OK / error and the size.
import fs from "node:fs";
import { createRequire } from "node:module";

const CLIENT_ID = "0602bf34-628d-4364-97a9-ae6f0f2327ce";
const SCOPE = "offline_access https://graph.microsoft.com/Files.ReadWrite https://graph.microsoft.com/User.Read";
const APP_URL = process.env.APP_URL || "https://mishrachemist.github.io/";
const GRAPH = process.env.GRAPH_BASE || "https://graph.microsoft.com";
const job = String(process.env.JOB || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 40);
const [rep, from, to] = String(process.env.REQ || "").split("|");
const out = t => { console.log(t); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, t + "\n\n"); };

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

// ---------- inside the app page: set the report's inputs, run the app's own report, catch the PDF ----------
function pageStart({ email, token, exp, rep, from, to }) {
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
    billetcum:  { run: () => document.getElementById("bcPdfBtn").click() }
  };
  const R = REPORTS[rep];
  if (!R) return { err: "unknown report " + rep };
  return (async () => {
    await msalReady;
    account = { username: email, homeAccountId: "cloud-runner", localAccountId: "cloud-runner", idTokenClaims: { preferred_username: email } };
    cachedAccessToken = token; cachedTokenExpiry = exp;
    getToken = async () => token;
    try { await waCloudPull(); } catch (e) {}        // the app's shared settings (layout etc.)
    try { await companyLoadCloud(); } catch (e) {}   // the logo uploaded in the app
    window.__pdf = null; window.__runErr = "";
    window.showPdfPreview = function (doc, filename, title) {   // the app's one place where every PDF ends up
      try { addVerificationStamp(doc); } catch (e) {}
      window.__pdf = { b64: String(doc.output("datauristring")).split(",").pop(), filename: filename, title: title };
    };
    const set = (id, v) => { const el = document.getElementById(id); if (!el) throw new Error("input " + id + " missing"); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
    if (R.ids) { set(R.ids[0], from); set(R.ids[1], to); }
    if (R.month) set(R.month, from.slice(0, 7));
    ["status", "bcStatus"].forEach(id => { const el = document.getElementById(id); if (el) { el.className = ""; el.textContent = ""; } });
    Promise.resolve().then(R.run).catch(e => { window.__runErr = String(e && e.message || e); });
    return { started: true };
  })();
}

function pageState() {
  const st = id => { const el = document.getElementById(id); return el ? { c: el.className, t: String(el.textContent || "").slice(0, 300) } : { c: "", t: "" }; };
  return { pdf: window.__pdf, err: window.__runErr, s: st("status"), b: st("bcStatus") };
}

async function main() {
  if (!job || !rep) throw new Error("JOB / REQ missing");
  const { token, exp } = await msToken();
  const me = await (await fetch(`${GRAPH}/v1.0/me?$select=userPrincipalName,mail`, { headers: { Authorization: "Bearer " + token } })).json().catch(() => ({}));
  const email = String(me.userPrincipalName || me.mail || "").toLowerCase();
  if (!email) throw new Error("Could not read the signed-in Microsoft account.");
  console.log("::add-mask::" + email);

  let result;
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
    const s = await page.evaluate(pageStart, { email, token, exp, rep, from, to });
    if (s.err) throw new Error(s.err);
    const until = Date.now() + 240000;
    let st = null;
    while (Date.now() < until) {
      await page.waitForTimeout(1000);
      st = await page.evaluate(pageState);
      if (st.pdf) break;
      if (st.err || st.s.c === "err" || st.b.c === "err" || dialogs.length) break;
    }
    if (st && st.pdf) {
      const buf = Buffer.from(st.pdf.b64, "base64");
      await put(token, job + ".pdf", buf, "application/pdf");
      result = { ok: true, file: st.pdf.filename, title: st.pdf.title, size: buf.length };
      out(`✅ ${rep}: PDF made (${Math.round(buf.length / 1024)} KB).`);
    } else {
      const why = (st && (st.err || (st.s.c === "err" && st.s.t) || (st.b.c === "err" && st.b.t))) || dialogs[0] || "no PDF within 4 minutes" + (st && st.s.t ? " (" + st.s.t + ")" : "");
      result = { ok: false, error: String(why).slice(0, 400) };
      out(`⚠️ ${rep}: no PDF.`);
    }
  } finally { await browser.close(); }
  await put(token, job + ".json", Buffer.from(JSON.stringify(result)), "application/json");
}

main().catch(async e => {
  out("❌ " + (e && e.message || e));
  try { const { token } = await msToken(); await put(token, job + ".json", Buffer.from(JSON.stringify({ ok: false, error: String(e && e.message || e).slice(0, 400) })), "application/json"); } catch (x) {}
  process.exit(1);
});
