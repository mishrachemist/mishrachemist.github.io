#!/usr/bin/env python3
"""25-Dec-2026: was a share a large, mid or small cap at that time? Writes data/fno-cap.json.
Source: AMFI's half-yearly lists (average market cap of 6 months; rank 1-100 large, 101-250 mid, the rest small). A list is used for the
half year AFTER the one it was made from, so nothing from the future is in it. A share that is not in a list is left out, never guessed."""
import io, json, re, sys, time, urllib.parse, urllib.request, openpyxl
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept": "*/*"}
# name then -> now (js/fno-bt.js); a list may carry either
NOW = {"CADILAHC": "ZYDUSLIFE", "MOTHERSUMI": "MOTHERSON", "LTI": "LTM", "LTIM": "LTM", "SRTRANSFIN": "SHRIRAMFIN", "PVR": "PVRINOX", "L&TFH": "LTF", "MCDOWELL-N": "UNITDSPR", "GMRINFRA": "GMRAIRPORT", "ZOMATO": "ETERNAL", "TATAMOTORS": "TMPV", "ICICIPRULI": "ICICILIFE", "IBULHSGFIN": "SAMMAANCAP", "AMARAJABAT": "ARE&M", "PEL": "PIRAMALFIN"}
def get(u):
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90) as r: return r.read()
        except Exception as e: err = getattr(e, "code", type(e).__name__); time.sleep(3)
    sys.exit(f"NO ANSWER {err} {u}")
def half(u):      # the half year a file was made from -> the half year it is used for
    n = urllib.parse.unquote(u); y = int(re.findall(r"20\d\d", n)[-1]); first = bool(re.search(r"30\s*_?Jun|Jan\s*-\s*Jun|Jan-June", n, re.I)); last = bool(re.search(r"31\s*_?Dec|Jul\s*-\s*Dec", n, re.I))
    if first == last: return None
    return f"{y}-H2" if first else f"{y + 1}-H1"
def read(b, tag):
    ws = openpyxl.load_workbook(io.BytesIO(b), read_only=True, data_only=True).worksheets[0]; R = [list(r) for r in ws.iter_rows(values_only=True)]
    h = next(i for i, r in enumerate(R[:12]) if any("NSE" in str(c or "").upper() and "SYMBOL" in str(c or "").upper() for c in r)); H = [re.sub(r"\s+", " ", str(c or "")).strip() for c in R[h]]
    iS = next(i for i, c in enumerate(H) if "NSE" in c.upper() and "SYMBOL" in c.upper()); iC = [i for i, c in enumerate(H) if "CATEG" in c.upper()]; print(tag, "header:", H)
    iB = next(i for i, c in enumerate(H) if c.upper().startswith("BSE SYMBOL")); iC = iC[-1]; out, bse, cnt = {}, {}, {}; rank = 0
    for r in R[h + 1:]:
        c = str(r[iC] or "").strip().lower() if len(r) > iC else ""; k = "L" if c.startswith("large") else "M" if c.startswith("mid") else "S" if c.startswith("small") else None
        if not k: continue
        rank += 1; cnt[k] = cnt.get(k, 0) + 1; s = str(r[iS] or "").strip().upper()
        if s and s != "-": out.setdefault(s, k)
        elif r[iB]: bse.setdefault(str(r[iB]).strip().upper(), k)      # only the BSE name is given (Nestle, Abbott, MCX in some lists)
        if (k == "L") != (rank <= cnt.get("L", 0)): sys.exit(tag + ": the list is not in order")
    print(tag, cnt, "symbols", len(out)); 
    if not (98 <= cnt.get("L", 0) <= 103 and 145 <= cnt.get("M", 0) <= 155 and cnt.get("S", 0) > 1500): sys.exit(tag + ": numbers of large / mid caps are wrong")
    for q in bse: out.setdefault(q, bse[q])
    return out
def main():
    t = get("https://www.amfiindia.com/otherdata/categorisation-of-stocks").decode("utf-8", "replace"); L = sorted(set(re.findall(r'https://[^"\'\s\\]*\.xlsx', t))); F = {}
    for u in L:
        h = half(u); print(h, u)
        if h and h >= "2022-H1": F.setdefault(h, u)
    top = max(F); want = [h for h in (f"{y}-H{k}" for y in range(2022, int(top[:4]) + 1) for k in (1, 2)) if h <= top]; miss = [h for h in want if h not in F]
    if miss: sys.exit("NOT FOUND: " + ", ".join(miss))
    J = json.load(open("data/fno-lists.json"))["m"]; old = {}; [old.setdefault(b, []).append(a) for a, b in NOW.items()]; out = {}
    for h in want:
        A = read(get(F[h]), h); time.sleep(1); ms = [m for m in J if m[:4] == h[:4] and (int(m[5:]) <= 6) == (h[-1] == "1")]; S = sorted({s for m in ms for s in J[m]["s"]}); o, no = {}, []
        if h == top: o.update(A); S = sorted(set(S) | set(J[max(J)]["s"]))      # shares that come into F&O later are known at once
        for s in S:
            k = next((A[q] for q in [s, NOW.get(s)] + old.get(s, []) + old.get(NOW.get(s), []) if q in A), None)
            if k: o[s] = k
            else: no.append(s)
        out[h] = o; n = {k: sum(v == k for v in o.values()) for k in "LMS"}; print(h, "F&O shares", len(S), n, "NOT FOUND", no); no and h != top and sys.exit("shares without a cap")
    json.dump({"src": "AMFI, half-yearly lists", "h": out}, open("data/fno-cap.json", "w"), separators=(",", ":"))
main()
