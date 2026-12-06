import assert from "node:assert/strict";
import test from "node:test";
import { parseCount, readMediaLink } from "../lib/instagram-data.ts";

test("only Instagram media links are accepted and tracking parameters are dropped", () => {
  assert.deepEqual(readMediaLink("/creator/reel/Ab_C-1/?igsh=abc"), {
    id: "Ab_C-1",
    kind: "reel",
    url: "https://www.instagram.com/creator/reel/Ab_C-1/",
  });
  assert.equal(readMediaLink("https://example.org/p/Ab_C-1/"), null);
  assert.equal(readMediaLink("/creator/tagged/"), null);
  assert.equal(readMediaLink("/reels/Ab_C-1/")?.id, "Ab_C-1");
  assert.equal(readMediaLink("/creator/reels/"), null);
  assert.equal(readMediaLink("/reels/audio/1959396901585170/"), null);
});

test("counts preserve zero, handle formatted numbers and leave unavailable metrics blank", () => {
  assert.equal(parseCount("0"), 0);
  assert.equal(parseCount("1,234"), 1234);
  assert.equal(parseCount("12.345"), 12345);
  assert.equal(parseCount("8 765"), 8765);
  assert.equal(parseCount("1.5K"), 1500);
  assert.equal(parseCount("1,2 Tr"), 1200000);
  assert.equal(parseCount(""), null);
  assert.equal(parseCount("Like"), null);
  assert.equal(parseCount("1,5"), null);
});
