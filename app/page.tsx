import { Instagram } from "lucide-react";
import Image from "next/image";
import { Dashboard } from "@/components/dashboard";

export default function Home() {
  const desktop = process.env.NEXT_PUBLIC_REELBEACON_DESKTOP === "1";
  return (
    <>
      <header className="border-b border-border bg-background">
        <div className="site-shell flex h-16 items-center gap-3">
          {desktop
            ? <Image src="/reelbeacon.png" alt="" width={38} height={38} unoptimized />
            : <span className="brand-mark"><Instagram aria-hidden="true" size={20} /></span>}
          <span className="text-[17px] font-bold tracking-tight">{desktop ? "ReelBeacon" : "IG Tagged"}</span>
        </div>
      </header>
      <main className="site-shell py-8 sm:py-10">
        <h1 className="text-[clamp(1.8rem,4vw,2.4rem)] leading-tight font-bold tracking-[-0.045em]">
          Thu thập dữ liệu Instagram
        </h1>
        <p className="mt-2.5 text-sm leading-6 text-muted-foreground sm:text-base">
          Theo dõi Reel trong tab Được gắn thẻ của tài khoản Instagram bạn chọn.
        </p>
        <Dashboard />
      </main>
    </>
  );
}
