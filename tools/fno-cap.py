#!/usr/bin/env python3
"""25-Dec-2026: where are AMFI's half-yearly large / mid / small cap lists? (first look; prints only)"""
import re, urllib.request, urllib.parse
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept": "*/*"}
def get(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40) as r: return r.read(), r.status, r.headers.get("content-type")
    except Exception as e: return None, getattr(e, "code", type(e).__name__), None
for u in ("https://www.amfiindia.com/research-information/other-data/categorization-of-stocks", "https://www.amfiindia.com/otherdata/categorisation-of-stocks", "https://www.amfiindia.com/other-data/categorization-of-stocks", "https://www.amfiindia.com/otherdata/categorization-of-stocks"):
    b, s, c = get(u); print(s, c, len(b or b""), u)
    if b:
        t = b.decode("utf-8", "replace"); print(sorted(set(re.findall(r'[^"\'\s\\]*(?:apitali[sz]ation|MarketCap|ategori[sz]ation)[^"\'\s\\]*', t)))[:80])
for y, h in ((2021, "31Dec"), (2022, "30Jun"), (2024, "30Jun"), (2025, "31Dec"), (2026, "30Jun")):
    for f in (f"https://www.amfiindia.com/Themes/Theme1/downloads/AverageMarketCapitalization{h}{y}.xlsx", f"https://portal.amfiindia.com/spages/AverageMarketCapitalization{h}{y}.xlsx", f"https://www.amfiindia.com/uploads/AverageMarketCapitalization{h}{y}.xlsx"):
        b, s, c = get(f); print(s, c, len(b or b""), (b or b"")[:2], f)
