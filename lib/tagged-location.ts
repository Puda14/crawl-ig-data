import { normalizeAccount } from "./instagram-data.ts";

export type TaggedLocation = {
  account: string;
  reel: string;
  position: number;
};

export type TaggedLocationJob = {
  id: string;
  status: "searching" | "found" | "closing" | "closed" | "error";
  message: string;
};

export function parseTaggedLocation(account: unknown, reel: unknown, position: unknown): TaggedLocation | null {
  const username = normalizeAccount(account);
  const index = typeof position === "string" && /^\d+$/.test(position) ? Number(position) : position;
  if (!username || typeof reel !== "string" || !/^[\w-]{1,40}$/.test(reel) ||
    typeof index !== "number" || !Number.isSafeInteger(index) || index < 1) return null;
  return { account: username, reel, position: index };
}

export function taggedLocationPath({ account, reel, position }: TaggedLocation) {
  return `/tagged-position?${new URLSearchParams({ account, reel, position: String(position) })}`;
}
