import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { type InstagramRecord, taggedUrl } from "../lib/instagram-data.ts";
import type { CrawlSelection } from "../lib/crawl-selection.ts";
import { crawlTagged, locateTaggedReel } from "../lib/instagram.ts";

test("keeps Tagged in the main tab and matches background view counts to the right Reel", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const pages: Record<string, string> = {
      "/test_brand/tagged/": `<main>
        <a href="/test_brand/reels/">Profile Reels</a>
        <a href="/p/P2/">Photo</a>
        <a href="/p/C1/"><svg width="16" height="16" aria-label="Carousel"></svg></a>
        <a href="/creator/reel/R1/?source=tagged">Reel</a>
        <a href="/p/R1/">Same item</a>
        <a href="/p/R2/"><svg width="16" height="16" aria-label="Clip"></svg></a>
      </main>`,
      "/reels/R1/": `<meta property="og:description" content='123 likes, 24 comments - creator on January 2, 2025: "Chào từ Reel
Dòng thứ hai". '>
      <main><article>
        <header><a href="/creator/">creator</a></header>
        <a href="/p/R1/c/comment/"><time datetime="2025-01-05T01:30:00.000Z">Comment</time></a>
        <section><span dir="auto">3 lượt chia sẻ</span><span dir="auto">42 lượt xem</span></section>
        <a href="/reels/R1/"><time datetime="2025-01-02T01:30:00.000Z">Posted</time></a>
      </article></main>`,
      "/p/R2/": `<main><article>
        <header><a href="/photographer/">photographer</a></header>
        <h1 dir="auto">Caption Reel thứ hai</h1>
        <section><span dir="auto">0 likes</span><a href="#">View all 14 comments</a></section>
        <time datetime="2025-01-03T05:00:00.000Z">Posted</time>
      </article></main>`,
      "/photographer/": "<main><header>photographer</header></main>",
      "/creator/": `<main><header><a href="/creator/followers/"><span title="1,234">1.2K</span> followers</a></header></main>`,
      "/photographer/reels/": `<main>
        <a href="/photographer/reel/Other/"><div><svg aria-label="View Count Icon"></svg><span>99K</span></div></a>
        <a href="/photographer/reel/R2/"><div>800 likes</div><div><div><svg aria-label="View Count Icon"></svg></div><span>4.2K</span></div></a>
      </main>`,
    };
    const visited: string[] = [];
    await page.context().route("https://www.instagram.com/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      visited.push(path);
      if (path === "/creator/reel/R1/" || path === "/reel/R1/") {
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<script>history.replaceState(null, "", "/reels/R1/")</script>${pages["/reels/R1/"]}`,
        });
        return;
      }
      const body = pages[path];
      await route.fulfill({ status: body ? 200 : 404, contentType: "text/html; charset=utf-8", body: body ?? "Unavailable" });
    });
    const records: InstagramRecord[] = [];
    let discovered = 0;
    await crawlTagged(page, "test_brand", 2, {
      signal: AbortSignal.timeout(20_000),
      discovering: () => assert.equal(page.url(), taggedUrl("test_brand")),
      found: (count) => { discovered = count; },
      record: (row) => {
        assert.equal(page.url(), taggedUrl("test_brand"));
        records.push(row);
      },
    });
    assert.equal(discovered, 2);
    assert.deepEqual(records[0], {
      id: "R1", kind: "reel", url: "https://www.instagram.com/creator/reel/R1/",
      taggedPosition: 3,
      reelOrder: 1,
      username: "creator", profileUrl: "https://www.instagram.com/creator/", caption: "Chào từ Reel\nDòng thứ hai",
      postedAt: "2025-01-02T01:30:00.000Z", followers: 1234, likes: 123, comments: 24,
      shares: 3, views: 42, note: null,
    });
    assert.deepEqual(records.map(({ id, kind }) => [id, kind]), [["R1", "reel"], ["R2", "reel"]]);
    assert.ok(!visited.includes("/p/P2/"));
    assert.ok(!visited.includes("/p/C1/"));
    assert.deepEqual(visited.filter((path) => path.endsWith("/reels/")), ["/photographer/reels/"]);
    assert.deepEqual(page.context().pages(), [page]);
    assert.equal(records[1]?.likes, 0);
    assert.equal(records[1]?.comments, 14);
    assert.equal(records[1]?.shares, null);
    assert.equal(records[1]?.username, "photographer");
    assert.equal(records[1]?.views, 4200);
    assert.equal(records[1]?.taggedPosition, 4);
    assert.equal(records[1]?.reelOrder, 2);
  } finally {
    await browser.close();
  }
});

test("starts by Tagged slot or Reel order and resumes from the last Reel shortcode", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await context.route("https://www.instagram.com/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const body = path === "/test_brand/tagged/" ? `<main>
         <a href="/p/Photo/">Photo</a><a href="/reel/First/">First</a><a href="/p/Other/">Other photo</a>
         <a href="/reel/Second/">Second</a><a href="/reel/Third/">Third</a>
      </main>` : "<main><article><h1 dir='auto'>Caption</h1></article></main>";
      return route.fulfill({ contentType: "text/html", body });
    });
    async function readFirst(selection: CrawlSelection) {
      const records: InstagramRecord[] = [];
      await crawlTagged(page, "test_brand", 1, {
        signal: AbortSignal.timeout(10_000),
        discovering: () => {},
        found: (count) => assert.equal(count, 1),
        record: (record) => records.push(record),
      }, selection);
      return records.map(({ id, reelOrder, taggedPosition }) => [id, reelOrder, taggedPosition]);
    }
    assert.deepEqual(await readFirst({ mode: "tagged", position: 3 }), [["Second", 2, 4]]);
    assert.deepEqual(await readFirst({ mode: "reel", position: 3 }), [["Third", 3, 5]]);
    assert.deepEqual(await readFirst({ mode: "resume", after: "First", existing: new Set(["First", "Second"]) }), [["Third", 3, 5]]);
  } finally {
    await browser.close();
  }
});

test("reopens Tagged, lazily loads more rows and highlights the same Reel after its position changes", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 500 } });
    await page.route(taggedUrl("test_brand"), (route) => route.fulfill({
      contentType: "text/html",
      body: `<main>
        <a href="/p/new/" style="display:block;height:900px">New photo</a>
        <a href="/reel/Other/" style="display:block;height:900px">Another Reel</a>
        <script>
          addEventListener("scroll", () => {
            document.querySelector("main").insertAdjacentHTML("beforeend",
              '<a href="/creator/reel/Target/" style="display:block;height:180px">Target Reel</a><div style="height:900px"></div>');
          }, { once: true });
        </script>
      </main>`,
    }));
    await locateTaggedReel(page, { account: "test_brand", reel: "Target", position: 1 }, AbortSignal.timeout(10_000));
    assert.equal(page.url(), taggedUrl("test_brand"));
    const highlighted = page.locator("[data-ig-tagged-highlight]");
    assert.equal(await highlighted.getAttribute("href"), "/creator/reel/Target/");
    assert.equal(await highlighted.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight;
    }), true);
  } finally {
    await browser.close();
  }
});

test("reports and reads Reels from the current batch before scrolling for more", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const pages: Record<string, string> = {
      "/test_brand/tagged/": `<main>
        <a href="/reel/First/" style="display:block;height:1600px">First Reel</a>
        <script>
          addEventListener("scroll", () => {
            document.querySelector("main").insertAdjacentHTML("beforeend", '<a href="/reel/Second/">Second Reel</a>');
          }, { once: true });
        </script>
      </main>`,
      "/reel/First/": '<main><article><h1 dir="auto">First caption</h1></article></main>',
      "/reel/Second/": '<main><article><h1 dir="auto">Second caption</h1></article></main>',
    };
    await context.route("https://www.instagram.com/**", (route) => route.fulfill({
      contentType: "text/html",
      body: pages[new URL(route.request().url()).pathname] ?? "",
    }));
    const events: (string | number)[] = [];
    await crawlTagged(page, "test_brand", 2, {
      signal: AbortSignal.timeout(10_000),
      discovering: () => {},
      found: (count) => events.push(count),
      record: (row) => events.push(row.id),
    });
    assert.deepEqual(events, [1, "First", 2, "Second"]);
  } finally {
    await browser.close();
  }
});

test("continues from a loaded Tagged grid and saves the deepest Reel even beyond the result limit", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 500 } });
    const page = await context.newPage();
    let taggedLoads = 0;
    const visited: string[] = [];
    await page.context().route("https://www.instagram.com/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/test_brand/tagged/") {
        taggedLoads++;
        return route.fulfill({ contentType: "text/html", body: `<main>
          <a href="/reel/R1/" style="display:block;height:1600px">First Reel</a>
          <script>
            let load = 1;
            addEventListener("scroll", () => {
              if (load > 2 || scrollY + innerHeight < document.documentElement.scrollHeight - 1) return;
              const links = load++ === 1 ? ['/p/Photo/', '/reel/R2/', '/reel/R3/'] : ['/reel/R4/'];
              for (const href of links) document.querySelector('main').insertAdjacentHTML('beforeend',
                '<a href="' + href + '" style="display:block;height:900px">New card</a>');
            });
          </script></main>` });
      }
      visited.push(path);
      return route.fulfill({ contentType: "text/html", body: '<main><article><h1 dir="auto">Caption</h1></article></main>' });
    });
    const session = { positions: new Map(), reels: new Map() };
    const records: string[] = [];
    const checkpoints: [string, number, number][] = [];
    const callbacks = {
      signal: AbortSignal.timeout(20_000), discovering: () => {}, found: () => {},
      record: ({ id }: InstagramRecord) => { records.push(id); },
      checkpoint: ({ reel, reelOrder, taggedPosition }: { reel: string; reelOrder: number; taggedPosition: number }) => {
        checkpoints.push([reel, reelOrder, taggedPosition]);
      },
    };
    await crawlTagged(page, "test_brand", 2, callbacks, { mode: "reel", position: 1 }, session);
    assert.deepEqual(records, ["R1", "R2"]);
    assert.deepEqual(checkpoints, [["R1", 1, 1], ["R3", 3, 4]]);
    await crawlTagged(page, "test_brand", 1, callbacks, { mode: "reel", position: 4 }, session);
    assert.equal(taggedLoads, 1);
    assert.deepEqual(checkpoints.at(-1), ["R4", 4, 5]);
    assert.deepEqual(visited, ["/reel/R1/", "/reel/R2/", "/reel/R4/"]);
    assert.deepEqual(records, ["R1", "R2", "R4"]);
  } finally {
    await browser.close();
  }
});

test("date mode scans beyond older Reels and returns every match on inclusive UTC+7 days", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 500 } });
    const page = await context.newPage();
    const dates: Record<string, string> = {
      Old: "2026-12-05T16:59:59Z",
      First: "2026-12-05T17:00:00Z",
      Last: "2026-12-07T16:59:59Z",
      New: "2026-12-07T17:00:00Z",
    };
    const visited: string[] = [];
    await context.route("https://www.instagram.com/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      visited.push(path);
      const id = path.split("/")[2];
      const body = path === "/test_brand/tagged/"
        ? `<main><a href="/reel/Old/" style="display:block;height:1600px">Old Reel</a>
          <script>
            addEventListener("scroll", () => {
              document.querySelector("main").insertAdjacentHTML("beforeend",
                '<a href="/reel/First/">First</a><a href="/reel/New/">New</a><a href="/reel/Unknown/">Unknown</a><a href="/reel/Last/">Last</a>');
            }, { once: true });
          </script></main>`
        : `<main><article><h1 dir="auto">Caption</h1>
          ${id === "Old" ? '<header><a href="/outside_author/">outside_author</a></header>' : ""}
          ${dates[id] ? `<time datetime="${dates[id]}">Posted</time>` : ""}</article></main>`;
      return route.fulfill({ contentType: "text/html", body });
    });
    const results: string[] = [];
    const checked: boolean[] = [];
    await crawlTagged(page, "test_brand", 1, {
      signal: AbortSignal.timeout(15_000), discovering: () => {}, found: () => {},
      dateChecked: (known) => checked.push(known),
      record: ({ id }) => results.push(id),
    }, { mode: "date", from: "2026-12-06", to: "2026-12-07" });
    assert.deepEqual(results, ["First", "Last"]);
    assert.deepEqual(checked, [true, true, true, false, true]);
    assert.ok(!visited.includes("/outside_author/"));
  } finally {
    await browser.close();
  }
});

test("a date scan reports Failed to Load and continues in the same tab after Retry", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 500 } });
    const page = await context.newPage();
    const visited: string[] = [];
    await context.route("https://www.instagram.com/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      visited.push(path);
      const body = path === "/test_brand/tagged/" ? `<main>
        <a href="/reel/First/" style="display:block;height:1500px">First Reel</a>
        <script>
          addEventListener('scroll', () => {
            document.body.insertAdjacentHTML('beforeend', '<div role="alert"><span>Failed to Load.</span> <button>Retry</button></div>');
            document.querySelector('button').onclick = () => {
              document.querySelector('[role="alert"]').remove();
              document.querySelector('main').insertAdjacentHTML('beforeend', '<a href="/reel/Second/">Second Reel</a>');
            };
          }, { once: true });
        </script>
      </main>` : `<main><article><h1 dir="auto">Caption</h1><time datetime="2026-12-07T15:30:00Z">Posted</time></article></main>`;
      return route.fulfill({ contentType: "text/html", body });
    });
    const scan = { positions: new Map(), reels: new Map() };
    const records: string[] = [];
    const checked = new Set<string>();
    const callbacks = {
      signal: AbortSignal.timeout(30_000), discovering: () => {}, found: () => {},
      dateChecked: (_known: boolean, id: string) => { checked.add(id); },
      record: ({ id }: InstagramRecord) => { records.push(id); },
    };
    const range = { mode: "date", from: "2026-12-06", to: "2026-12-07" } as const;
    await assert.rejects(crawlTagged(page, "test_brand", null, callbacks, range, scan), /Failed to Load/);
    assert.deepEqual(records, ["First"]);
    await page.getByRole("button", { name: "Retry" }).click();
    await crawlTagged(page, "test_brand", null, callbacks, { ...range, checked }, scan);
    assert.deepEqual(records, ["First", "Second"]);
    assert.deepEqual(visited, ["/test_brand/tagged/", "/reel/First/", "/reel/Second/"]);
  } finally {
    await browser.close();
  }
});

test("a deep Reel offset waits for a slow Tagged page and opens only the requested Reel", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 900, height: 500 } });
    const page = await context.newPage();
    const visited: string[] = [];
    await context.route("https://www.instagram.com/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      visited.push(path);
      const body = path === "/test_brand/tagged/" ? `<main><script>
        let end = 0;
        const append = () => {
          const cards = Array.from({ length: 1000 }, (_, i) => {
            const number = end + i + 1;
            return '<a href="/p/Photo' + number + '/" style="display:block">Ảnh</a>' +
              '<a href="/reel/R' + number + '/" style="display:block">Reel</a>';
          });
          document.querySelector("main").insertAdjacentHTML("beforeend", cards.join(""));
          end += 1000;
        };
        append();
        let loading = false;
        addEventListener("scroll", () => {
          if (end < 4000) append();
          else if (end === 4000 && !loading) {
            loading = true;
            const spinner = document.createElement("div");
            spinner.setAttribute("role", "progressbar");
            spinner.textContent = "Loading";
            document.querySelector("main").append(spinner);
            setTimeout(() => { spinner.remove(); append(); }, 5400);
          }
        });
      </script></main>` : "<main><article><h1 dir='auto'>Caption</h1></article></main>";
      return route.fulfill({ status: 200, contentType: "text/html", body });
    });
    const positions: number[] = [];
    const records: InstagramRecord[] = [];
    await crawlTagged(page, "test_brand", 1, {
      signal: AbortSignal.timeout(20_000), discovering: () => {}, found: () => {},
      seeking: (current) => positions.push(current),
      record: (record) => records.push(record),
    }, { mode: "reel", position: 4300 });
    assert.deepEqual(visited, ["/test_brand/tagged/", "/reel/R4300/"]);
    assert.deepEqual(records.map(({ id, reelOrder, taggedPosition }) => [id, reelOrder, taggedPosition]), [["R4300", 4300, 8600]]);
    assert.ok(positions.includes(4000));
    assert.equal(positions.at(-1), 5000);
  } finally {
    await browser.close();
  }
});

test("a redirect from Tagged to the profile Reels tab does not supply source posts", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.route(taggedUrl("test_brand"), (route) => route.fulfill({
      contentType: "text/html",
      body: '<script>history.replaceState(null, "", "/test_brand/reels/")</script><main><a href="/reel/NotTagged/">Reel from the profile</a></main>',
    }));
    await assert.rejects(crawlTagged(page, "test_brand", 1, {
      signal: AbortSignal.timeout(8_000),
      discovering: () => assert.fail("A redirect must not become the discovery source."),
      found: () => assert.fail("The Reels tab is not a Tagged result."),
      record: () => assert.fail("The Reels tab is not a Tagged result."),
    }), /đã chuyển khỏi tab Được gắn thẻ/);
  } finally {
    await browser.close();
  }
});
