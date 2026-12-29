#!/usr/bin/env python3
"""26-Dec-2026: the days on which options of NIFTY, BANKNIFTY, FINNIFTY and (29-Dec-2026) MIDCPNIFTY really expired (weekly and monthly), and the next expiries known on the last day.
Source: NSE's daily F&O bhavcopy, every trading day since December 2021. Writes data/fno-index-expiries.json. The NIFTY days must be the ones already in the
file (made on 24-Dec-2026 from the same source), else nothing is written. A trading day without a file is named, never guessed."""
import csv, datetime as dt, io, json, sys, time, urllib.request, urllib.error, zipfile
from concurrent.futures import ThreadPoolExecutor
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept": "*/*", "Referer": "https://www.nseindia.com/"}
MON = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(); S = ("NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY")
def urls(d):
    m = MON[d.month - 1]; new = f"content/fo/BhavCopy_NSE_FO_0_0_0_{d:%Y%m%d}_F_0000.csv.zip"; old = f"content/historical/DERIVATIVES/{d.year}/{m}/fo{d:%d}{m}{d.year}bhav.csv.zip"; a, b = "https://nsearchives.nseindia.com/", "https://archives.nseindia.com/"
    return [a + new, a + old, b + old] if d >= dt.date(2024, 1, 1) else [a + old, b + old]
def one(d):
    last = None
    for k in range(3):
        for u in urls(d):
            try:
                with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60) as r: raw = r.read()
                if raw[:2] != b"PK": last = "no zip"; continue
                z = zipfile.ZipFile(io.BytesIO(raw)); out = {s: set() for s in S}
                for r in csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]), "utf-8", errors="replace")):
                    if "TckrSymb" in r:
                        if r["FinInstrmTp"] == "IDO" and r["TckrSymb"].strip() in out: out[r["TckrSymb"].strip()].add(r["XpryDt"][:10])
                    elif r["INSTRUMENT"].strip() == "OPTIDX" and r["SYMBOL"].strip() in out: out[r["SYMBOL"].strip()].add(str(dt.datetime.strptime(r["EXPIRY_DT"].strip().title(), "%d-%b-%Y").date()))
                time.sleep(.3); return d, out, None
            except urllib.error.HTTPError as e: last = e.code
            except Exception as e: last = type(e).__name__
            time.sleep(.3)
        if last == 404: break
        time.sleep(3)
    return d, None, last
def main():
    P = "data/fno-index-expiries.json"; J = json.load(open(P)); a, end = dt.date(2021, 12, 20), dt.date.today() - dt.timedelta(days=1); D = []
    while a <= end:
        D.append(a) if a.weekday() < 5 else None; a += dt.timedelta(days=1)
    with ThreadPoolExecutor(3) as ex: R = list(ex.map(one, D))
    good = {str(d): o for d, o, e in R if o}; bad = [(str(d), e) for d, o, e in R if not o]; print("days with a file", len(good), "without", len(bad)); print([x for x in bad if x[1] != 404]); print("404 (holidays):", [x[0] for x in bad if x[1] == 404])
    if any(e != 404 for _, e in bad): sys.exit("Some days could not be read - nothing written")
    m, lastd = {}, max(good)
    for s in S:
        m[s] = sorted(d for d, o in good.items() if d in o[s]); seen = sorted(set().union(*(o[s] for o in good.values())))
        # every expiry that was on offer in the week before must have come true: a day that is in the lists but never ended = moved by a holiday, or a missing file
        odd = [x for x in seen if x <= lastd and x not in m[s]]; print(s, len(m[s]), "expiries", m[s][0], "→", m[s][-1], "| on offer but not an expiry day:", odd)
    old = [d for d in J["m"]["NIFTY"]]; new = [d for d in m["NIFTY"] if old[0] <= d <= old[-1]]; print("NIFTY same as before:", new == old, sorted(set(old) ^ set(new)))
    if new != old: sys.exit("NIFTY differs - nothing written")
    J["m"] = m; J["next"] = {s: [x for x in sorted(good[lastd][s]) if x > lastd][:3] for s in S}; J["made"] = lastd; J["src"] = "NSE F&O bhavcopy: days on which an option of the index expired (weekly and monthly)"; print(J["next"], {s: m[s][-30:] for s in S[1:]})
    json.dump(J, open(P, "w"), separators=(",", ":"))
main()
