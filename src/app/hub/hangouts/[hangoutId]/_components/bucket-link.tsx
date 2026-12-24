import Link from "next/link";
import { ChevronRight, ListChecks } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { statusLabel, type BucketStatus } from "@/lib/bucket-list-core";

/** The bucket-list item this hangout was made from; its status follows the hangout on its own. */
export function BucketLink({
  item,
}: {
  item: { id: string; title: string; status: BucketStatus } | null;
}) {
  if (!item) return null;

  return (
    <Card
      id="bucket-list"
      className="border-border/70 bg-background/85 gap-4 rounded-3xl shadow-none"
    >
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ListChecks className="size-4" aria-hidden="true" />
          Touching Grass
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Link
          href={`/bucket-list?item=${item.id}`}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium break-words underline underline-offset-4 hover:no-underline md:min-h-0"
        >
          {item.title}
          <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
        <Badge variant="secondary">{statusLabel(item.status)}</Badge>
      </CardContent>
    </Card>
  );
}
