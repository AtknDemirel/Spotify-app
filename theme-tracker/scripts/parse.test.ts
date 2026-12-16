import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHoldingsCsv } from "./holdings/parse.ts";

test("iShares format: keeps US equities, drops cash and foreign", () => {
  const csv = `iShares Cybersecurity and Tech ETF
Fund Holdings as of,"Dec 15, 2026"
 
Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Notional Value,Quantity,Price,Location,Exchange,Currency,FX Rate,Market Currency,Accrual Date
"CRWD","CROWDSTRIKE HOLDINGS INC CLASS A","Information Technology","Equity","1,000","5.12","1,000","10","100","United States","NASDAQ","USD","1.00","USD","-"
"CHKP","CHECK POINT","Information Technology","Equity","900","4.00","900","9","100","Israel","NASDAQ","USD","1.00","USD","-"
"USD","USD CASH","Cash and/or Derivatives","Cash","10","0.10","10","10","1","United States","-","USD","1.00","USD","-"
"PANW","PALO ALTO NETWORKS INC","Information Technology","Equity","1,200","6.30","1,200","12","100","United States","NASDAQ","USD","1.00","USD","-"
 
"The content contained herein is owned or licensed by BlackRock"`;
  const h = parseHoldingsCsv(csv);
  assert.deepEqual(h.map((x) => x.ticker), ["PANW", "CRWD"]);
  assert.equal(h[0].weightPct, 6.3);
});

test("Global X format: % of Net Assets, drops foreign tickers", () => {
  const csv = `Global X Cybersecurity ETF
Fund Holdings Data as of 12/15/2026
% of Net Assets,Ticker,Name,SEDOL,Market Price ($),Shares Held,Market Value ($)
6.5,CRWD,CROWDSTRIKE,B,1,1,1
3.1,4704 JP,TREND MICRO,B,1,1,1
2.0,BRK/B,BERKSHIRE B,B,1,1,1`;
  const h = parseHoldingsCsv(csv);
  assert.deepEqual(h.map((x) => x.ticker), ["CRWD", "BRK.B"]);
});

test("ARK format", () => {
  const csv = `date,fund,company,ticker,cusip,shares,"market value ($)","weight (%)"
12/15/2026,ARKX,ROCKET LAB,RKLB,1,1,"$1","9.50%"
12/15/2026,ARKX,KOMATSU,6301,1,1,"$1","2.00%"`;
  const h = parseHoldingsCsv(csv);
  assert.deepEqual(h.map((x) => [x.ticker, x.weightPct]), [["RKLB", 9.5]]);
});
