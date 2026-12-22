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
