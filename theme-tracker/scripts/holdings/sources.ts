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

export async function fetchHoldings(ticker: string, src: EtfSource): Promise<Holding[]> {
  switch (src.issuer) {
    case "ishares": return ishares(ticker);
    case "globalx": return globalx(ticker);
    case "ark": return ark(ticker, src);
    default: throw new Error(`Unsupported issuer for ${ticker}`);
  }
}
