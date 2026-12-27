// WhatsApp message readers: made-up sample messages (no plant data) -> what the app reads from them.
// Runs the app's own parseMessage / parseConsumptionMessage / parseRhfTransferMessage in headless Chrome and
// compares every field. A change that reads a message differently makes this fail - check, then update the case.
// Run: python3 -m http.server 8123 & node tests/wa-parse.test.mjs   (PW_PATH = playwright-core, if not installed)
import fs from "node:fs"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PW_PATH || "playwright-core");
const BASE = "http://localhost:8123";
const CASES = [
 {
  "name": "heat - long format, feed + bypass + chemistry",
  "kind": "heat",
  "msg": "Date 05/11/2026\nH.no 5.11.3\nSection 160x160\nFeeded Strip Mill\n3mtr=2\n4mtr=10\n5mtr=0\n6mtr=1\nTOTAL PCS=13\nBy pass billet of CCM\n4mtr=3\nTOTAL PCS=3\nChemical report\nC% = 0.182\nMn% = 0.610\nSi% = 0.150\nS% = 0.032\nP% = 0.028",
  "expect": {
   "heatKey": "5.11.3",
   "furnace": "",
   "dateLine": {
    "date": 5,
    "month": 11,
    "year": 2026
   },
   "hot": {
    "3": 2,
    "4": 10,
    "5": 0,
    "6": 1
   },
   "byp": {
    "3": 0,
    "4": 3,
    "5": 0,
    "6": 0
   },
   "grp130": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "hotout": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "gotHot": true,
   "gotByp": true,
   "got130": false,
   "gotHotOut": false,
   "chem": {
    "C": 0.182,
    "MN": 0.61,
    "SI": 0.15,
    "S": 0.032,
    "P": 0.028
   },
   "hotTotalStated": 13,
   "bypTotalStated": 3,
   "grp130TotalStated": null,
   "hotoutTotalStated": null,
   "sz": 160,
   "heatFixedFrom": null,
   "heatIssue": null
  }
 },
 {
  "name": "heat - no dots in heat no, remark stops reading",
  "kind": "heat",
  "msg": "Date 06/11\nHeat 6.11.12\nFeed 130x130\n4mtr=8\nRemark: 3x4m kept aside by pass",
  "expect": {
   "heatKey": "6.11.12",
   "furnace": "",
   "dateLine": {
    "date": 6,
    "month": 11,
    "year": null
   },
   "hot": {
    "3": 0,
    "4": 8,
    "5": 0,
    "6": 0
   },
   "byp": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "grp130": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "hotout": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "gotHot": true,
   "gotByp": false,
   "got130": false,
   "gotHotOut": false,
   "chem": {
    "C": null,
    "MN": null,
    "SI": null,
    "S": null,
    "P": null
   },
   "hotTotalStated": null,
   "bypTotalStated": null,
   "grp130TotalStated": null,
   "hotoutTotalStated": null,
   "sz": 130,
   "heatFixedFrom": null,
   "heatIssue": null
  }
 },
 {
  "name": "heat - short format (size = pcs + length)",
  "kind": "heat",
  "msg": "Date 07/11/2026\nH no 7.11.1\nNo of Billets\n160×160MM=02pcs4mtr\nSTRIP MILL\n160×160MM=12pcs4mtr\n160×160MM=01pcs6mtr",
  "expect": {
   "heatKey": "7.11.1",
   "furnace": "",
   "dateLine": {
    "date": 7,
    "month": 11,
    "year": 2026
   },
   "hot": {
    "3": 0,
    "4": 12,
    "5": 0,
    "6": 1
   },
   "byp": {
    "3": 0,
    "4": 2,
    "5": 0,
    "6": 0
   },
   "grp130": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "hotout": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "gotHot": true,
   "gotByp": true,
   "got130": false,
   "gotHotOut": false,
   "chem": {
    "C": null,
    "MN": null,
    "SI": null,
    "S": null,
    "P": null
   },
   "hotTotalStated": null,
   "bypTotalStated": null,
   "grp130TotalStated": null,
   "hotoutTotalStated": null,
   "sz": 160,
   "heatFixedFrom": null,
   "heatIssue": null
  }
 },
 {
  "name": "heat - chemistry only",
  "kind": "heat",
  "msg": "H.no 8.11.4\nChemical report\nC=0.21\nMn=0.55\nSi=0.18\nS=0.030\nP=0.025",
  "expect": {
   "heatKey": "8.11.4",
   "furnace": "",
   "dateLine": null,
   "hot": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "byp": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "grp130": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "hotout": {
    "3": 0,
    "4": 0,
    "5": 0,
    "6": 0
   },
   "gotHot": false,
   "gotByp": false,
   "got130": false,
   "gotHotOut": false,
   "chem": {
    "C": 0.21,
    "MN": 0.55,
    "SI": 0.18,
    "S": 0.03,
    "P": 0.025
   },
   "hotTotalStated": null,
   "bypTotalStated": null,
   "grp130TotalStated": null,
   "hotoutTotalStated": null,
   "sz": 160,
   "heatFixedFrom": null,
   "heatIssue": null
  }
 },
 {
  "name": "consumption",
  "kind": "cons",
  "msg": "Consumption\nDate: 05/11/2026\nLumps = 410.5\nFines - 120\nPellets: 30\nSteel melting scrap = 12.25\nPig iron = 0\nCI Mix Scrap = 4",
  "expect": {
   "iso": "2026-11-05",
   "values": {
    "lumps": 410.5,
    "fines": 120,
    "pellets": 30,
    "steelMeltingScrap": 12.25,
    "magMaterial": null,
    "rollingMillScrap": null,
    "msScrap": null,
    "ciMixScrap": 4,
    "pigIron": 0,
    "overSizeMag": null
   }
  }
 },
 {
  "name": "RHF transfer - own and party billets",
  "kind": "rhf",
  "msg": "Billets Transferred - SMS TO RHF\nDay+night 05.11.2026\n20 pcs 160x4m (MIPPL)\n6 pcs 130x6m\n10 pcs 160x4.0m (Party A)\n4 pcs 160x5m (Party A)\n2 pcs 110x4m (MIPPL)",
  "expect": {
   "dateISO": "2026-11-05",
   "own": {
    "130": {
     "3": 0,
     "4": 0,
     "5": 0,
     "6": 6
    },
    "160": {
     "3": 0,
     "4": 20,
     "5": 0,
     "6": 0
    }
   },
   "ownSizes": [
    "160",
    "130"
   ],
   "party": {
    "PARTY A|160": 14
   },
   "bad": [
    "2 pcs 110×4m (only 130/160 and 3-6 m go to the logsheet)"
   ]
  }
 },
 {
  "name": "RHF transfer - no date",
  "kind": "rhf",
  "msg": "Billets Transferred - SMS TO RHF\n20 pcs 160x4m",
  "expect": {
   "error": "RHF transfer: date (dd.mm.yyyy) not found"
  }
 }
];
const b = await chromium.launch({ executablePath: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(p => fs.existsSync(p)), headless: true, args: ["--no-sandbox"] });
const ctx = await b.newContext({ serviceWorkers: "block" });
await ctx.route("**/*", r => r.request().url().startsWith(BASE) ? r.continue() : r.abort());
const p = await ctx.newPage();   // (sign-in parts fail here without the network - not needed for the readers)
await p.goto(BASE + "/index.html", { waitUntil: "load" }); await p.waitForTimeout(1500);
const got = await p.evaluate(cs => cs.map(c => { const f = { heat: parseMessage, cons: parseConsumptionMessage, rhf: parseRhfTransferMessage }[c.kind]; return JSON.parse(JSON.stringify(f(c.msg))); }), CASES);
// 27-Dec-2026: a day-shift RHF message sent in the evening with yesterday's date is not used; in the morning, for today, or headed Day+night it is
const late = await p.evaluate(() => { const T = (d, h) => "Billets Transferred\n" + d + "\n" + h + "\nSMS TO RHF\n20 pcs 160x4m (MIPPL)\n017 pcs\n160x(mippl)", f = (h, d, at) => !!rhfDayShiftLate(T(d, h), parseRhfTransferMessage(T(d, h)), new Date(at));
  return [f("Day shift", "05.11.2026", "2026-11-06T20:02:00+05:30"), f("Day shift", "05.11.2026", "2026-11-06T07:50:00+05:30"), f("Day+night shift", "05.11.2026", "2026-11-06T20:02:00+05:30"), f("Day shift", "06.11.2026", "2026-11-06T20:02:00+05:30"), parseRhfTransferMessage(T("05.11.2026", "Day shift")).bad.length].join(); });
