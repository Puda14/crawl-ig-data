import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { buildExcel } from "../lib/excel.ts";

test("Excel retains multiline caption, blank metrics, zero, date and Instagram links and the saved Tagged position", () => {
  const bytes = buildExcel([{
    id: "abc",
    taggedPosition: 107,
    kind: "reel",
    url: "https://www.instagram.com/reel/abc/",
    username: "creator",
    profileUrl: "https://www.instagram.com/creator/",
    caption: '=1+1\nChào & <bạn>',
    note: null,
    postedAt: "2025-01-01T18:30:00.000Z",
    followers: 2400,
    likes: 0,
    comments: 10,
    shares: null,
    views: 8300,
  }], { origin: "http://127.0.0.1:3124", account: "test_brand" });
  const files = unzipSync(bytes);
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  assert.match(sheet, /<c r="E2" t="inlineStr"><is><t xml:space="preserve">=1\+1\nChào &amp; &lt;bạn&gt;<\/t>/);
  assert.match(sheet, /<c r="F2" s="2"><v>45659\.0625<\/v><\/c>/);
  assert.match(sheet, /<c r="H2"><v>0<\/v><\/c>/);
  assert.doesNotMatch(sheet, /r="J2"|<f>/);
  assert.match(sheet, /<c r="M2" s="3"><v>107<\/v><\/c>/);
  const links = strFromU8(files["xl/worksheets/_rels/sheet1.xml.rels"]);
  assert.match(links, /Target="https:\/\/www\.instagram\.com\/reel\/abc\/"/);
  assert.match(links, /Target="https:\/\/www\.instagram\.com\/creator\/"/);
  assert.ok(links.includes("http://127.0.0.1:3124/tagged-position?account=test_brand&amp;reel=abc&amp;position=107"));
});
