import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: `${process.env.NEXT_PUBLIC_REELBEACON_DESKTOP === "1" ? "ReelBeacon" : "IG Tagged"} | Thu thập dữ liệu Instagram`,
  description: "Thu thập Reel trong tab Được gắn thẻ của tài khoản bạn chọn và xuất kết quả ra Excel.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
