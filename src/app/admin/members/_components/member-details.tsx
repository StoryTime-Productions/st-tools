"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { MemberStats } from "@/lib/member-stats-core";

const day = (value: string) =>
  new Date(`${value}T12:00:00Z`).toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

function Section({ title, empty, items }: { title: string; empty: string; items: string[] }) {
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.map((item, index) => (
            <li key={index} className="break-words">
              {item}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The member's name; it opens what they took part in. */
export function MemberDetails({
  name,
  since,
  periodLabel,
  total,
  stats,
}: {
  name: string;
  since: string;
  periodLabel: string;
  total: number;
  stats: MemberStats;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="link"
          className="text-foreground h-auto max-w-full min-w-0 shrink justify-start p-0 text-left font-medium [overflow-wrap:anywhere] whitespace-normal underline underline-offset-4 max-lg:min-h-11 max-md:h-auto"
        >
          {name}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85dvh] flex-col">
        <DialogHeader>
          <DialogTitle className="break-words">{name}</DialogTitle>
          <DialogDescription>
            Member since {since}. Showing {periodLabel}.
          </DialogDescription>
        </DialogHeader>
        <div
          role="region"
          aria-label="Activity"
          tabIndex={0}
          className="min-h-0 space-y-4 overflow-y-auto px-1 [overflow-wrap:anywhere]"
        >
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">
              Hangouts: {stats.attended.length} of {total}
              {stats.drove > 0 ? `, drove ${stats.drove}` : ""}
            </h3>
            {stats.attended.length === 0 ? (
              <p className="text-muted-foreground text-sm">None yet.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {stats.attended.map((hangout) => (
                  <li key={hangout.id}>
                    <Link
                      href={`/hub/hangouts/${hangout.id}`}
                      className="underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
                    >
                      {hangout.title}
                    </Link>
                    <span className="text-muted-foreground">
                      {" "}
                      · {day(hangout.day)}
                      {hangout.drove ? " · drove" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <Section
            title="Ideas suggested"
            empty="None yet."
            items={stats.suggested.map((idea) => `${idea.title} · ${day(idea.day)}`)}
          />
          <Section title="Projects now" empty="Not on a project board." items={stats.projects} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
