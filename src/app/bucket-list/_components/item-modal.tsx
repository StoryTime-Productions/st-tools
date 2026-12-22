"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, ExternalLink, MapPin } from "lucide-react";
import { BucketGallery } from "@/app/bucket-list/_components/bucket-gallery";
import { ItemTimeline } from "@/app/bucket-list/_components/item-timeline";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { seasonLabel, statusLabel, type BucketItemView } from "@/lib/bucket-list-core";
import type { TimelineEntryView } from "@/lib/hangout-timeline-core";
import { projectInitials } from "@/lib/hub-format";
import { cn } from "@/lib/utils";

const DATE = new Intl.DateTimeFormat("en-CA", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Toronto",
});

function People({ item }: { item: BucketItemView }) {
  if (item.people.length === 0) return null;
  return (
    <section aria-label="Who was there" className="space-y-2">
      <h3 className="text-sm font-semibold">With</h3>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {item.people.map((person) => (
          <li key={person.name} className="flex items-center gap-2 text-sm">
            <Avatar aria-hidden="true" className="size-7">
              {person.avatarUrl ? <AvatarImage src={person.avatarUrl} alt="" /> : null}
              <AvatarFallback
                className={
                  person.member
                    ? "bg-primary/15 text-primary text-[10px] font-semibold"
                    : "bg-muted text-muted-foreground text-[10px]"
                }
              >
                {projectInitials(person.name)}
              </AvatarFallback>
            </Avatar>
            {person.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Details({ item }: { item: BucketItemView }) {
  const season = seasonLabel(item.season, item.seasonYear);
  return (
    <div className="space-y-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <DialogTitle
          tabIndex={-1}
          className="min-w-0 flex-1 text-xl leading-snug break-words outline-none"
        >
          {item.title}
        </DialogTitle>
        {item.hangoutId ? (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5 max-md:mr-8 max-md:h-11"
            asChild
          >
            <Link href={`/hub/hangouts/${item.hangoutId}`}>
              <CalendarDays aria-hidden="true" className="size-3.5" />
              Open hangout
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </Link>
          </Button>
        ) : null}
      </div>
      <DialogDescription asChild>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant="outline">{statusLabel(item.status)}</Badge>
          {item.doneAt ? <span>{DATE.format(new Date(item.doneAt))}</span> : null}
          {item.place ? (
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden="true" className="size-3.5" />
              {item.place}
            </span>
          ) : null}
          {season ? <span>{season}</span> : null}
        </div>
      </DialogDescription>

      {(item.description ?? item.notes) ? (
        <p className="text-sm leading-6 break-words whitespace-pre-line">
          {item.description ?? item.notes}
        </p>
      ) : null}

      <People item={item} />

      {item.status === "DONE" && item.driveFolderId ? (
        <BucketGallery itemId={item.id} itemTitle={item.title} />
      ) : null}
    </div>
  );
}

/**
 * One bucket-list item as a dialog, opened by `?item=` so it can be linked to: its details on the
 * left, the timeline of its hangout on the right (below the details on a phone).
 */
export function ItemModal({
  item,
  timeline,
}: {
  item: BucketItemView;
  timeline: TimelineEntryView[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  // an item with no hangout has no timeline, so its dialog is a single narrow column
  const hasTimeline = item.hangoutId !== null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) router.replace(pathname, { scroll: false });
      }}
    >
      <DialogContent
        className={cn(
          "gap-0 overflow-hidden p-0",
          hasTimeline
            ? "h-[min(86dvh,760px)] max-w-5xl sm:max-w-5xl"
            : "max-h-[86dvh] max-w-lg sm:max-w-lg"
        )}
        data-testid="item-modal"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document
            .querySelector<HTMLElement>("[data-testid=item-modal] [data-slot=dialog-title]")
            ?.focus();
        }}
        onCloseAutoFocus={(event) => {
          // the modal has no trigger, so hand focus back to the card link that opened it
          const opener = document.querySelector<HTMLElement>(
            `[data-item-link="${item.id}"], a[href*="item=${item.id}"]`
          );
          if (opener) {
            event.preventDefault();
            opener.focus();
          }
        }}
      >
        <div className={cn("grid min-h-0", hasTimeline && "md:grid-cols-[1fr_380px]")}>
          <ScrollArea className="min-h-0 max-md:max-h-[calc(86dvh-2rem)]">
            <Details item={item} />
            {hasTimeline ? (
              <div className="border-t p-5 md:hidden">
                <h3 className="mb-2 text-sm font-semibold">Timeline</h3>
                <ItemTimeline entries={timeline} />
              </div>
            ) : null}
          </ScrollArea>
          {hasTimeline ? (
            <aside className="bg-muted/30 flex min-h-0 flex-col border-l max-md:hidden">
              <h3 className="px-5 pt-5 pb-2 text-sm font-semibold">Timeline</h3>
              <ScrollArea className="min-h-0 flex-1 px-5">
                <ItemTimeline entries={timeline} />
              </ScrollArea>
            </aside>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** `?item=` names an item that is gone (deleted, or a mistyped link): say so and clear the id. */
export function MissingItemModal() {
  const router = useRouter();
  const pathname = usePathname();
  const close = () => router.replace(pathname, { scroll: false });

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-sm" data-testid="item-missing">
        <DialogTitle>That item no longer exists</DialogTitle>
        <DialogDescription>It may have been deleted, or the link is out of date.</DialogDescription>
        <Button className="max-md:h-11" onClick={close}>
          Back to the list
        </Button>
      </DialogContent>
    </Dialog>
  );
}
