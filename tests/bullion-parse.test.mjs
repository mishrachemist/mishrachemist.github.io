// offline check of tools/bullion-parse.mjs with a small page in the new layout (run: node tests/bullion-parse.test.mjs)
import { parseBullion } from "../tools/bullion-parse.mjs";
const data = { place: "India", stamp: "27 Nov 2026, 10:35 India time",
  gold: { pct: 1.88, rows: [{ k: "24C", h: "999", p: [12510, 125100, 1251000, 12510000, 389104, 145914] }, { k: "22C", h: "916", p: [11902, 119020, 1190200, 11902000, 370194, 138823] }] },
  silver: { pct: 4.22, rows: [{ k: "Fine", h: "999", p: [153, 1527, 15274, 152740, 4751, 1782] }] },
  series: { gold: { "2w": [["2026-11-26", 122790], ["2026-11-27", 125100]], "1y": [["2026-11-20", 122510]], "10y": [["2016-11", 28852]] }, silver: { "2w": [["2026-11-27", 152740]], "1y": [], "10y": [] } } };
const html = `<html><body>Gold 24 Carat Rate card Gold 24 Carat Fine gold ₹ 125,100 .00 Rupees per 10 grams ▲ +2,310.00 (+1.88%) today
 Silver 999 Rate card Silver 999 ₹ 152,740 .00 ▲ +6,190.00 (+4.22%) today
 Commodity exchange rates for India and the US, 27 Nov 2026, 10:35 India time.
 <p>Gold · India commodity exchange · ₹ per 10 g</p><b>₹</b> 124,465 ▲ +2,193 (+1.79%) Low 123,779 High 124,787 Previous close 122,272
 Change by period Gold 24 Carat per 10 g −20% 0% 1 day from ₹122,790 ▲ +1.88% 1 week from ₹122,510 ▲ +2.11% 1 month from ₹144,000 ▼ −13.13% 1 year from ₹126,180 ▼ −0.86%
 Silver 999 per 1 kg 1 day from ₹146,550 ▲ +4.22% 1 week from ₹149,590 ▲ +2.11% 1 month from ₹194,990 ▼ −21.67% 1 year from ₹163,130 ▼ −6.37% Where are we against the peak
 Bullions News menu ... Bullions News Gold Falls on Firm Dollar 26 Nov 2026 Silver Falls as Dollar Strengthens 25 Nov 2026 Advertisement
 <script type="application/json" id="bu-data">${JSON.stringify(data)}</script></body></html>`;
const d = parseBullion(html, { hist: { gold: [["2026-11-01", 140000]], silver: [] } });
const want = [d.source === "bu-data", d.updated === "Friday, 27 Nov 2026 10:35 AM", d.gold[0].k === 24 && d.gold[0].g10 === 125100, d.silver[0].p === 999 && d.silver[0].kg === 152740,
  d.head.gold.chg === 2310 && d.head.gold.pct === 1.88, d.change && d.change.gold[2].pct === -13.13 && d.change.dates[0] === "2026-11-26", d.live[0] && d.live[0].price === 124465 && d.live[0].name === "Gold · India MCX",
  d.news.length === 2, d.hist.gold.some(p => p[0] === "2026-11-01") && d.hist.gold[d.hist.gold.length - 1][0] === "2026-11-27"];
console.log(want.every(Boolean) ? "bullion parser: all checks passed" : "bullion parser FAILED " + JSON.stringify(want)); if (!want.every(Boolean)) process.exit(1);

