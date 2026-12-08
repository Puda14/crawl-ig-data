export type TaggedCheckpoint = {
  account: string;
  reel: string;
  url: string;
  reelOrder: number;
  taggedPosition: number;
  savedAt: string;
};

export type TaggedCheckpointSnapshot = {
  saved: TaggedCheckpoint[];
  live: { account: string; reelOrder: number; taggedPosition: number }[];
  writeFailed: boolean;
};
