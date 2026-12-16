// Daily bars from Alpaca's market data API (free Basic plan works).
// Needs ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY. Many symbols go in one request.
import { sleep } from "../lib/http.ts";

export type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };
type AlpacaBar = { t: string; o: number; h: number; l: number; c: number; v: number };
export type BarsPage = { bars?: Record<string, AlpacaBar[] | null> | null; next_page_token?: string | null };

const BASE = "https://data.alpaca.markets/v2/stocks/bars";
const SYMBOLS_PER_REQUEST = 100;

/** Adds one page of Alpaca's multi-symbol response into out, keyed by ticker. */
export function addPage(out: Map<string, Bar[]>, page: BarsPage): void {
  for (const [sym, bars] of Object.entries(page.bars ?? {})) {
    const list = out.get(sym) ?? [];
    for (const b of bars ?? []) {
      list.push({ date: b.t.slice(0, 10), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v });
    }
    out.set(sym, list);
  }
}

async function getPage(url: string, keyId: string, secret: string): Promise<BarsPage> {
  for (let attempt = 1; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          "User-Agent": "theme-tracker/0.1",
          Accept: "application/json",
          "APCA-API-KEY-ID": keyId,
          "APCA-API-SECRET-KEY": secret,
        },
      });
      // Free plan allows 200 requests a minute; on 429 wait a minute and retry.
      if (res.status === 429 && attempt < 4) {
        await sleep(61000);
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      return JSON.parse(text) as BarsPage;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Fetches daily bars for all tickers since `start` (YYYY-MM-DD). */
export async function fetchDailyBars(
  tickers: string[],
  start: string,
  opts: { keyId: string; secret: string; feed?: string },
): Promise<Map<string, Bar[]>> {
  const out = new Map<string, Bar[]>();
  // SIP (all exchanges) is free for history as long as `end` is 15+ minutes old.
  const end = new Date(Date.now() - 20 * 60000).toISOString();
  const feed = opts.feed ?? "sip";
  for (let i = 0; i < tickers.length; i += SYMBOLS_PER_REQUEST) {
    const chunk = tickers.slice(i, i + SYMBOLS_PER_REQUEST);
    let token: string | null | undefined;
    do {
      const q = new URLSearchParams({
        symbols: chunk.join(","),
        timeframe: "1Day",
        start,
        end,
        limit: "10000",
        adjustment: "all",
        feed,
        sort: "asc",
      });
      if (token) q.set("page_token", token);
      const page = await getPage(`${BASE}?${q}`, opts.keyId, opts.secret);
      addPage(out, page);
      token = page.next_page_token;
      await sleep(350); // stays under 200 requests a minute
    } while (token);
  }
  return out;
}
