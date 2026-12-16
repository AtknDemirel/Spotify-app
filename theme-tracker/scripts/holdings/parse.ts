import { parseCsv } from "../lib/csv.ts";

export type Holding = { ticker: string; name: string; weightPct: number };

// US-listed common stock tickers: 1-5 letters, optional class suffix (BRK.B, BF-B).
const US_TICKER = /^[A-Z]{1,5}([.\-/][A-Z])?$/;

function findCol(header: string[], patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = header.findIndex((h) => p.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * Parses an issuer holdings CSV (iShares, Global X, ARK and similar).
 * Finds the header row by its Ticker column, keeps US equities only, and
 * returns holdings sorted by weight, largest first.
 */
export function parseHoldingsCsv(text: string): Holding[] {
  const rows = parseCsv(text.replace(/^﻿/, ""));
  const headerIdx = rows.findIndex((r) => r.some((c) => /^ticker$/i.test(c)));
  if (headerIdx < 0) throw new Error(`No header row with a Ticker column. Start of file: ${JSON.stringify(text.slice(0, 300))}`);
  const header = rows[headerIdx];
  const tIdx = findCol(header, [/^ticker$/i]);
  const nIdx = findCol(header, [/^name$/i, /^company$/i, /^security name$/i]);
  const wIdx = findCol(header, [/^weight \(%\)$/i, /^% of net assets$/i, /weight/i, /% of net/i]);
  const assetIdx = findCol(header, [/^asset class$/i]);
  const locIdx = findCol(header, [/^location$/i]);
  if (wIdx < 0) throw new Error("No weight column in holdings file");

  const out: Holding[] = [];
  for (const r of rows.slice(headerIdx + 1)) {
    if (r.length < header.length - 2) continue; // footer / disclaimer lines
    const ticker = (r[tIdx] ?? "").toUpperCase().replace(/\s+US$/, "").replace("/", ".");
    if (!US_TICKER.test(ticker)) continue;
    if (assetIdx >= 0 && !/^equity$/i.test(r[assetIdx] ?? "")) continue;
    if (locIdx >= 0 && !/^united states$/i.test(r[locIdx] ?? "")) continue;
    const weightPct = parseFloat((r[wIdx] ?? "").replace(/[%,]/g, ""));
    if (!Number.isFinite(weightPct) || weightPct <= 0) continue;
    out.push({ ticker, name: nIdx >= 0 ? r[nIdx] ?? "" : "", weightPct });
  }
  return out.sort((a, b) => b.weightPct - a.weightPct);
}
