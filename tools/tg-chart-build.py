"""Makes tg-chart.html (the 📈 Chart button of the Moltrix Telegram bots) from the V5 dashboards' chart popup code.
Usage: python3 tools/tg-chart-build.py <path to V5_PRO_ENGINE.gs of mishrachemist/v5-dashboard-scripts>
Run it again whenever the dashboards' chart popup changes, so the Telegram chart stays the same."""
import json, sys, re
src = open(sys.argv[1], encoding="utf-8").read()
line = [l for l in src.split("\n") if l.startswith("const DASH2_HTML = ")][0]
h = json.loads(line[len("const DASH2_HTML = "):].rstrip(";"))
a = h.index("/* ---------- candle chart popup"); b = h.index("/* ---------- language switch", a)
c = h.index("/* ---- drawing tools on the chart"); d = h.index("</script>", c)
for name in ("function lgEsc", "function lg("):
    if name in h[a:b] or name in h[c:d]: pass
code = h[a:b] + "\n" + h[c:d]
# 22-Dec-2026 security: the chart library comes from this site (vendor/), not from unpkg.com
LIB = '''"https:" + "/" + "/unpkg.com/lightweight-charts@4.1.3/dist/lightweight-charts.standalone.production.js"'''
assert LIB in code, "chart library address changed in the dashboards - check vendor/lightweight-charts"
code = code.replace(LIB, '"vendor/lightweight-charts-4.1.3/lightweight-charts.standalone.production.js"')
page = open(sys.argv[0].replace("tg-chart-build.py", "tg-chart-shell.html"), encoding="utf-8").read()
out = page.replace("/*__CHART_CODE__*/", code.replace("</script", "<\\/script"))
open(sys.argv[0].replace("tools/tg-chart-build.py", "tg-chart.html"), "w", encoding="utf-8").write(out)
print("tg-chart.html", len(out), "bytes")
# 26-Dec-2026: sec-chart.html, the same chart on the seconds the Android app records from Dhan (F&O -> Log -> Paper robot -> Seconds chart)
import os
def one(s, x, y):
    assert s.count(x) == 1, (s.count(x), x[:70]); return s.replace(x, y)
i = code.index("const CS_TF = ["); j = code.index("]];", i) + 3
sec = code[:i] + 'const CS_TF = [["1s", "1s"], ["5s", "5s"], ["10s", "10s"], ["15s", "15s"], ["30s", "30s"], ["1m", "1m"], ["2m", "2m"], ["3m", "3m"], ["5m", "5m"], ["15m", "15m"], ["1h", "1h"], ["1d", "1 day"]];' + code[j:]
sec = one(sec, 'const grp = [["Minutes",', 'const grp = [["Seconds", CS_TF.filter(t => /s$/.test(t[0]))], ["Minutes",')
sec = one(sec, "secondsVisible: false", "secondsVisible: /s$/.test(d.tf)")
sec = one(sec, "const CS_LIVE_MS = 30000;", "const CS_LIVE_MS = 1000;")
sec = one(sec, "setInterval(csLiveTick, CS_LIVE_MS);", "setInterval(() => scTick(), CS_LIVE_MS);")
sec = one(sec, '(every ${csFeedOk() ? "second" : "30 s"}${csFeedOld()}${at', "(every second${at")
sec = one(sec, "setInterval(csFeedRun, 1000);", "")      # its prices come from the phone, never from the internet
sec = one(sec, "data: Yahoo Finance (${d.ysym})", 'data: ${d.src || "Dhan"}')
sec = one(sec, 'if (I.yhi) { const ms = keys.map', 'if (0) { const ms = keys.map')      # no 52-week high on one day's seconds
sec = one(sec, 'if (I.ath) { const a = csAth', 'if (0) { const a = csAth')      # nor an all-time high: Dhan's candles here do not begin with the share's first day
here = os.path.dirname(sys.argv[0])
page = open(os.path.join(here, "sec-chart-shell.html"), encoding="utf-8").read()
out = page.replace("/*__CHART_CODE__*/", sec.replace("</script", "<\\/script"))
open(os.path.join(here, "..", "sec-chart.html"), "w", encoding="utf-8").write(out)
print("sec-chart.html", len(out), "bytes")
