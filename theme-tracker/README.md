# Theme tracker

Ranks stock themes (cybersecurity, semis, nuclear and more) by the strength of their members, and opens each theme as a grid of its members' charts. This repo is phase 1: theme definitions plus the two data jobs.

## How theme members are picked

No hand-picking. Each theme in `config/themes.json` points at one or more thematic ETFs. Every Sunday the **Weekly theme members** workflow downloads each ETF's holdings from [TickerInside](https://tickerinside.com/api/) (free, no key; falls back to the issuer's own file if that fails), keeps US-listed stocks, averages their weights across the theme's ETFs, and keeps the top 25 (at least 0.5% weight). The result is `data/members.json`.

- Add a theme: add a line to `config/themes.json` Any US ETF that TickerInside covers works. Optionally add it to `config/etf-sources.json` (iShares, Global X or ARK) as a fallback source.
- Optional overrides: `overrides.include` / `overrides.exclude` in `config/themes.json`, keyed by theme slug.
- If an ETF's file can't be downloaded, the theme keeps last week's members and the run notes a warning.

## Data credit

ETF holdings data: [TickerInside](https://tickerinside.com/), licensed CC BY 4.0.

## Prices

The **Nightly prices** workflow (Mon to Fri, 22:30 UTC) downloads daily bars for every member, every theme ETF and SPY into `data/prices/<TICKER>.csv` (about 3 years). It uses Stooq, which is free and needs no key. To switch to Tiingo, add a repository secret named `TIINGO_API_KEY`. `data/prices/_status.json` lists any ticker that failed.

## Run locally

Needs Node 22.18 or newer (runs the TypeScript files directly, no install step).

```
npm test
npm run members
npm run prices
```

## Next phases

2. Scoring and the ranked theme list. 3. Theme page with the chart grid. 4. Scanner. 5. Intraday, alerts, more.