// 22-Dec-2026 layout ("Karat", "Yesterday …", "India Commodity Exchange", headlines with links) - texts as shown on the page
{
  const T = `<h2>Gold 24 Karat</h2><p>Gold 24 Karat <span>Fine gold · hallmark 999</span></p><b>₹124,200.00</b> <i>₹ per 10 grams</i><p>Yesterday ₹124,860 <span>▼ −660 · −0.53%</span></p> Updated - 22 Dec 2026, 23:05 IST
   <h2>Silver 999</h2><p>Silver 999 <span>Fine silver · hallmark 999</span></p><b>₹146,080.00</b> <i>₹ per 1 kilogram</i><p>Yesterday ₹149,020 <span>▼ −2,940 · −1.97%</span></p> Updated - 22 Dec 2026, 23:05 IST
   <h3>Change by period</h3><h4>Gold 24 Karat per 10 g</h4> −30% −20% −10% 0% 1 day <i>from ₹124,860</i> ▼ −0.53% 1 week <i>from ₹127,500</i> ▼ −2.59% 1 month <i>from ₹122,530</i> ▲ +1.36% 1 year <i>from ₹137,070</i> ▼ −9.39%
   <h4>Silver 999 per 1 kg</h4> −30% 0% 1 day from ₹149,020 ▼ −1.97% 1 week from ₹151,890 ▼ −3.83% 1 month from ₹149,610 ▼ −2.36% 1 year from ₹212,860 ▼ −31.37% <h3>Where are we against the peak</h3>
   <h2>Live exchange rates</h2><p>22 Dec 2026, 23:05 IST.</p>
   Gold · ₹ per 10 g <i>India Commodity Exchange</i> <b>₹123,868</b> ▼ −719 (−0.58%) <i>Low 123,344</i> <i>High 124,946</i> Previous close 124,587
   Silver · ₹ per kg <i>India Commodity Exchange</i> <b><i>₹</i> 146,066</b> ▼ −2,752 (−1.85%) Low 145,156 High 148,792 Previous close 148,818
   Gold · $ per oz US Commodity Exchange $3,607.30 ▼ −28.60 (−0.79%) Low 3,583.90 High 3,646.40 Previous close 3,635.90
   Silver · $ per oz US Commodity Exchange $41.32 ▼ −0.99 (−2.34%) Low 40.88 High 42.52 Previous close 42.31
   <h2>How to read these rates</h2> Bullions News <a href="https://bullions.co.in/news/2026/12/silver-falls-x/"><b>Silver Falls as Investors Await Fed Insights</b> <i>22 Dec 2026</i></a>
   <a href="https://bullions.co.in/news/2026/12/gold-dips-x/"><b>Gold Dips as Fed Rate Hike Fears Loom</b> <i>22 Dec 2026</i></a> About India
   <script type="application/json" id="bu-data">${JSON.stringify(Object.assign({}, data, { stamp: "22 Dec 2026, 23:05 IST" }))}</script>`;
  const r = parseBullion(T), bad = [];
  const eq = (a, b, w) => { if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(w + ": " + JSON.stringify(a)); };
  eq([r.head.gold.yest, r.head.gold.chg, r.head.gold.pct], [124860, -660, -0.53], "gold card"); eq([r.head.silver.yest, r.head.silver.chg], [149020, -2940], "silver card");
  eq(r.change && r.change.gold.map(x => x.pct), [-0.53, -2.59, 1.36, -9.39], "gold change"); eq(r.change && r.change.silver[3], { price: 212860, pct: -31.37 }, "silver change");
  eq(r.live.map(x => [x.price, x.chg, x.low, x.high, x.prev, x.time]), [[123868, -719, 123344, 124946, 124587, "22 Dec, 23:05"], [146066, -2752, 145156, 148792, 148818, "22 Dec, 23:05"], [3607.3, -28.6, 3583.9, 3646.4, 3635.9, "22 Dec, 23:05"], [41.32, -0.99, 40.88, 42.52, 42.31, "22 Dec, 23:05"]], "live");
  eq(r.news.map(n => n.u), ["https://bullions.co.in/news/2026/12/silver-falls-x/", "https://bullions.co.in/news/2026/12/gold-dips-x/"], "news links");
  if (bad.length) { console.log("❌ 22-Dec layout: " + bad.join(" | ")); process.exit(1); }
  console.log("22-Dec-2026 layout: cards, change, live, news links OK");
}
