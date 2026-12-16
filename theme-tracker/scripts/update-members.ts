// Weekly job: rebuilds each theme's member list from its ETFs' published holdings.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fetchHoldings, type EtfSource } from "./holdings/sources.ts";
import type { Holding } from "./holdings/parse.ts";
import { sleep } from "./lib/http.ts";

type Theme = { slug: string; name: string; etfs: string[] };
type Config = {
  settings: { maxMembers: number; minMembers: number; minWeightPct: number };
  themes: Theme[];
  overrides: { include: Record<string, string[]>; exclude: Record<string, string[]> };
};
type Member = { ticker: string; name: string; weightPct: number; etfs: string[] };
type ThemeOut = Theme & { members: Member[]; updatedAt: string; warnings: string[] };

const OUT = "data/members.json";
const config: Config = JSON.parse(readFileSync("config/themes.json", "utf8"));
const sources: Record<string, EtfSource> = JSON.parse(readFileSync("config/etf-sources.json", "utf8"));
const previous: Record<string, ThemeOut> = existsSync(OUT)
  ? Object.fromEntries((JSON.parse(readFileSync(OUT, "utf8")).themes as ThemeOut[]).map((t) => [t.slug, t]))
  : {};

// Fetch each ETF once, even when several themes use it.
const etfs = [...new Set(config.themes.flatMap((t) => t.etfs))];
const holdings = new Map<string, Holding[]>();
const etfErrors = new Map<string, string>();
const etfInfo: Record<string, { source: string; holdingsAsOf: string | null; count: number }> = {};
for (const etf of etfs) {
  try {
    const r = await fetchHoldings(etf, sources[etf]);
    if (!r.holdings.length) throw new Error("holdings file had no US equities");
    holdings.set(etf, r.holdings);
    etfInfo[etf] = { source: r.source, holdingsAsOf: r.asOf, count: r.holdings.length };
    console.log(`${etf}: ${r.holdings.length} US holdings from ${r.source} (as of ${r.asOf ?? "today"})`);
  } catch (e) {
    etfErrors.set(etf, (e as Error).message);
    console.warn(`${etf}: FAILED ${(e as Error).message}`);
  }
  await sleep(200);
}

const { maxMembers, minMembers, minWeightPct } = config.settings;
const now = new Date().toISOString();
const themesOut: ThemeOut[] = config.themes.map((theme) => {
  const warnings: string[] = [];
  const got = theme.etfs.filter((e) => holdings.has(e));
  for (const e of theme.etfs) if (etfErrors.has(e)) warnings.push(`${e}: ${etfErrors.get(e)}`);

  // Average each stock's weight across the theme's ETFs (missing = 0).
  const agg = new Map<string, Member>();
  for (const etf of got) {
    for (const h of holdings.get(etf)!) {
      const m = agg.get(h.ticker) ?? { ticker: h.ticker, name: h.name, weightPct: 0, etfs: [] };
      m.weightPct += h.weightPct / got.length;
      m.etfs.push(etf);
      agg.set(h.ticker, m);
    }
  }
  const exclude = new Set(config.overrides.exclude[theme.slug] ?? []);
  let members = [...agg.values()]
    .filter((m) => m.weightPct >= minWeightPct && !exclude.has(m.ticker))
    .sort((a, b) => b.weightPct - a.weightPct)
    .slice(0, maxMembers)
    .map((m) => ({ ...m, weightPct: Math.round(m.weightPct * 100) / 100 }));
  for (const t of config.overrides.include[theme.slug] ?? []) {
    if (!members.some((m) => m.ticker === t)) members.push({ ticker: t, name: "", weightPct: 0, etfs: ["manual"] });
  }

  // If every source failed or the list is too short, keep last week's members.
  const prev = previous[theme.slug];
  if (members.length < minMembers) {
    warnings.push(`only ${members.length} members found`);
    if (prev && prev.members.length >= minMembers) {
      warnings.push(`kept previous members from ${prev.updatedAt}`);
      return { ...theme, members: prev.members, updatedAt: prev.updatedAt, warnings };
    }
  }
  return { ...theme, members, updatedAt: now, warnings };
});

mkdirSync("data", { recursive: true });
writeFileSync(OUT, JSON.stringify({ generatedAt: now, credit: "ETF holdings: TickerInside (tickerinside.com), CC BY 4.0, with issuer files as fallback", etfs: etfInfo, themes: themesOut }, null, 2) + "\n");
const bad = themesOut.filter((t) => t.members.length < minMembers);
console.log(`Wrote ${OUT}: ${themesOut.length} themes, ${bad.length} below ${minMembers} members`);
for (const t of themesOut) console.log(`  ${t.slug}: ${t.members.length} members ${t.members.slice(0, 6).map((m) => m.ticker).join(", ")}`);
if (holdings.size === 0) process.exit(1);
