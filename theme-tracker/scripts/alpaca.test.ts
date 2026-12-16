import { test } from "node:test";
import assert from "node:assert/strict";
import { addPage, type Bar } from "./prices/alpaca.ts";

test("Alpaca pages merge per ticker across pages", () => {
  const out = new Map<string, Bar[]>();
  addPage(out, { bars: { AAPL: [{ t: "2026-12-14T05:00:00Z", o: 1, h: 2, l: 0.5, c: 1.5, v: 100 }], "BRK.B": null } });
  addPage(out, { bars: { AAPL: [{ t: "2026-12-15T05:00:00Z", o: 1.5, h: 2.5, l: 1, c: 2, v: 200 }] }, next_page_token: null });
  assert.deepEqual(out.get("AAPL")?.map((b) => [b.date, b.close]), [["2026-12-14", 1.5], ["2026-12-15", 2]]);
  assert.deepEqual(out.get("BRK.B"), []);
});
