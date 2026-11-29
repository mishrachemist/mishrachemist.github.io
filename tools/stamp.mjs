// The app's code is in js/*.js and css/*.css; index.html loads each with ?v=<content hash>.
// After changing any of those files run:  node tools/stamp.mjs
// It puts the new hash into index.html, so phones get the new file (the old one stays cached under its old ?v=).
// The "Stamp app files" workflow runs this on every push to main as a safety net.
import fs from "node:fs";
import crypto from "node:crypto";
const file = new URL("../index.html", import.meta.url);
const html = fs.readFileSync(file, "utf8");
let n = 0;
const out = html.replace(/((?:src|href)=")((?:js|css)\/[\w.-]+\.(?:js|css))\?v=([0-9a-f]+)"/g, (all, pre, p, old) => {
  const h = crypto.createHash("sha256").update(fs.readFileSync(new URL("../" + p, import.meta.url))).digest("hex").slice(0, 10);
  if (h !== old) { n++; console.log(`${p}: ${old} -> ${h}`); }
  return `${pre}${p}?v=${h}"`;
});
// 28-Nov-2026: APP_BUILD - a fingerprint of the whole page (all ?v= hashes included). The service worker compares it to
// see that the site has a newer version (APP_VERSION only changes with the What's New note, so it can't tell).
// 29-Nov-2026: APP_BUILT - India date + time of the build, shown in the menu as the version ("v2026.11.29.1520");
// set only when the build id changes, so stamping again without changes leaves it alone.
const RE_B = /const APP_BUILD = "[0-9a-f]*";/, RE_T = /const APP_BUILT = "[0-9.]*";/;
const blank = s => s.replace(RE_B, 'const APP_BUILD = "";').replace(RE_T, 'const APP_BUILT = "";');
const build = crypto.createHash("sha256").update(blank(out)).digest("hex").slice(0, 10);
const oldBuild = (RE_B.exec(html) || [""])[0].replace(/\D*"([0-9a-f]*)".*/, "$1"), oldT = (/const APP_BUILT = "([0-9.]*)";/.exec(html) || [])[1] || "";
const ist = new Date(Date.now() + 5.5 * 3600e3).toISOString();   // India time
const built = build === oldBuild && oldT ? oldT : `${ist.slice(0, 4)}.${ist.slice(5, 7)}.${ist.slice(8, 10)}.${ist.slice(11, 13)}${ist.slice(14, 16)}`;
const out2 = out.replace(RE_B, `const APP_BUILD = "${build}";`).replace(RE_T, `const APP_BUILT = "${built}";`);
if (out2 !== html) { fs.writeFileSync(file, out2); if (!n) console.log("build id -> " + build); }
console.log(n ? `${n} file(s) re-stamped` : "all stamps up to date");
