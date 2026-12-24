#!/usr/bin/env python3
"""24-Dec-2026: which shares were in NSE's F&O, month by month, with their lot sizes.
Source: NSE's own daily F&O bhavcopy (one day of every month). Writes data/fno-lists.json; months without a file are listed as missing."""
import csv, datetime as dt, io, json, math, os, sys, time, urllib.request, zipfile
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept": "*/*", "Referer": "https://www.nseindia.com/"}
MON = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()
def urls(d):
    m = MON[d.month - 1]
    new = f"content/fo/BhavCopy_NSE_FO_0_0_0_{d:%Y%m%d}_F_0000.csv.zip"; old = f"content/historical/DERIVATIVES/{d.year}/{m}/fo{d:%d}{m}{d.year}bhav.csv.zip"
    a, b = "https://nsearchives.nseindia.com/", "https://archives.nseindia.com/"
    return [a + new, a + old, b + old] if d >= dt.date(2024, 1, 1) else [a + old, b + old]
def get(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40) as r: return r.read(), 200
    except urllib.error.HTTPError as e: return None, e.code
    except Exception as e: return None, type(e).__name__
def parse(raw, d):
    z = zipfile.ZipFile(io.BytesIO(raw)); R = list(csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]), "utf-8", errors="replace"))); out = {}
    if "TckrSymb" in R[0]:
        for r in R:
            if r["FinInstrmTp"] != "STO": continue
            o = out.setdefault(r["TckrSymb"].strip(), {}); o.setdefault(r["XpryDt"], []).append(int(float(r["NewBrdLotQty"] or 0)))
        return {s: min((x for x in e[min(e)] if x > 0), default=None) for s, e in out.items()}
    for r in R:      # old layout: no lot size; every open interest is a multiple of the lot
        if r["INSTRUMENT"].strip() != "OPTSTK": continue
        x = dt.datetime.strptime(r["EXPIRY_DT"].strip().title(), "%d-%b-%Y").date(); o = out.setdefault(r["SYMBOL"].strip(), {}); g = o.setdefault(x, [0, 0])
        for f in ("OPEN_INT", "CHG_IN_OI"):
            v = abs(int(float(r[f] or 0)))
            if v: g[0] = math.gcd(g[0], v); g[1] += 1
    return {s: (e[min(e)][0] if e[min(e)][1] >= 8 else None) for s, e in out.items()}
def main():
    a, today, L, miss, why = dt.date(2021, 12, 1), dt.date.today(), {}, [], {}
    while a <= today:
        got = None
        for k in range(4, 12):      # the 5th of the month or the next trading day
            d = a + dt.timedelta(days=k)
            if d.weekday() > 4 or d >= today: continue
            for u in urls(d):
                raw, st = get(u); why[str(st)] = why.get(str(st), 0) + 1; time.sleep(0.6)
                if raw and raw[:2] == b"PK":
                    try: got = (d, parse(raw, d)); break
                    except Exception as e: print("  bad file", u, e)
            if got and len(got[1]) > 100: break
            got = None
        if got: L[f"{a:%Y-%m}"] = {"d": str(got[0]), "s": dict(sorted(got[1].items()))}; print(a.strftime("%Y-%m"), got[0], len(got[1]), "shares,", sum(v is None for v in got[1].values()), "without lot")
        else: miss.append(f"{a:%Y-%m}"); print(a.strftime("%Y-%m"), "MISSING")
        a = (a.replace(day=28) + dt.timedelta(days=5)).replace(day=1)
        if len(miss) >= 6 and not L: break
    print("answers:", why)
    if not L: print("NOTHING FOUND"); sys.exit(1)
    os.makedirs("data", exist_ok=True); json.dump({"src": "NSE F&O bhavcopy", "made": str(today), "missing": miss, "m": L}, open("data/fno-lists.json", "w"), separators=(",", ":"))
main()
