#!/usr/bin/env python3
"""25-Dec-2026: the sector index of every F&O share. Writes data/fno-index.json.
Members: NSE's own index lists. Dhan's id of each index: Dhan's public instrument list. Yahoo's symbol: used only when its daily closes are
the same as NSE's own closes (ind_close_all) and it has 15-min candles. What is not found is written as null, never guessed."""
import csv, datetime as dt, io, json, re, sys, time, urllib.parse, urllib.request
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept": "*/*", "Referer": "https://www.niftyindices.com/"}
# name in NSE's close file, member file, Yahoo symbols to try - the first index that holds a share is the share's index
IX = [("Nifty PSU Bank", ["ind_niftypsubanklist"], ["^CNXPSUBANK"]), ("Nifty Private Bank", ["ind_nifty_privatebanklist"], ["NIFTY_PVT_BANK.NS", "^NIFTYPVTBANK"]), ("Nifty Bank", ["ind_niftybanklist"], ["^NSEBANK"]),
      ("Nifty IT", ["ind_niftyitlist"], ["^CNXIT"]), ("Nifty Auto", ["ind_niftyautolist"], ["^CNXAUTO"]), ("Nifty Pharma", ["ind_niftypharmalist"], ["^CNXPHARMA"]),
      ("Nifty Healthcare Index", ["ind_niftyhealthcarelist"], ["NIFTY_HEALTHCARE.NS"]), ("Nifty FMCG", ["ind_niftyfmcglist"], ["^CNXFMCG"]), ("Nifty Metal", ["ind_niftymetallist"], ["^CNXMETAL"]),
      ("Nifty Realty", ["ind_niftyrealtylist"], ["^CNXREALTY"]), ("Nifty Media", ["ind_niftymedialist"], ["^CNXMEDIA"]), ("Nifty Oil & Gas", ["ind_niftyoilgaslist"], ["NIFTY_OIL_AND_GAS.NS"]),
      ("Nifty Energy", ["ind_niftyenergylist"], ["^CNXENERGY"]), ("Nifty Consumer Durables", ["ind_niftyconsumerdurableslist"], ["NIFTY_CONSR_DURBL.NS"]),
      ("Nifty Financial Services", ["ind_niftyfinancelist"], ["NIFTY_FIN_SERVICE.NS"]), ("Nifty Infrastructure", ["ind_niftyinfralist"], ["^CNXINFRA"]), ("Nifty 50", ["ind_nifty50list"], ["^NSEI"])]
def get(u, n=3):
    e = None
    for k in range(n):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60) as r: return r.read()
        except Exception as x: e = getattr(x, "code", None) or type(x).__name__; time.sleep(2 * (k + 1))
        if e == 404: break
    print("  no answer", e, u); return None
norm = lambda s: re.sub(r"[^A-Z0-9]", "", s.upper().replace("&", "AND"))
def closes(days):
    out = {}
    for d in days:
        r = get(f"https://nsearchives.nseindia.com/content/indices/ind_close_all_{d:%d%m%Y}.csv", 1)
        if r: out[str(d)] = {norm(x["Index Name"]): float(x["Closing Index Value"]) for x in csv.DictReader(io.StringIO(r.decode("utf-8", "replace"))) if re.match(r"^[\d.]+$", x["Closing Index Value"] or "")}
        time.sleep(.5)
    return out
def members(files):
    for f in files:
        for b in ("https://nsearchives.nseindia.com/content/indices/", "https://www.niftyindices.com/IndexConstituent/"):
            r = get(b + f + ".csv", 1)
            if r and b"Symbol" in r[:300]: return [x["Symbol"].strip() for x in csv.DictReader(io.StringIO(r.decode("utf-8-sig", "replace")))]
    return None
def yahoo(sym, C):
    r = get("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(sym) + "?interval=15m&range=1mo", 2)
    if not r: return None
    try: j = json.loads(r)["chart"]["result"][0]; T, V = j["timestamp"], j["indicators"]["quote"][0]["close"]
    except Exception: return None
    by, n = {}, {}
    for t, v in zip(T, V):
        if v is None: continue
        x = dt.datetime.fromtimestamp(t + 19800, dt.timezone.utc); by[str(x.date())] = v; n[str(x.date())] = n.get(str(x.date()), 0) + 1
    return by, n
def main():
    t = dt.date.today(); C = closes([d for d in (t - dt.timedelta(days=k) for k in range(1, 15)) if d.weekday() < 5]); print("NSE close files:", sorted(C))
    raw = get("https://images.dhan.co/api-data/api-scrip-master.csv"); D = {}
    if raw:
        for x in csv.DictReader(io.StringIO(raw.decode("utf-8", "replace"))):
            if x.get("SEM_INSTRUMENT_NAME") == "INDEX" and x.get("SEM_EXM_EXCH_ID") == "NSE": D[x["SEM_SMST_SECURITY_ID"].strip()] = (x["SEM_TRADING_SYMBOL"].strip(), (x.get("SM_SYMBOL_NAME") or "").strip(), (x.get("SEM_CUSTOM_SYMBOL") or "").strip())
    print("Dhan indices:", len(D)); [print("  ", k, v) for k, v in D.items()]
    out = []
    for name, files, ys in IX:
        m = members(files); o = {"n": name, "m": m, "y": None}; time.sleep(.6)
        for y in ys:
            g = yahoo(y, C); 
            if not g: continue
            by, n = g; cmp = [(d, by[d], C[d].get(norm(name))) for d in sorted(C) if d in by and C[d].get(norm(name))]
            bad = [c for c in cmp if abs(c[1] / c[2] - 1) > .004]; print("  yahoo", y, "days", len(n), "candles a day", sorted(set(n.values())), "compared", len(cmp), "far", len(bad), cmp[-1:] )
            if len(cmp) >= 5 and not bad: o["y"] = y; break
        print(name, "members", len(m) if m else None, "yahoo", o["y"]); out.append(o)
    J = json.load(open("data/fno-lists.json"))["m"]; last = J[max(J)]["s"]; allS = {s for x in J.values() for s in x["s"]}; own = {}
    for o in out:
        if o["n"] != "Nifty 50":
            for s in o["m"] or []: own.setdefault(s, o["n"])
    print("F&O now", len(last), "without a sector index:", sorted(s for s in last if s not in own)); print("ever", len(allS), "without:", sorted(s for s in allS if s not in own and s not in last))
    json.dump({"made": str(t), "ix": out, "dhan": D, "close": {d: {o["n"]: C[d].get(norm(o["n"])) for o in out} for d in C}}, open("data/fno-index.json", "w"), separators=(",", ":"))
main()
