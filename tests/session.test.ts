import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { INSTAGRAM, taggedUrl } from "../lib/instagram-data.ts";
import { crawlTagged, verifyInstagramSession, waitForInstagramSession } from "../lib/instagram.ts";

test("login waits for the Instagram screen and the saved session survives reopening Chrome", async () => {
  const profile = await mkdtemp(join(tmpdir(), "ig-tagged-test-"));
  const launch = () => chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
  try {
    const context = await launch();
    try {
      const page = context.pages()[0];
      assert.equal(await verifyInstagramSession(page, AbortSignal.timeout(5_000)), null);
      await page.route(`${INSTAGRAM}/**`, (route) => {
        const path = new URL(route.request().url()).pathname;
        return route.fulfill({
          contentType: "text/html",
          body: path === "/accounts/login/" ? '<main><input name="username"><a href="/welcome/">Continue</a></main>' : "<main>Signed in</main>",
          headers: path === "/welcome/" ? { "Set-Cookie": "sessionid=fixture; Secure; HttpOnly; Path=/; Max-Age=600" } : {},
        });
      });
      const login = waitForInstagramSession(page, AbortSignal.timeout(8_000), async () => {
        assert.ok(page.url().includes("/accounts/login/"));
        await page.getByRole("link", { name: "Continue" }).click();
      });
      await login;
    } finally {
      await context.close();
    }

    const resumed = await launch();
    try {
      assert.ok((await resumed.cookies(INSTAGRAM)).some(({ name }) => name === "sessionid"));
      const page = resumed.pages()[0];
      await page.route(`${INSTAGRAM}/accounts/edit/`, (route) => route.fulfill({
        contentType: "text/html",
        body: "<main>Account settings</main>",
      }));
      assert.ok((await verifyInstagramSession(page, AbortSignal.timeout(5_000)))! > Date.now());
      await page.route(`${INSTAGRAM}/accounts/edit/`, (route) => route.fulfill({
        contentType: "text/html",
        body: `<script>history.replaceState(null, "", "/accounts/login/")</script><input name="username">`,
      }));
      assert.equal(await verifyInstagramSession(page, AbortSignal.timeout(5_000)), null);
    } finally {
      await resumed.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("a crawl that reaches the Instagram login page asks for a separate login", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    await page.route(taggedUrl("test_brand"), (route) => route.fulfill({
      status: 302,
      headers: { location: `${INSTAGRAM}/accounts/login/` },
    }));
    await page.route(`${INSTAGRAM}/accounts/login/`, (route) => route.fulfill({ body: "<input name='username'>" }));
    await assert.rejects(crawlTagged(page, "test_brand", 1, {
      signal: AbortSignal.timeout(8_000),
      discovering: () => assert.fail("Login must be handled first."),
      found: () => assert.fail("The login page has no posts."),
      record: () => assert.fail("The login page has no posts."),
    }), /Chọn Đăng nhập Instagram/);
  } finally {
    await browser.close();
  }
});
