// Nightly job: downloads daily bars for every theme member, theme ETF and SPY.
// Provider: Stooq (free, no key) by default; set TIINGO_API_KEY to use Tiingo instead.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fetchText, mapLimit, sleep } from "./lib/http.ts";
import { parseCsv } from "./lib/csv.ts";

type Bar = { date: string; open: number; high: number; low: number; close: number; volume: number };
const KEEP_BARS = 800; // about 3 years of trading days
const DIR = "data/prices";

async function stooq(ticker: string): Promise<Bar[]> {
  const sym = ticker.toLowerCase().replace(".", "-") + ".us";
  const text = await fetchText(`https://stooq.com/q/d/l/?s=${encodeURIComponent(sym)}&i=d`, {}, 15000);
  const rows = parseCsv(text);
  if (!rows.length || rows[0][0] !== "Date") throw new Error(`unexpected response: ${text.slice(0, 80)}`);
  return rows.slice(1).filter((r) => r.length >= 6).map((r) => ({
    date: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5],
  }));
}

async function tiingo(ticker: string, key: string): Promise<Bar[]> {
  const start = new Date(Date.now() - 4 * 365 * 86400000).toISOString().slice(0, 10);
  const sym = ticker.replace(".", "-");
  const json = JSON.parse(await fetchText(
    `https://api.tiingo.com/tiingo/daily/${encodeURIComponent(sym)}/prices?startDate=${start}&token=${key}`,
  )) as Array<Record<string, number | string>>;
  return json.map((d) => ({
    date: String(d.date).slice(0, 10), open: +d.adjOpen, high: +d.adjHigh, low: +d.adjLow, close: +d.adjClose, volume: +d.adjVolume,
  }));
}

const members = JSON.parse(readFileSync("data/members.json", "utf8")) as {
  themes: { etfs: string[]; members: { ticker: string }[] }[];
};
const tickers = [...new Set(["SPY", ...members.themes.flatMap((t) => [...t.etfs, ...t.members.map((m) => m.ticker)])])].sort();
const key = process.env.TIINGO_API_KEY;
const provider = key ? "tiingo" : "stooq";
console.log(`Fetching ${tickers.length} tickers from ${provider}`);

mkdirSync(DIR, { recursive: true });
const failed: Record<string, string> = {};
let okCount = 0;
let aborted = false;
await mapLimit(tickers, 3, async (t) => {
  // Stop early when the provider refuses everything (e.g. blocks cloud servers).
  if (aborted || (okCount === 0 && Object.keys(failed).length >= 10)) {
    aborted = true;
    failed[t] = "skipped: provider refused the first 10 tickers";
    return;
  }
  try {
    const bars = (key ? await tiingo(t, key) : await stooq(t)).filter((b) => Number.isFinite(b.close)).slice(-KEEP_BARS);
    if (!bars.length) throw new Error("no bars");
    const csv = ["date,open,high,low,close,volume", ...bars.map((b) => `${b.date},${b.open},${b.high},${b.low},${b.close},${b.volume}`)];
    writeFileSync(`${DIR}/${t}.csv`, csv.join("\n") + "\n");
    okCount++;
  } catch (e) {
    failed[t] = (e as Error).message;
  }
  await sleep(300);
});

const ok = tickers.length - Object.keys(failed).length;
writeFileSync(`${DIR}/_status.json`, JSON.stringify({ generatedAt: new Date().toISOString(), provider, ok, failed }, null, 2) + "\n");
console.log(`Done: ${ok}/${tickers.length} ok`);
for (const [t, msg] of Object.entries(failed)) console.warn(`  ${t}: ${msg}`);
if (ok === 0) process.exit(1);
