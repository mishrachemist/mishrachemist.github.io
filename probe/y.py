import json,urllib.request,urllib.parse,time,datetime as d
C={"India index":"Nifty 50=^NSEI|Nifty Next 50=^NSMIDCP|Nifty 100=^CNX100|Nifty 200=^CNX200|Nifty 500=^CRSLDX|Nifty Midcap 50=^NSEMDCP50|Nifty Midcap 100=NIFTY_MIDCAP_100.NS|Nifty Midcap 150=NIFTYMIDCAP150.NS|Nifty Midcap Select=NIFTY_MID_SELECT.NS|Nifty Smallcap 50=NIFTYSMLCAP50.NS|Nifty Smallcap 100=^CNXSC|Nifty Smallcap 250=NIFTYSMLCAP250.NS|Nifty Midsmallcap 400=NIFTYMIDSML400.NS|Nifty Microcap 250=NIFTY_MICROCAP250.NS|Nifty LargeMidcap 250=NIFTY_LARGEMID250.NS|Nifty Total Market=NIFTY_TOTAL_MKT.NS|Sensex=^BSESN|BSE 100=BSE-100.BO|BSE 200=BSE-200.BO|BSE 500=BSE-500.BO|BSE Midcap=BSE-MIDCAP.BO|BSE Smallcap=BSE-SMLCAP.BO|India VIX=^INDIAVIX",
"India sector":"Nifty Bank=^NSEBANK|Nifty Financial Services=NIFTY_FIN_SERVICE.NS|Nifty Fin (CNXFIN)=^CNXFIN|Nifty Private Bank=NIFTY_PVT_BANK.NS|Nifty PSU Bank=^CNXPSUBANK|Nifty IT=^CNXIT|Nifty Auto=^CNXAUTO|Nifty FMCG=^CNXFMCG|Nifty Pharma=^CNXPHARMA|Nifty Healthcare=NIFTY_HEALTHCARE.NS|Nifty Metal=^CNXMETAL|Nifty Realty=^CNXREALTY|Nifty Energy=^CNXENERGY|Nifty Oil & Gas=NIFTY_OIL_AND_GAS.NS|Nifty Media=^CNXMEDIA|Nifty Infra=^CNXINFRA|Nifty Consumer Durables=NIFTY_CONSR_DURBL.NS|Nifty Consumption=^CNXCONSUM|Nifty Commodities=^CNXCMDT|Nifty Services=^CNXSERVICE|Nifty PSE=^CNXPSE|Nifty CPSE=NIFTY_CPSE.NS|Nifty MNC=^CNXMNC|Nifty India Defence=NIFTY_IND_DEFENCE.NS|Nifty India Manufacturing=NIFTY_INDIA_MFG.NS|Nifty Capital Markets=NIFTY_CAPITAL_MKT.NS|Nifty Capital Markets2=NIFTYCAPITALMKT.NS|Nifty Chemicals=NIFTY_CHEMICALS.NS|Nifty India Digital=NIFTY_IND_DIGITAL.NS|Nifty Tourism=NIFTY_IND_TOURISM.NS|Nifty Railways PSU=NIFTY_INDRAILWAYSPSU.NS|Nifty EV=NIFTY_EV.NS|BSE Capital Goods=BSE-CG.BO|BSE Power=BSE-POWER.BO|BSE Bankex=BSE-BANK.BO|BSE IT=BSE-IT.BO|BSE Healthcare=BSE-HC.BO",
"India ETF":"|".join(f"{x}={x}.NS" for x in "NIFTYBEES JUNIORBEES BANKBEES SETFNIF50 SETFNIFBK MID150BEES MIDCAPETF HDFCSML250 MOSMALL250 ITBEES PHARMABEES PSUBNKBEES PVTBANIETF AUTOBEES CPSEETF INFRABEES CONSUMBEES FMCGIETF METALIETF OILIETF HEALTHIETF MODEFENCE MOREALTY GOLDBEES GOLDIETF SETFGOLD SILVERBEES SILVERIETF MON100 MAFANG HNGSNGBEES MASPTOP50 LIQUIDBEES MOM100 MOMENTUM50 ALPHA LOWVOLIETF GILT5YBEES".split()),
"World index":"S&P 500=^GSPC|Nasdaq Composite=^IXIC|Nasdaq 100=^NDX|Dow Jones=^DJI|Russell 2000=^RUT|NYSE Composite=^NYA|VIX (US)=^VIX|FTSE 100=^FTSE|DAX=^GDAXI|CAC 40=^FCHI|Euro Stoxx 50=^STOXX50E|Stoxx 600=^STOXX|Nikkei 225=^N225|Hang Seng=^HSI|Shanghai Composite=000001.SS|CSI 300=000300.SS|KOSPI=^KS11|Taiwan Weighted=^TWII|ASX 200=^AXJO|Straits Times=^STI|Jakarta Composite=^JKSE|TSX Composite=^GSPTSE|Bovespa=^BVSP|Swiss SMI=^SSMI|IBEX 35=^IBEX|FTSE MIB=FTSEMIB.MI|MSCI World=^990100-USD-STRD",
"World sector":"US Technology=^SP500-45|US Financials=^SP500-40|US Healthcare=^SP500-35|US Energy=^GSPE|US Consumer Discretionary=^SP500-25|US Consumer Staples=^SP500-30|US Industrials=^SP500-20|US Materials=^SP500-15|US Communication=^SP500-50|US Utilities=^SP500-55|US Real Estate=^SP500-60|Semiconductors (SOX)=^SOX|US Banks (KBW)=^BKX|US Biotech=^NBI|Dow Transport=^DJT",
"Gold silver oil":"Gold=GC=F|Silver=SI=F|Gold & Silver Index (XAU)=^XAU|Gold Miners (HUI)=^HUI|Crude Oil WTI=CL=F|Crude Oil Brent=BZ=F|Natural Gas=NG=F|Copper=HG=F|Platinum=PL=F|Palladium=PA=F|Aluminium=ALI=F",
"Dollar yield":"US Dollar Index=DX-Y.NYB|USD/INR=INR=X|EUR/INR=EURINR=X|GBP/INR=GBPINR=X|JPY/INR=JPYINR=X|EUR/USD=EURUSD=X|GBP/USD=GBPUSD=X|USD/JPY=JPY=X|USD/CNY=CNY=X|US 10Y Yield=^TNX|US 5Y Yield=^FVX|US 30Y Yield=^TYX|US 13W Bill=^IRX"}
H={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
def g(y,i,r):
    e=''
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(f"https://query{k%2+1}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(y)}?interval={i}&range={r}",headers=H),timeout=30) as q:x=json.load(q)['chart']['result'][0]
            u=x['indicators']['quote'][0];t=x.get('timestamp') or [];R=[(a,u['open'][j],u['high'][j],u['low'][j],u['close'][j]) for j,a in enumerate(t) if None not in(u['open'][j],u['high'][j],u['low'][j],u['close'][j])];return x['meta'],R
        except Exception as z:
            e=str(getattr(z,'code',z))
            if e=='404':break
            time.sleep(3+4*k)
    return e,None
D=lambda t:str(d.date.fromtimestamp(t))
for G,L in C.items():
    print('##',G)
    for p in L.split('|'):
        n,y=p.split('=',1);m,a=g(y,'1d','10y')
        if a is None or not a:print('NO|',n,'|',y,'|',m if a is None else 'empty');continue
        _,q=g(y,'1mo','max');_,f=g(y,'15m','5d');hi=max(q,key=lambda r:r[2]) if q else None;hd=max(a,key=lambda r:r[2]);flat=sum(r[1]==r[2]==r[3]==r[4] for r in a[-250:])
        print('OK|',n,'|',y,'|',m.get('longName') or m.get('shortName'),'|days',len(a),D(a[0][0]),D(a[-1][0]),'last',round(a[-1][4],2),'| flat1y',flat,'| mo',len(q or []),D(q[0][0]) if q else '','ATH',round(hi[2],2) if hi else '',D(hi[0]) if hi else '','dailymax',round(hd[2],2),D(hd[0]),'| 15m',len(f or []));time.sleep(.25)
