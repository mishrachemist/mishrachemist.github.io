#!/usr/bin/env python3
"""27-Dec-2026: which shares are in NSE's 19 sector indices (Order Block page). Writes data/ob-sectors.json {made, d: {index: day read}, m: {index: [symbols]}}.
NSE switched off /api/equity-stockIndices (404 for every index); these are NSE's own constituent files. An index that cannot be read keeps its last good list and its day."""
import csv, datetime as dt, io, json, os, re, sys, time, urllib.request
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept": "*/*", "Referer": "https://www.niftyindices.com/"}
HOSTS = ["https://nsearchives.nseindia.com/content/indices/", "https://www.niftyindices.com/IndexConstituent/", "https://archives.nseindia.com/content/indices/"]
IX = {"NIFTY PSU BANK": ["psubanklist"], "NIFTY PRIVATE BANK": ["_privatebanklist", "privatebanklist"], "NIFTY BANK": ["banklist"], "NIFTY IT": ["itlist"], "NIFTY AUTO": ["autolist"],
      "NIFTY PHARMA": ["pharmalist"], "NIFTY HEALTHCARE INDEX": ["healthcarelist"], "NIFTY FMCG": ["fmcglist"], "NIFTY METAL": ["metallist"], "NIFTY REALTY": ["realtylist"],
      "NIFTY OIL & GAS": ["oilgaslist"], "NIFTY ENERGY": ["energylist"], "NIFTY MEDIA": ["medialist"], "NIFTY CONSUMER DURABLES": ["consumerdurableslist"],
      "NIFTY CAPITAL MARKETS": ["CapitalMarkets_list", "capitalmarkets_list", "capitalmarketslist", "CapitalMarketslist"], "NIFTY INDIA DEFENCE": ["indiadefence_list", "IndiaDefence_list", "indiadefencelist"],
      "NIFTY CHEMICALS": ["Chemicals_list", "chemicals_list", "chemicalslist", "Chemicalslist"], "NIFTY FINANCIAL SERVICES": ["financelist", "financialserviceslist"], "NIFTY INFRASTRUCTURE": ["infralist"]}
OUT = "data/ob-sectors.json"
def get(u):
    e = ""
    for k in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40) as r: return r.read().decode("utf-8-sig", "replace"), ""
        except Exception as x:
            e = str(getattr(x, "code", type(x).__name__))
            if e == "404": break
            time.sleep(2)
    return None, e
def symbols(t):
    R = list(csv.DictReader(io.StringIO(t))); k = next((c for c in (R[0] if R else {}) if (c or "").strip().lower() == "symbol"), None)
    if not k: return []
    return sorted({(r[k] or "").strip().upper() for r in R if re.fullmatch(r"[A-Z0-9&-]{1,20}", (r[k] or "").strip().upper()) and not (r[k] or "").strip().upper().startswith("DUMMY")})
def main():
    old = json.load(open(OUT)) if os.path.exists(OUT) else {"d": {}, "m": {}}; today = str(dt.date.today()); m, d, bad = {}, {}, []
    for ix, names in IX.items():
        got, tries = [], []
        for h in HOSTS:
            for n in names:
                t, e = get(f"{h}ind_nifty{n}.csv"); s = symbols(t) if t else []; tries.append(e or f"{len(s)} symbols")
                if 5 <= len(s) <= 60: got = s; break
            if got: print(f"{ix}: {len(got)} from {h}ind_nifty{n}.csv: {' '.join(got[:6])} …"); break
        if got: m[ix], d[ix] = got, today
        else:
            bad.append(ix); print(f"{ix}: NOT FOUND ({', '.join(tries)})")
            if ix in old["m"]: m[ix], d[ix] = old["m"][ix], old["d"][ix]
        time.sleep(.4)
    if len(m) < 10: sys.exit("too few lists - nothing written")
    if m != old["m"] or not old["m"]: json.dump({"made": today, "d": d, "m": m}, open(OUT, "w"), separators=(",", ":"), sort_keys=True); print("written")
    else: print("no change")
    if bad: print("::warning::NOT FOUND: " + ", ".join(bad))
main()
