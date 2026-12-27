// 22-Dec-2026 - known security flaws in the libraries Moltrix uses (Dependabot cannot see them: they are plain files / CDN links).
// Run by .github/workflows/libs-check.yml every month and when vendor/ changes, or by hand:   node tools/libs-check.mjs
// The versions are read from the app itself (vendor/<name>-<version>/, jszip.min.js, cdn.jsdelivr.net links) and asked from the
// npm advisory service. Writes libs-report.md and exits 2 when a flaw is found, 1 when the check itself could not be done.
import fs from "node:fs";
const NAMES = { "msal-browser": "@azure/msal-browser", pdfjs: "pdfjs-dist", univer: "@univerjs/core", baloo2: "@fontsource/baloo-2", kalam: "@fontsource/kalam", "press-start-2p": "@fontsource/press-start-2p", "cormorant-sc": "@fontsource/cormorant-sc" };   // folder name -> npm name where they differ
// looked at by hand: the flaw cannot be used in Moltrix ("package@version GHSA-id": reason)
const ACCEPTED = {};
const libs = {}, add = (n, v) => { (libs[n] = libs[n] || new Set()).add(v); };
for (const d of fs.readdirSync("vendor")) {
  const m = /^(.+)-(\d+\.\d+\.\d+)$/.exec(d);
  if (!m) { console.log("❌ vendor/" + d + ": folder name must end with -<version>"); process.exit(1); }
  add(NAMES[m[1]] || m[1], m[2]);
}
const jz = /JSZip v(\d+\.\d+\.\d+)/.exec(fs.readFileSync("jszip.min.js", "utf8").slice(0, 400)); if (jz) add("jszip", jz[1]);
for (const f of ["index.html", "scr-bg.html", ...fs.readdirSync("js").map(x => "js/" + x)])
  for (const m of fs.readFileSync(f, "utf8").matchAll(/cdn\.jsdelivr\.net\/npm\/((?:@[\w.-]+\/)?[\w.-]+)@v?(\d+\.\d+\.\d+)/g)) add(m[1], m[2]);
const body = Object.fromEntries(Object.entries(libs).map(([n, v]) => [n, [...v]]));
let ans;
for (let i = 0; i < 3 && !ans; i++) {
  try {
    const r = await fetch("https://registry.npmjs.org/-/npm/v1/security/advisories/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    ans = await r.json();
  } catch (e) { console.log("try " + (i + 1) + ": " + e.message); await new Promise(r => setTimeout(r, 5000)); }
}
if (!ans) { console.log("❌ the advisory service did not answer"); process.exit(1); }
const found = [];
for (const [n, list] of Object.entries(ans)) for (const a of list) {
  const id = (/GHSA-[\w-]+/.exec(a.url || "") || [String(a.id)])[0], v = body[n].join(", ");
  if (body[n].every(x => ACCEPTED[`${n}@${x} ${id}`])) { console.log(`ℹ️ ${n} ${v}: ${id} accepted`); continue; }
  found.push(`- **${n} ${v}** (${a.severity}): ${a.title} - affected: \`${a.vulnerable_versions}\` - ${a.url}`);
}
console.log("Checked: " + Object.entries(body).map(([n, v]) => n + " " + v.join("/")).join(", "));
if (found.length) { fs.writeFileSync("libs-report.md", "Known security flaws in libraries inside Moltrix:\n\n" + found.join("\n") + "\n"); console.log(found.join("\n")); process.exit(2); }
console.log("✅ no known flaw");
