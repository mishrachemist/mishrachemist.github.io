// 22-Dec-2026 - security guard, run by the "Test" workflow on every push:   node tools/security-check.mjs
// Fails when a key / password file gets into the repo, a page loses its Content-Security-Policy, an outside script has no
// integrity check, eval appears in the app's own code, or the Android app allows web debugging. Never prints a found key.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(f => f && fs.existsSync(f));
const bad = [], own = f => !/^vendor\/|\.min\.js$/.test(f);
const read = f => fs.readFileSync(f, "utf8");
const KEYS = { "Google API key": /AIza[0-9A-Za-z_-]{35}/, "Groq key": /gsk_[A-Za-z0-9]{30,}/, "GitHub token": /gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}/,
  "Telegram bot token": /\b\d{8,11}:AA[A-Za-z0-9_-]{32,}/, "Anthropic / OpenAI key": /\bsk-[A-Za-z0-9_-]{32,}/, "private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/, "AWS key": /\bAKIA[0-9A-Z]{16}\b/ };
for (const f of files) {
  if (/(^|\/)\.env(\.|$)|\.(jks|keystore|p12|pem)$|(^|\/)google-services\.json$|service-account.*\.json$/i.test(f)) bad.push(`${f}: secret file in the repo`);
  if (!own(f) || !/\.(js|mjs|gs|html|css|json|yml|java|gradle|xml|py|md|txt|macro)$/.test(f)) continue;
  const t = read(f);
  for (const [n, re] of Object.entries(KEYS)) if (re.test(t)) bad.push(`${f}: ${n}`);
  if (/^(js\/|erpfill\.js|index\.html|scr-bg\.html|service-worker\.js|tools\/tg-chart-shell|tools\/sec-chart-shell)/.test(f) && /\beval\(|\bnew Function\(/.test(t)) bad.push(`${f}: eval / new Function`);
  if (f.endsWith(".java") && /setWebContentsDebuggingEnabled\(\s*true/.test(t)) bad.push(`${f}: web debugging is on`);
}
for (const f of ["index.html", "scr-bg.html", "tg-chart.html", "sec-chart.html"]) {
  const m = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read(f));
  if (!m) { bad.push(`${f}: no Content-Security-Policy`); continue; }
  if (/'unsafe-eval'/.test(m[1])) bad.push(`${f}: CSP allows eval`);
  if (/(script|worker|connect)-src[^;]*\shttps:\/\/cdn\.jsdelivr\.net(\s|;|$)/.test(m[1])) bad.push(`${f}: CSP allows every jsdelivr package`);
  if (!/object-src 'none'/.test(m[1])) bad.push(`${f}: CSP without object-src 'none'`);
}
for (const x of read("index.html").match(/<script[^>]+src="https:[^>]+>/g) || []) if (!/integrity="sha\d+-/.test(x)) bad.push("index.html: outside script without integrity: " + x.slice(0, 120));
for (const f of files.filter(f => /^js\//.test(f))) {
  const L = read(f);
  const n = (L.match(/https:\/\/cdn\.jsdelivr\.net\/[^"'`\s]+\.js/g) || []).filter(u => !/worker/.test(u)).length, i = (L.match(/\.integrity\s*=\s*"sha/g) || []).length;
  if (n > i) bad.push(`${f}: outside script without integrity`);
}
if (bad.length) { bad.forEach(b => console.log("❌ " + b)); process.exit(1); }
console.log(`✅ security check: ${files.length} files, no problem found`);
