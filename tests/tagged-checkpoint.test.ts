import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readTaggedCheckpoints, saveTaggedCheckpoint } from "../lib/tagged-checkpoint-store.ts";

test("keeps only the deepest Tagged link for each account on disk", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tagged-checkpoints-"));
  const path = join(directory, "profile", "tagged-checkpoints.json");
  try {
    assert.deepEqual(await readTaggedCheckpoints(path), []);
    const brand = {
      account: "arencia_global", reel: "R3000", url: "https://www.instagram.com/reel/R3000/",
      reelOrder: 3000, taggedPosition: 4000, savedAt: "2026-12-07T12:00:00.000Z",
    };
    const other = { ...brand, account: "other", reel: "Other", url: "https://www.instagram.com/p/Other/",
      reelOrder: 8, taggedPosition: 10 };
    await saveTaggedCheckpoint(brand, path);
    await saveTaggedCheckpoint(other, path);
    await saveTaggedCheckpoint({ ...brand, reel: "R100", url: "https://www.instagram.com/reel/R100/",
      reelOrder: 100, taggedPosition: 200 }, path);
    assert.deepEqual(await readTaggedCheckpoints(path), [brand, other]);
    const advanced = { ...brand, reel: "R4500", url: "https://www.instagram.com/reel/R4500/",
      reelOrder: 4500, taggedPosition: 6300 };
    await saveTaggedCheckpoint(advanced, path);
    assert.deepEqual(await readTaggedCheckpoints(path), [other, advanced]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
