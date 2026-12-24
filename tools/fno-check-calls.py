#!/usr/bin/env python3
"""One-off (24-Dec-2026): the 10 biggest Gamma calls against NSE's own day file: day's open/high/low/close of that very contract."""
import csv, datetime as dt, io, time, zipfile
src = open("tools/fno-lists.py").read().rsplit("\nmain()", 1)[0]; L = {}; exec(compile(src, "L", "exec"), L)
C = """2024-11-13 BANKNIFTY 50300 PE 7.30 51.9
2024-06-19 BANKNIFTY 51800 CE 6.10 41.0
2024-02-22 NIFTY 22050 CE 5.50 35.1
2022-01-27 BANKNIFTY 37900 CE 8.80 18.8
2022-12-29 BANKNIFTY 43100 CE 8.60 18.6
2022-08-25 NIFTY 17650 PE 8.70 17.2
2025-09-02 NIFTY 24650 PE 8.20 16.6
2023-11-16 NIFTY 19850 CE 2.85 14.9
2022-05-05 NIFTY 16750 PE 7.45 13.3
2025-06-12 NIFTY 24900 PE 8.35 12.1"""
def dd(s): return dt.date.fromisoformat(s) if s[4] == "-" else dt.datetime.strptime(s.title(), "%d-%b-%Y").date()
for l in C.split("\n"):
    d, s, k, t, e, x = l.split(); D = dt.date.fromisoformat(d); hit = None
    for u in L["urls"](D):
        raw, st = L["get"](u); time.sleep(0.5)
        if not raw or raw[:2] != b"PK": continue
        z = zipfile.ZipFile(io.BytesIO(raw))
        for r in csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]), "utf-8", errors="replace")):
            n = "TckrSymb" in r
            if (r["TckrSymb"] if n else r["SYMBOL"]).strip() != s or (r["OptnTp"] if n else r["OPTION_TYP"]).strip() != t: continue
            if abs(float(r["StrkPric"] if n else r["STRIKE_PR"]) - float(k)) > .01 or dd((r["XpryDt"] if n else r["EXPIRY_DT"]).strip()) != D: continue
            hit = [float(r[f]) for f in (("OpnPric", "HghPric", "LwPric", "ClsPric") if n else ("OPEN", "HIGH", "LOW", "CLOSE"))]
        break
    top = float(e) * float(x); print("CALL", l, "| highest by us %.1f" % top, "| NSE O/H/L/C", hit, "|", "OK" if hit and hit[1] >= top * .995 and hit[2] <= float(e) * 1.005 else "DOES NOT FIT")
