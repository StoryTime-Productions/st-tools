import Link from "next/link";
import { ListChecks } from "lucide-react";

/** A way back to the bucket-list item this hangout was made from, which has its photos and history. */
export function BucketLink({ item }: { item: { id: string; title: string } | null }) {
  if (!item) return null;

  return (
    <Link
      href={`/bucket-list?item=${item.id}`}
      className="hover:bg-muted/40 inline-flex min-h-11 items-center gap-2 rounded-2xl border px-4 py-2 text-sm md:min-h-0"
    >
      <ListChecks className="size-4 shrink-0" aria-hidden="true" />
      <span className="break-words">Touching Grass: {item.title}</span>
    </Link>
  );
}
