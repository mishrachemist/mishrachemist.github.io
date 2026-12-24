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
DH = {"Nifty PSU Bank": "NIFTY PSU BANK", "Nifty Private Bank": "NIFTY PVT BANK", "Nifty Bank": "BANKNIFTY", "Nifty IT": "NIFTYIT", "Nifty Auto": "NIFTY AUTO", "Nifty Pharma": "NIFTY PHARMA", "Nifty Healthcare Index": "NIFTY HEALTHCARE",
      "Nifty FMCG": "NIFTY FMCG", "Nifty Metal": "NIFTY METAL", "Nifty Realty": "NIFTY REALTY", "Nifty Media": "NIFTY MEDIA", "Nifty Oil & Gas": "NIFTY OIL AND GAS", "Nifty Energy": "NIFTY ENERGY", "Nifty Consumer Durables": "NIFTY CONSR DURBL",
      "Nifty Financial Services": "FINNIFTY", "Nifty Infrastructure": "NIFTYINFRA", "Nifty 50": "NIFTY"}
IND = {"Automobile and Auto Components": "Nifty Auto", "Consumer Durables": "Nifty Consumer Durables", "Fast Moving Consumer Goods": "Nifty FMCG", "Financial Services": "Nifty Financial Services", "Healthcare": "Nifty Healthcare Index",
       "Information Technology": "Nifty IT", "Media Entertainment & Publication": "Nifty Media", "Media, Entertainment & Publication": "Nifty Media", "Metals & Mining": "Nifty Metal", "Oil Gas & Consumable Fuels": "Nifty Oil & Gas", "Oil, Gas & Consumable Fuels": "Nifty Oil & Gas", "Power": "Nifty Energy", "Realty": "Nifty Realty"}
# a share's name then -> now, the same list as in js/fno-bt.js
NOW = {"CADILAHC": "ZYDUSLIFE", "MOTHERSUMI": "MOTHERSON", "LTI": "LTM", "LTIM": "LTM", "SRTRANSFIN": "SHRIRAMFIN", "PVR": "PVRINOX", "L&TFH": "LTF", "MCDOWELL-N": "UNITDSPR", "GMRINFRA": "GMRAIRPORT", "ZOMATO": "ETERNAL", "TATAMOTORS": "TMPV", "ICICIPRULI": "ICICILIFE", "IBULHSGFIN": "SAMMAANCAP", "AMARAJABAT": "ARE&M", "PEL": "PIRAMALFIN"}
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
    byname = {norm(x): k for k, v in D.items() for x in v if x}; print("Dhan indices:", len(D))
    out = []
    for name, files, ys in IX:
        m = members(files); o = {"n": name, "m": m, "y": None}; time.sleep(.6)
        for y in ys:
            g = yahoo(y, C); 
            if not g: continue
            by, n = g; cmp = [(d, by[d], C[d].get(norm(name))) for d in sorted(C) if d in by and C[d].get(norm(name))]
            gap = sorted(abs(c[1] / c[2] - 1) * 100 for c in cmp) or [99]; print("  yahoo", y, "days", len(n), "candles a day", sorted(set(n.values())), "compared", len(cmp), "middle and biggest gap %.2f %.2f %%" % (gap[len(gap) // 2], gap[-1]))
            if len(cmp) >= 5 and gap[len(gap) // 2] < .3 and gap[-1] < .8: o["y"] = y; break      # NSE's close = average of the last half hour, so never quite the same
        o["id"] = DH.get(name) and byname.get(norm(DH[name])); print(name, "members", len(m) if m else None, "yahoo", o["y"], "dhan", o["id"], D.get(o["id"])); out.append(o)
        if not (m and o["id"]): sys.exit("NOT FOUND: " + name)
    J = json.load(open("data/fno-lists.json"))["m"]; allS = sorted({s for x in J.values() for s in x["s"]}); last = J[max(J)]["s"]
    ind = {}      # NSE's own industry of each share, for shares that are in no sector index
    for f in ("ind_niftytotalmarket_list", "ind_nifty500list"):
        for b in ("https://nsearchives.nseindia.com/content/indices/", "https://www.niftyindices.com/IndexConstituent/"):
            r = get(b + f + ".csv", 1)
            if r and b"Industry" in r[:300]: [ind.setdefault(x["Symbol"].strip(), x["Industry"].strip()) for x in csv.DictReader(io.StringIO(r.decode("utf-8-sig", "replace")))]; break
    print("industries:", sorted(set(ind.values()))); names = [o["n"] for o in out]; share, how = {}, {}
    for s in allS:
        q = NOW.get(s, s); i = next((k for k, o in enumerate(out[:-1]) if q in o["m"]), None); w = "list"
        if i is None: x = IND.get(ind.get(q, "")); i, w = (names.index(x), "industry") if x else (len(out) - 1, "Nifty 50 only: " + ind.get(q, "NOT FOUND"))
        share[s] = i; how.setdefault(w, []).append(s)
    for w in how: print(w, len(how[w]), "of them now in F&O", sum(s in last for s in how[w]), how[w] if w != "list" else "")
    for k, o in enumerate(out): print(o["n"], sorted(s for s in last if share[s] == k))
    json.dump({"src": "NSE index lists, Dhan instrument list, Yahoo", "made": str(t), "ix": [{k: o[k] for k in ("n", "id", "y")} for o in out], "s": share, "close": {d: [C[d].get(norm(o["n"])) for o in out] for d in sorted(C)}}, open("data/fno-index.json", "w"), separators=(",", ":"))
main()
