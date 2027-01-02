// 02-Jan-2027 - what is already synced is never fetched again:  PW_PATH=... CHROME=... node tests/wa-state.test.mjs
import fs from "node:fs"; import http from "node:http"; import path from "node:path"; import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || "playwright"); let bad = 0; const ok = (n, c, x) => { console.log((c ? "✅ " : "❌ ") + n + (c ? "" : " - " + JSON.stringify(x))); if (!c) bad++; };
const T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const srv = http.createServer((q, r) => { const f = path.join(".", decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html")); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "Content-Type": T[path.extname(f)] || "application/octet-stream" }); r.end(e ? "" : b); }); }); await new Promise(z => srv.listen(0, z)); const B = `http://localhost:${srv.address().port}/`;
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox"] }), cx = await b.newContext({ serviceWorkers: "block" }); await cx.route("**/*", r => r.request().url().startsWith(B) ? r.continue() : r.abort()); const p = await cx.newPage(); p.on("dialog", d => d.dismiss()); await p.goto(B); await p.waitForTimeout(1500);
const R = await p.evaluate(async () => {
  const em = "o@x.com"; localStorage.setItem("roleCache:" + em, JSON.stringify({ r: "owner", t: Date.now() })); applyOwnerCfg({ owners: [em], viewers: [], revoke: [] }); account = { username: em, homeAccountId: "t", localAccountId: "t" }; getToken = async () => "t"; waFmtLoad = xlFmtLoad = async () => {};
  let cloud, fail = 0, asked = [], put = null; const real = window.fetch;
  window.fetch = async (u, o = {}) => { u = String(u); const J = v => new Response(JSON.stringify(v)); if (u.includes("wa_inbox_state")) { if (o.method === "PUT") { put = cloud = JSON.parse(o.body); return J({}); } if (fail-- > 0) throw new Error("net"); return J(cloud); } if (u.startsWith("https://inbox")) { const a = +/after=(\d+)/.exec(u)[1]; asked.push(a); return J({ ok: true, messages: [] }); } return real(u, o); };
  const K = (row, x = {}) => ({ waInboxUrl: "https://inbox/exec", waInboxToken: "k", waInboxLastRow: String(row), waInboxRetry: "[]", ...x });
  const go = async (L, lTs, C, cTs, f = 0) => { WA_SYNC_KEYS.forEach(k => localStorage.removeItem(k)); Object.entries(L).forEach(([k, v]) => localStorage.setItem(k, v)); localStorage.setItem("waStateTs", String(lTs)); cloud = { updatedAt: cTs, keys: C }; fail = f; asked = []; put = null; await waInboxFetch(); await new Promise(z => setTimeout(z, 60)); return { asked: asked.join(), row: localStorage.getItem("waInboxLastRow"), put: put && put.keys.waInboxLastRow, slots: localStorage.getItem("waSlots"), putSlots: put && put.keys.waSlots, st: document.getElementById("status").textContent.slice(0, 40) }; };
  const n = Date.now(), o = {};
  o.normal = await go(K(6964), n - 9e6, K(7000), n - 1e6);
  o.newerPhone = await go(K(6964, { waSlots: "04:00" }), n - 1000, K(7000, { waSlots: "every hour" }), n - 1e6);
  o.newerCloud = await go(K(7008), n - 9e6, K(7000, { waSlots: "05:00" }), n - 1e6);
  applyOwnerCfg({ owners: ["new@x.com", em], viewers: [], revoke: [] }); o.second = await go(K(6964), n - 9e6, K(7000), n - 1e6); applyOwnerCfg({ owners: [em], viewers: [], revoke: [] });
  o.net = await go(K(6964), n - 9e6, K(7000), n - 1e6, 9); o.once = await go(K(6964), n - 9e6, K(7000), n - 1e6, 1);
  o.hand = await go(K(6900, { waRowSetAt: String(n - 1000) }), n - 1000, K(7000), n - 1e6);
  o.handOther = await go(K(7000), n - 9e6, K(6900, { waRowSetAt: String(n - 2e6) }), n - 1e6);
  return o; });
ok("phone behind, cloud ahead: starts from the cloud's row", R.normal.asked === "7000", R.normal);
ok("phone's copy newer but behind: still the cloud's row, its own setting kept", R.newerPhone.asked === "7000" && R.newerPhone.put === "7000" && R.newerPhone.slots === "04:00" && R.newerPhone.putSlots === "04:00", R.newerPhone);
ok("phone ahead, cloud's copy newer: does not go back, takes the setting", R.newerCloud.asked === "7008" && R.newerCloud.put === "7008" && R.newerCloud.slots === "05:00", R.newerCloud);
ok("signed in with an owner e-mail that is not the first of the list: same memory", R.second.asked === "7000" && R.second.put === "7000", R.second); ok("OneDrive not reached: nothing fetched, nothing changed, said so", R.net.asked === "" && R.net.row === "6964" && !R.net.put && /^WhatsApp fetch not started/.test(R.net.st), R.net); ok("one failed try: tried again, right row", R.once.asked === "7000", R.once);
ok("row typed by hand may go back (this device / another)", R.hand.asked === "6900" && R.handOther.asked === "6900", [R.hand, R.handOther]);
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
