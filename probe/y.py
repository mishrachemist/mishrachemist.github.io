import json,urllib.request,urllib.parse,time,datetime as d
A="NIFTY_MIDCAP_100.NS NIFTY_MID_SELECT.NS NIFTYSMLCAP50.NS ^CNXSC NIFTYMIDSML400.NS NIFTY_MICROCAP250.NS NIFTY_LARGEMID250.NS NIFTY_TOTAL_MKT.NS NIFTY_PVT_BANK.NS NIFTY_HEALTHCARE.NS NIFTY_OIL_AND_GAS.NS ^CNXMEDIA NIFTY_CONSR_DURBL.NS ^CNXCMDT ^CNXSERVICE NIFTY_CPSE.NS NIFTY_IND_DEFENCE.NS NIFTY_INDIA_MFG.NS NIFTY_CAPITAL_MKT.NS NIFTY_CHEMICALS.NS NIFTY_IND_DIGITAL.NS NIFTY_IND_TOURISM.NS NIFTY_EV.NS BSE-CG.BO BSE-POWER.BO BSE-BANK.BO BSE-IT.BO BSE-HC.BO 000300.SS ^NSEI ^CNXIT".split()
B="XLK XLF XLV XLE XLY XLP XLI XLB XLC XLU XLRE SMH KBE IBB".split()
H={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
def g(y,i,r):
    e=''
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"https://query{k%2+1}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y)}?interval={i}&range={r}",headers=H),timeout=30) as q:x=json.load(q)['chart']['result'][0]
            u=x['indicators']['quote'][0];t=x.get('timestamp') or [];return x['meta'],[(a,u['open'][j],u['high'][j],u['low'][j],u['close'][j]) for j,a in enumerate(t) if None not in(u['open'][j],u['high'][j],u['low'][j],u['close'][j])]
        except Exception as z:
            e=str(getattr(z,'code',z));time.sleep(3)
    return e,[]
D=lambda t:str(d.datetime.utcfromtimestamp(t+19800).date())
for y in A:
    m,h=g(y,'60m','2y');m2,q=g(y,'15m','60d');n={}
    for r in h:n.setdefault(D(r[0]),[]).append(r)
    dd,ex=g(y,'1d','2y');df=[]
    for r in ex:
        z=n.get(D(r[0]))
        if z:df.append((abs(z[0][1]/r[1]-1),abs(max(x[2] for x in z)/r[2]-1),abs(min(x[3] for x in z)/r[3]-1),abs(z[-1][4]/r[4]-1)))
    w=[round(max(x[k] for x in df)*100,3) for k in range(4)] if df else m
    av=[round(sum(x[k] for x in df)/len(df)*100,3) for k in range(4)] if df else ''
    print('H|',y,'| 60m',len(h),'days',len(n),min(n) if n else '','| 15m60d',len(q),'| daily',len(ex),'| max diff % O H L C',w,'avg',av);time.sleep(.3)
for y in B:
    m,a=g(y,'1d','10y');print('E|',y,m.get('longName') if isinstance(m,dict) else m,len(a))
