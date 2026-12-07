import assert from "node:assert/strict";
import test from "node:test";
import type { InstagramRecord } from "../lib/instagram-data.ts";
import { filterRecords, parseResultFilters, resultFilterParams } from "../lib/result-filters.ts";
import { buildCsv } from "../lib/csv.ts";
import { parseCrawlDateRange } from "../lib/crawl-selection.ts";

const sample: InstagramRecord = {
  id: "AbC", kind: "reel", url: "https://www.instagram.com/creator/reel/AbC/",
  username: "creator", profileUrl: "https://www.instagram.com/creator/", caption: 'Làn da, "mới"\nDòng 2',
  postedAt: "2026-12-05T17:10:00Z", taggedPosition: 7, reelOrder: 4,
  followers: 1200, likes: 5, comments: 0, shares: null, views: 80, note: null,
};

test("a crawl date range needs two real dates in order and accepts a single day", () => {
  assert.equal(parseCrawlDateRange("2026-12-06", ""), null);
  assert.equal(parseCrawlDateRange("2026-12-07", "2026-12-06"), null);
  assert.equal(parseCrawlDateRange("2026-02-30", "2026-03-01"), null);
  assert.deepEqual(parseCrawlDateRange("2026-12-06", "2026-12-06"), {
    mode: "date", from: "2026-12-06", to: "2026-12-06",
  });
});

test("filters use strict bounds, preserve zero, and compare inclusive calendar dates in UTC+7", () => {
  const criteria = parseResultFilters(resultFilterParams({
    q: "CREATOR", likesGt: "4", likesLt: "6", viewsLt: "81", followersGt: "1199",
    commentsLt: "1", dateFrom: "2026-12-06", dateTo: "2026-12-06",
  }));
  assert.ok(criteria);
  const records = [
    sample,
    { ...sample, id: "too-low", likes: 4 },
    { ...sample, id: "too-high", likes: 6 },
    { ...sample, id: "unknown", comments: null },
    { ...sample, id: "previous-day", postedAt: "2026-12-05T16:59:59Z" },
  ];
  assert.deepEqual(filterRecords(records, criteria).map(({ id }) => id), ["AbC"]);
  const shares = parseResultFilters(new URLSearchParams({ sharesLt: "1" }));
  assert.ok(shares);
  assert.deepEqual(filterRecords([sample, { ...sample, shares: 0 }], shares).map(({ shares }) => shares), [0]);
  assert.equal(parseResultFilters(new URLSearchParams({ dateFrom: "2026-02-30" })), null);
  assert.equal(parseResultFilters(new URLSearchParams({ likesGt: "1.5" })), null);
});

test("CSV includes original URLs, numeric position, and quoted multiline text as UTF-8", () => {
  const csv = buildCsv([sample, { ...sample, caption: "=1+1" }], { origin: "http://127.0.0.1:3124", account: "brand" });
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"Làn da, ""mới""\nDòng 2"'));
  assert.ok(csv.includes("https://www.instagram.com/creator/reel/AbC/"));
  assert.ok(csv.includes("http://127.0.0.1:3124/tagged-position?account=brand&reel=AbC&position=7"));
  assert.ok(csv.includes("2026-12-06 00:10:00"));
  assert.ok(csv.includes("'=1+1"));
});
