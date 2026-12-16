// Nightly job: downloads daily bars for every theme member, theme ETF and SPY from Alpaca.
// Needs repo secrets ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY (a free Alpaca account works).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fetchDailyBars } from "./prices/alpaca.ts";

const KEEP_BARS = 800; // about 3 years of trading days
const DIR = "data/prices";

const keyId = process.env.ALPACA_API_KEY_ID;
const secret = process.env.ALPACA_API_SECRET_KEY;
if (!keyId || !secret) {
  console.error("Set ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY to download prices.");
  process.exit(1);
}

const members = JSON.parse(readFileSync("data/members.json", "utf8")) as {
  themes: { etfs: string[]; members: { ticker: string }[] }[];
};
const tickers = [...new Set(["SPY", ...members.themes.flatMap((t) => [...t.etfs, ...t.members.map((m) => m.ticker)])])].sort();
const start = new Date(Date.now() - 3.5 * 365 * 86400000).toISOString().slice(0, 10);
console.log(`Fetching ${tickers.length} tickers from Alpaca since ${start}`);

const all = await fetchDailyBars(tickers, start, { keyId, secret, feed: process.env.ALPACA_FEED });

mkdirSync(DIR, { recursive: true });
const failed: Record<string, string> = {};
for (const t of tickers) {
  const bars = (all.get(t) ?? []).filter((b) => Number.isFinite(b.close)).slice(-KEEP_BARS);
  if (!bars.length) {
    failed[t] = "no bars";
    continue;
  }
  const csv = ["date,open,high,low,close,volume", ...bars.map((b) => `${b.date},${b.open},${b.high},${b.low},${b.close},${b.volume}`)];
  writeFileSync(`${DIR}/${t}.csv`, csv.join("\n") + "\n");
}

const ok = tickers.length - Object.keys(failed).length;
writeFileSync(`${DIR}/_status.json`, JSON.stringify({ generatedAt: new Date().toISOString(), provider: "alpaca", ok, failed }, null, 2) + "\n");
console.log(`Done: ${ok}/${tickers.length} ok`);
for (const [t, msg] of Object.entries(failed)) console.warn(`  ${t}: ${msg}`);
if (ok === 0) process.exit(1);
