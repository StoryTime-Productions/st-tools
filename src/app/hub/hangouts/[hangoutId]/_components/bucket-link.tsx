import Link from "next/link";
import { ListChecks } from "lucide-react";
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
          Bucket list
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Link
          href={`/bucket-list?item=${item.id}`}
          className="inline-flex min-h-11 items-center text-sm font-medium break-words underline-offset-4 hover:underline md:min-h-0"
        >
          {item.title}
        </Link>
        <Badge variant="secondary">{statusLabel(item.status)}</Badge>
      </CardContent>
    </Card>
  );
}
