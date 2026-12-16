import { fetchText } from "../lib/http.ts";
import { parseHoldingsCsv, type Holding } from "./parse.ts";

export type EtfSource = { issuer: "ishares" | "globalx" | "ark"; fundName?: string };

// --- iShares: find the product page through the public product screener, then
// download the fund's holdings CSV from that page.
let isharesIndex: Map<string, string> | null = null;
const ISHARES = "https://www.ishares.com";
const ISHARES_SCREENER =
  ISHARES +
  "/us/product-screener/product-screener-v3.1.jsn?dcrPath=/templatedata/config/product-screener-v3/data/en/us-ishares/ishares-product-screener-backend-config&siteEntryPassthrough=true";

async function isharesProductPath(ticker: string): Promise<string> {
  if (!isharesIndex) {
    const json = JSON.parse(await fetchText(ISHARES_SCREENER)) as Record<string, Record<string, unknown>>;
    isharesIndex = new Map();
    for (const p of Object.values(json)) {
      const t = p.localExchangeTicker;
      const url = p.productPageUrl;
      if (typeof t === "string" && typeof url === "string") isharesIndex.set(t.toUpperCase(), url);
    }
  }
  const path = isharesIndex.get(ticker);
  if (!path) throw new Error(`iShares product not found for ${ticker}`);
  return path;
}

async function ishares(ticker: string): Promise<Holding[]> {
  const path = await isharesProductPath(ticker);
  const url = `${ISHARES}${path}/1467271812596.ajax?fileType=csv&fileName=${ticker}_holdings&dataType=fund`;
  try {
    return parseHoldingsCsv(await fetchText(url));
  } catch (e) {
    throw new Error(`${(e as Error).message.slice(0, 60)} (url: ${url})`);
  }
}

// --- Global X: daily full-holdings CSV named by date; try the last 10 days.
function ymd(d: Date): string {
  return d.toISOString().slice(0, 10).replaceAll("-", "");
}

async function globalx(ticker: string): Promise<Holding[]> {
  const errors: string[] = [];
  for (let back = 0; back < 10; back++) {
    const d = new Date(Date.now() - back * 86400000);
    const url = `https://assets.globalxetfs.com/funds/holdings/${ticker.toLowerCase()}_full-holdings_${ymd(d)}.csv`;
    try {
      const holdings = parseHoldingsCsv(await fetchText(url));
      if (holdings.length) return holdings;
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  throw new Error(`Global X holdings not found for ${ticker} (last: ${errors.at(-1)})`);
}

// --- ARK: fixed CSV per fund.
async function ark(ticker: string, src: EtfSource): Promise<Holding[]> {
  if (!src.fundName) throw new Error(`ARK fundName missing for ${ticker}`);
  const url = `https://assets.ark-funds.com/fund-documents/funds-etf-csv/${encodeURIComponent(src.fundName)}.csv`;
  return parseHoldingsCsv(await fetchText(url));
}

// --- TickerInside: one free central API for US ETF holdings (CC BY 4.0).
// https://tickerinside.com/api/  Returns { holdings: { TICKER: weightPct }, holdings_as_of }.
const US_TICKER = /^[A-Z]{1,5}([.\-][A-Z])?$/;

export async function tickerinside(ticker: string): Promise<{ holdings: Holding[]; asOf: string | null }> {
  const json = JSON.parse(await fetchText(`https://tickerinside.com/api/v1/fund/${encodeURIComponent(ticker.toLowerCase())}.json`)) as {
    holdings?: Record<string, number | null>;
    holdings_as_of?: string;
  };
  const holdings = Object.entries(json.holdings ?? {})
    .map(([t, w]) => ({ ticker: t.toUpperCase().replace("/", "."), name: "", weightPct: Number(w) }))
    .filter((h) => US_TICKER.test(h.ticker) && Number.isFinite(h.weightPct) && h.weightPct > 0)
    .sort((a, b) => b.weightPct - a.weightPct);
  return { holdings, asOf: json.holdings_as_of ?? null };
}

export async function fetchIssuerHoldings(ticker: string, src: EtfSource): Promise<Holding[]> {
  switch (src.issuer) {
    case "ishares": return ishares(ticker);
    case "globalx": return globalx(ticker);
    case "ark": return ark(ticker, src);
    default: throw new Error(`Unsupported issuer for ${ticker}`);
  }
}

/** TickerInside first; the issuer's own file only if TickerInside fails. */
export async function fetchHoldings(ticker: string, src: EtfSource | undefined): Promise<{ holdings: Holding[]; source: string; asOf: string | null }> {
  try {
    const r = await tickerinside(ticker);
    if (r.holdings.length) return { holdings: r.holdings, source: "tickerinside", asOf: r.asOf };
    throw new Error("no US holdings");
  } catch (e) {
    if (!src) throw new Error(`TickerInside: ${(e as Error).message}; no issuer fallback configured`);
    console.warn(`${ticker}: TickerInside failed (${(e as Error).message}), trying issuer file`);
    return { holdings: await fetchIssuerHoldings(ticker, src), source: src.issuer, asOf: null };
  }
}