if (process.env.RHF) console.log(JSON.stringify(await p.evaluate(L => L.map(o => { const P = parseRhfTransferMessage(o.t), l = rhfDayShiftLate(o.t, P, new Date(o.rt.replace(" ", "T") + "+05:30")); return [o.row, o.rt.slice(0, 16), P.dateISO, l ? "BLOCKED" : "", (P.bad || []).join(" / "), P.own, P.party]; }).filter(x => x[3] || x[4] || x[0] > 6500), JSON.parse(fs.readFileSync(process.env.RHF, "utf8"))), null, 0).replace(/\],\[/g, "],\n["));
await b.close();
let bad = 0;
if (late !== "true,false,false,false,1") { bad++; console.log("✗ RHF day-shift message with an old date: " + late); }
const diff = (a, e, path) => {
  if (e !== null && typeof e === "object") { for (const k of new Set([...Object.keys(e), ...Object.keys(a || {})])) diff((a || {})[k], e[k], path + "." + k); return; }
  if (a !== e) { bad++; console.log(`  ✗ ${path}: got ${JSON.stringify(a)}, expected ${JSON.stringify(e)}`); }
};
CASES.forEach((c, i) => { const before = bad; diff(got[i], c.expect, ""); console.log(`${bad === before ? "✓" : "✗"} ${c.name}`); });
console.log(bad ? `${bad} difference(s)` : "All WhatsApp reader cases pass.");
process.exit(bad ? 1 : 0);
