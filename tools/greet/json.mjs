// list.mjs -> greetings.json (read by the Android app and the cloud) and the same list inside js/greetings.js
import fs from "node:fs"; import LIST from "./list.mjs";
const L = LIST.map(([id, title, body, , dates, o = {}]) => ({ id, name: o.name || title.replace(/^(Happy|Merry) /, ""), title, body, dates }));
const root = new URL("../../", import.meta.url), js = new URL("js/greetings.js", root);
for (const g of L) for (const f of [g.id + ".jpg", g.id + "-n.jpg"]) if (!fs.existsSync(new URL("img/greet/" + f, root))) throw new Error("picture missing: " + f);
fs.writeFileSync(new URL("greetings.json", root), "[\n" + L.map(x => JSON.stringify(x)).join(",\n") + "\n]\n");
fs.writeFileSync(js, fs.readFileSync(js, "utf8").replace(/(\/\* LIST \*\/)[\s\S]*?(\/\* END \*\/)/, (a, x, y) => x + "[\n" + L.map(x => "    " + JSON.stringify(x)).join(",\n") + "\n  ]" + y));
console.log(L.length + " greetings");
