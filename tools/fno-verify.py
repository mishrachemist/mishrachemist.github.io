#!/usr/bin/env python3
"""24-Dec-2026: facts from NSE's own files to check the backtests against: real expiry dates (NIFTY, BANKNIFTY, shares) and lots read two ways."""
import csv, datetime as dt, importlib.util, io, json, sys, time, zipfile
sp = importlib.util.spec_from_file_location("L", "tools/fno-lists.py"); src = open("tools/fno-lists.py").read().rsplit("\nmain()", 1)[0]; L = type(sys)("L"); exec(compile(src, "L", "exec"), L.__dict__)
def dd(s):
    s = s.strip()
    return dt.date.fromisoformat(s) if s[4] == "-" else dt.datetime.strptime(s.title(), "%d-%b-%Y").date()
E, days, a, today = {"NIFTY": {}, "BANKNIFTY": {}, "STOCK": {}}, [], dt.date(2021, 12, 1), dt.date.today()
def rows(raw): z = zipfile.ZipFile(io.BytesIO(raw)); return list(csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]), "utf-8", errors="replace")))
# every trading day of the 5 years would be 1250 files; an expiry day is proved by its own file: contracts expiring on that very day
d = dt.date(2021, 12, 20); n = 0
while d < today:
    if d.weekday() <= 4:
        for u in L.urls(d):
            raw, st = L.get(u); time.sleep(0.15)
            if raw and raw[:2] == b"PK":
                days.append(str(d)); n += 1
                for r in rows(raw):
                    new = "TckrSymb" in r; t = r["FinInstrmTp"] if new else r["INSTRUMENT"].strip()
                    if t not in ("IDO", "STO", "OPTIDX", "OPTSTK"): continue
                    s = (r["TckrSymb"] if new else r["SYMBOL"]).strip(); k = s if s in ("NIFTY", "BANKNIFTY") else "STOCK" if t in ("STO", "OPTSTK") else None
                    if k and dd(r["XpryDt"] if new else r["EXPIRY_DT"]) == d: E[k][str(d)] = 1
                break
    d += dt.timedelta(days=1)
print("files", n, {k: len(v) for k, v in E.items()})
# lots: the old layout (worked out from open interest) against the new layout (printed by NSE) on the same days
bad = []; same = 0
for d in (dt.date(2024, 2, 5), dt.date(2024, 4, 5), dt.date(2024, 6, 5), dt.date(2024, 7, 5)):
    got = {}
    for u in L.urls(d):
        raw, st = L.get(u); time.sleep(0.5)
        if raw and raw[:2] == b"PK": got["new" if "BhavCopy" in u else "old"] = L.parse(raw, d)
    print(d, {k: len(v) for k, v in got.items()})
    if len(got) == 2:
        for s in got["new"]:
            if got["old"].get(s) == got["new"][s]: same += 1
            else: bad.append((str(d), s, got["old"].get(s), got["new"][s]))
print("lots same", same, "different", len(bad), bad[:40])
json.dump({"days": days, "exp": {k: sorted(v) for k, v in E.items()}}, open("data/fno-expiries.json", "w"), separators=(",", ":"))
