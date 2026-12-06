import Link from "next/link";
import { TaggedPosition } from "@/components/tagged-position";
import { parseTaggedLocation } from "@/lib/tagged-location";

export default async function TaggedPositionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { account, reel, position } = await searchParams;
  const location = parseTaggedLocation(account, reel, position);
  return (
    <main className="site-shell max-w-xl py-10">
      <section className="panel p-6" aria-labelledby="position-heading">
        <h1 id="position-heading" className="text-xl font-bold">Vị trí trong Tagged</h1>
        {location
          ? <TaggedPosition location={location} />
          : <p className="mt-3 text-sm text-red-700">Liên kết vị trí Tagged không hợp lệ.</p>}
        <Link href="/" className="mt-5 inline-block text-sm font-semibold text-primary hover:underline">Về bảng kết quả</Link>
      </section>
    </main>
  );
}
