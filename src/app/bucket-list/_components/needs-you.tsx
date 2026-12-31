import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { BucketItemView } from "@/lib/bucket-list-core";
import { formatDeadline } from "@/lib/hub-format";

const money = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

/** What is waiting on the viewer, gathered above the columns; absent when nothing is. */
export function NeedsYou({ items }: { items: BucketItemView[] }) {
  const rows = items.flatMap((item) => {
    const state = item.hangoutState;
    if (!state) return [];
    const href = `/hub/hangouts/${item.hangoutId}`;
    return [
      ...(state.needsAvailability
        ? [
            {
              key: `${item.id}-answer`,
              title: item.title,
              href,
              detail: state.deadline
                ? `Availability due ${formatDeadline(state.deadline)}`
                : "Availability wanted",
              action: "Add my availability",
            },
          ]
        : []),
      ...(state.owedCents > 0
        ? [
            {
              key: `${item.id}-pay`,
              title: item.title,
              href,
              detail: `You owe ${money.format(state.owedCents / 100)}`,
              action: "See what I owe",
            },
          ]
        : []),
    ];
  });
  if (rows.length === 0) return null;

  return (
    <section aria-labelledby="needs-you">
      <Card className="border-border/70 bg-background/85 rounded-3xl py-4 shadow-none">
        <CardContent className="space-y-3 px-4">
          <h2 id="needs-you" className="flex items-baseline justify-between font-semibold">
            Needs you
            <span className="text-muted-foreground font-normal">{rows.length}</span>
          </h2>
          <ul className="divide-border divide-y">
            {rows.map((row) => (
              <li
                key={row.key}
                className="flex flex-col gap-2 py-3 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words">{row.title}</p>
                  <p className="text-muted-foreground text-sm">{row.detail}</p>
                </div>
                <Button asChild className="max-sm:h-11 sm:shrink-0">
                  <Link href={row.href}>
                    {row.action}
                    <span className="sr-only">: {row.title}</span>
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </section>
  );
}
