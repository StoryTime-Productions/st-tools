"use client";

import { useState } from "react";
import {
  Bot,
  CalendarClock,
  Car,
  ChevronDown,
  ExternalLink,
  Flag,
  ListOrdered,
  MessageSquare,
  Receipt,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { TimelineEntryView, TimelineFamily } from "@/lib/hangout-timeline-core";
import { projectInitials } from "@/lib/hub-format";
import { cn } from "@/lib/utils";

const FAMILY_ICON: Record<TimelineFamily, LucideIcon> = {
  Availability: CalendarClock,
  Attendance: UserCheck,
  Plan: ListOrdered,
  Rides: Car,
  Costs: Receipt,
  Discord: MessageSquare,
  Hangout: Flag,
};

const DAY = new Intl.DateTimeFormat("en-CA", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "America/Toronto",
});
const TIME = new Intl.DateTimeFormat("en-CA", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Toronto",
});

/** Entries are newest first; keep that order and start a new group whenever the day changes. */
function groupByDay(entries: TimelineEntryView[]) {
  const groups: { day: string; entries: TimelineEntryView[] }[] = [];
  for (const entry of entries) {
    const day = DAY.format(new Date(entry.at));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

/** Whoever did it gets their avatar; the bot and system jobs get the bot icon. */
function EntryIcon({ entry }: { entry: TimelineEntryView }) {
  if (!entry.actor) {
    const Icon = entry.family === "Discord" ? Bot : FAMILY_ICON[entry.family];
    return (
      <span className="bg-background relative z-[1] flex size-7 items-center justify-center rounded-full border">
        <Icon aria-hidden="true" className="text-muted-foreground size-3.5" />
      </span>
    );
  }
  return (
    <Avatar aria-hidden="true" className="ring-background relative z-[1] size-7 ring-2">
      {entry.actor.avatarUrl ? <AvatarImage src={entry.actor.avatarUrl} alt="" /> : null}
      <AvatarFallback className="bg-primary/15 text-primary text-[10px] font-semibold">
        {projectInitials(entry.actor.name)}
      </AvatarFallback>
    </Avatar>
  );
}

function Changes({ detail }: { detail: NonNullable<TimelineEntryView["detail"]> }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="mt-1">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-2 h-8 gap-1 px-2 text-xs max-md:h-11">
          <ChevronDown
            aria-hidden="true"
            className={cn("size-3.5 transition-transform", open && "rotate-180")}
          />
          {open ? "Hide changes" : "Show changes"}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="bg-muted/50 mt-1 space-y-2 rounded-lg p-3 text-xs break-words">
          {detail.before.length > 0 ? (
            <div>
              <p className="text-muted-foreground mb-1 font-medium">Before</p>
              {detail.before.map((line, index) => (
                <p key={`${index}-${line}`}>{line}</p>
              ))}
            </div>
          ) : null}
          {detail.after.length > 0 ? (
            <div>
              <p className="text-muted-foreground mb-1 font-medium">After</p>
              {detail.after.map((line, index) => (
                <p key={`${index}-${line}`}>{line}</p>
              ))}
            </div>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Option A: compact log rows, day groups, the actor's avatar as each entry's icon. */
export function ItemTimeline({ entries }: { entries: TimelineEntryView[] }) {
  if (entries.length === 0) {
    return (
      <p className="text-muted-foreground py-4 text-sm">
        Nothing has happened yet. Changes to the hangout show up here as they are made.
      </p>
    );
  }
  return (
    <div>
      {groupByDay(entries).map(({ day, entries: dayEntries }) => (
        <section key={day} aria-label={day}>
          <h4 className="bg-background/95 text-muted-foreground sticky top-0 z-10 py-1.5 text-xs font-medium uppercase">
            {day}
          </h4>
          <ol className="relative space-y-3 pb-3">
            <span aria-hidden="true" className="bg-border absolute top-2 bottom-4 left-3.5 w-px" />
            {dayEntries.map((entry) => (
              <li key={entry.id} className="relative grid grid-cols-[28px_1fr] gap-3">
                <EntryIcon entry={entry} />
                <div className="min-w-0">
                  <p className={cn("text-sm break-words", !entry.actor && "text-muted-foreground")}>
                    {entry.summary}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {entry.family} ·{" "}
                    <time dateTime={entry.at}>{TIME.format(new Date(entry.at))}</time>
                  </p>
                  {entry.discordUrl ? (
                    <a
                      href={entry.discordUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:bg-accent focus-visible:ring-ring/50 -ml-2 inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] md:min-h-0 md:py-1"
                    >
                      View in Discord
                      <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  ) : null}
                  {entry.detail ? <Changes detail={entry.detail} /> : null}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
