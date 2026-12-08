import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { normalizeAccount, readMediaLink } from "./instagram-data.ts";
import type { TaggedCheckpoint } from "./tagged-checkpoint.ts";

const storagePath = () => join(process.env.REELBEACON_PROFILE ?? ".instagram-session", "tagged-checkpoints.json");

export async function readTaggedCheckpoints(path = storagePath()): Promise<TaggedCheckpoint[]> {
  const raw = await readFile(/* turbopackIgnore: true */ path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "[]";
    throw error;
  });
  const saved: unknown = JSON.parse(raw);
  if (!Array.isArray(saved)) throw new Error("Tệp điểm quét không hợp lệ.");
  return saved.flatMap((entry) => {
    const account = normalizeAccount(entry?.account);
    const media = typeof entry?.url === "string" ? readMediaLink(entry.url) : null;
    if (!account || !media || media.id !== entry.reel || !Number.isSafeInteger(entry.reelOrder) || entry.reelOrder < 1 ||
      !Number.isSafeInteger(entry.taggedPosition) || entry.taggedPosition < 1 ||
      typeof entry.savedAt !== "string" || !Number.isFinite(Date.parse(entry.savedAt))) return [];
    return [{ account, reel: media.id, url: media.url, reelOrder: entry.reelOrder,
      taggedPosition: entry.taggedPosition, savedAt: entry.savedAt }];
  });
}

export async function saveTaggedCheckpoint(point: TaggedCheckpoint, path = storagePath()) {
  const saved = await readTaggedCheckpoints(path);
  const previous = saved.find(({ account }) => account === point.account);
  if (previous && (previous.taggedPosition > point.taggedPosition ||
    previous.taggedPosition === point.taggedPosition && (previous.reelOrder > point.reelOrder ||
      previous.reelOrder === point.reelOrder && previous.reel === point.reel && previous.url === point.url))) return;

  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(temporary, JSON.stringify([...saved.filter(({ account }) => account !== point.account), point]), { mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
