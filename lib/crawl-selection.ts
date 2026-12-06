export type CrawlOffset = { mode: "tagged" | "reel"; position: number };
export type CrawlSelection = CrawlOffset | { mode: "resume"; after: string; existing: ReadonlySet<string> };
