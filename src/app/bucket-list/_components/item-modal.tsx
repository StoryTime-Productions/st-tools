"use client";

import { useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, ExternalLink, MapPin, MessageSquare, Pencil } from "lucide-react";
import { BucketGallery } from "@/app/bucket-list/_components/bucket-gallery";
import { BucketItemDialog } from "@/app/bucket-list/_components/bucket-item-dialog";
import type { BucketViewer } from "@/app/bucket-list/_components/bucket-list-view";
import { ItemTimeline } from "@/app/bucket-list/_components/item-timeline";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GoogleDriveIcon } from "@/components/icons/google-drive";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  canManageItem,
  doneDay,
  seasonLabel,
  statusLabel,
  type BucketItemView,
} from "@/lib/bucket-list-core";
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

/** 90 -> "1 h 30 min", 60 -> "1 h", 45 -> "45 min". */
function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ");
}

interface CancelledHangout {
  id: string;
  title: string;
  startSlot: string | null;
  createdAt: Date;
}

const TAG_DATE = new Intl.DateTimeFormat("en-CA", {
  month: "short",
  day: "numeric",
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
                    : "border-foreground/40 text-foreground border border-dashed bg-transparent text-[10px] font-medium"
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

function Stops({ item }: { item: BucketItemView }) {
  if (item.stops.length === 0) return null;
  return (
    <section aria-label="Stops" className="space-y-2">
      <h3 className="text-sm font-semibold">Stops</h3>
      <ol className="space-y-1.5 text-sm">
        {item.stops.map((stop, index) => (
          <li key={index} className="flex items-baseline gap-3">
            <span className="text-muted-foreground w-[4.5rem] shrink-0 tabular-nums">
              {stop.when ?? `Stop ${index + 1}`}
            </span>
            <span className="min-w-0 flex-1 break-words">{stop.title}</span>
            <span className="text-muted-foreground shrink-0">{duration(stop.durationMinutes)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const DRIVE_FOLDER = "https://drive.google.com/drive/folders/";

/** Opens the item's shared Drive folder in a new tab: where the photos live and where people upload. */
function DriveLink({ item, className }: { item: BucketItemView; className?: string }) {
  if (!item.driveFolderId) return null;
  return (
    <Button variant="outline" size="sm" className={cn("gap-2 max-md:h-11", className)} asChild>
      <a href={DRIVE_FOLDER + item.driveFolderId} target="_blank" rel="noopener noreferrer">
        <GoogleDriveIcon className="size-4" />
        Open in Drive
        <ExternalLink aria-hidden="true" className="size-3.5" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </Button>
  );
}

function Details({
  item,
  narrow,
  canEdit,
  onEdit,
  editButtonRef,
  cancelled,
}: {
  cancelled: CancelledHangout[];
  item: BucketItemView;
  /** The single-column modal, whose close button is over this column. */
  narrow: boolean;
  /** Someone who may change this item: a pencil by the title opens the one editor. */
  canEdit: boolean;
  onEdit: () => void;
  editButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  const season = seasonLabel(item.season, item.seasonYear);
  return (
    <div className="space-y-5 p-5">
      {/* one column of links at the right edge; where the close button shares it, they start below it */}
      <div
        className={cn(
          "flex items-center gap-3",
          // only the link column has to start below the close button; a lone title just stops short of it
          item.hangoutId || item.driveFolderId ? (narrow ? "pt-6" : "max-md:pt-6") : "pr-8"
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <DialogTitle
            tabIndex={-1}
            className="min-w-0 text-2xl leading-tight break-words outline-none"
          >
            {item.title}
          </DialogTitle>
          {canEdit ? (
            <Button
              ref={editButtonRef}
              type="button"
              variant="outline"
              size="icon"
              className="size-8 shrink-0 max-md:size-11"
              aria-label="Edit"
              title="Edit"
              onClick={onEdit}
            >
              <Pencil aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
        </div>
        {item.hangoutId || item.driveFolderId ? (
          <div className="flex shrink-0 flex-col gap-2">
            <DriveLink item={item} className="justify-start" />
            {item.hangoutId ? (
              <Button
                variant="outline"
                size="sm"
                className="justify-start gap-2 max-md:h-11"
                asChild
              >
                <Link href={`/hub/hangouts/${item.hangoutId}`}>
                  <CalendarDays aria-hidden="true" className="size-4" />
                  Open hangout
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <DialogDescription asChild>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Badge variant="outline">{statusLabel(item.status)}</Badge>
          {cancelled.map((hangout) => {
            const day = hangout.startSlot
              ? new Date(`${hangout.startSlot.slice(0, 10)}T12:00:00Z`)
              : hangout.createdAt;
            return (
              <Badge key={hangout.id} variant="destructive" asChild>
                <Link
                  href={`/hub/hangouts/${hangout.id}`}
                  title={hangout.title}
                  className="max-md:px-3 max-md:py-2"
                >
                  Cancelled
                  {/* a date only when there are several to tell apart */}
                  {cancelled.length > 1 ? ` · ${TAG_DATE.format(day)}` : null}
                  <span className="sr-only">: open {hangout.title}</span>
                </Link>
              </Badge>
            );
          })}
          {item.doneAt ? (
            <span>
              {DATE.format(new Date(`${doneDay(item.hangoutSlot, item.doneAt)}T12:00:00Z`))}
              {season ? ` (${season})` : null}
            </span>
          ) : null}
          {item.place ? (
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden="true" className="size-3.5" />
              {item.place}
            </span>
          ) : null}
          {season && !item.doneAt ? <span>({season})</span> : null}
        </div>
      </DialogDescription>

      {item.tags.length > 0 ? (
        <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
          {item.tags.map((tag) => (
            <li key={tag}>
              <Badge variant="secondary" className="max-w-full break-all">
                {tag}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}

      {(item.description ?? item.notes) ? (
        <p className="text-sm leading-6 break-words whitespace-pre-line">
          {item.description ?? item.notes}
        </p>
      ) : null}

      {item.discordMessageUrl ? (
        <Button variant="outline" size="sm" className="gap-1.5 max-md:h-11" asChild>
          <a href={item.discordMessageUrl} target="_blank" rel="noopener noreferrer">
            <MessageSquare aria-hidden="true" className="size-3.5" />
            View the Discord post
            <ExternalLink aria-hidden="true" className="size-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
      ) : null}

      <Stops item={item} />
      <People item={item} />

      {item.status === "DONE" && item.driveFolderId ? (
        <BucketGallery itemId={item.id} itemTitle={item.title} photoCount={item.photoCount} />
      ) : null}
    </div>
  );
}

// each scroll column grows with its content and only scrolls past this height
const COLUMN_CAP = "[&>[data-slot=scroll-area-viewport]]:max-h-[min(86dvh,760px)]";
const COLUMN_CAP_PHONE = "max-sm:[&>[data-slot=scroll-area-viewport]]:max-h-[calc(100dvh-5rem)]";

/**
 * One bucket-list item as a dialog, opened by `?item=` so it can be linked to: its details on the
 * left, the timeline of its hangout on the right (below the details on a phone).
 *
 * Shape follows content: two columns only once the timeline has entries; otherwise one narrow
 * column (with an empty-timeline note when the item has a hangout). On a phone an item with a
 * timeline, stops or photos is a full-screen sheet; anything shorter is a sheet from the bottom.
 */
export function ItemModal({
  item,
  timeline,
  cancelled = [],
  viewer,
}: {
  cancelled?: CancelledHangout[];
  item: BucketItemView;
  timeline: TimelineEntryView[];
  viewer: BucketViewer;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  // a hangout is edited on its own page; only a plain idea, which has none, is edited here
  const canEdit = item.hangoutId === null && canManageItem(item, viewer);
  const hasHangout = item.hangoutId !== null;
  const twoColumns = timeline.length > 0;
  // enough to fill a phone screen: timeline entries, stops or photos; anything less is a short sheet
  const rich =
    twoColumns || item.stops.length > 0 || (item.status === "DONE" && Boolean(item.driveFolderId));

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) router.replace(pathname, { scroll: false });
      }}
    >
      <DialogContent
        className={cn(
          "gap-0 overflow-hidden p-0 max-sm:pb-20",
          twoColumns ? "max-w-5xl sm:max-w-5xl" : "max-w-lg sm:max-w-lg",
          rich
            ? "max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0"
            : "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none"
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
        <div className={cn("grid min-h-0", twoColumns && "md:grid-cols-[1fr_380px]")}>
          <ScrollArea className={cn("min-h-0", COLUMN_CAP, COLUMN_CAP_PHONE)}>
            <Details
              item={item}
              narrow={!twoColumns}
              canEdit={canEdit}
              onEdit={() => setEditing(true)}
              editButtonRef={editButton}
              cancelled={cancelled}
            />
            {hasHangout ? (
              <div className={cn("border-t p-5", twoColumns && "md:hidden")}>
                <h3 className="mb-2 text-sm font-semibold">Timeline</h3>
                <ItemTimeline entries={timeline} />
              </div>
            ) : null}
          </ScrollArea>
          {twoColumns ? (
            <aside className="bg-muted/30 flex min-h-48 flex-col border-l max-md:hidden">
              <h3 className="px-5 pt-5 pb-2 text-sm font-semibold">Timeline</h3>
              <ScrollArea className={cn("min-h-0 flex-1 px-5", COLUMN_CAP)}>
                <ItemTimeline entries={timeline} />
              </ScrollArea>
            </aside>
          ) : null}
        </div>
        {editing ? (
          <BucketItemDialog
            item={item}
            open
            onOpenChange={(open) => setEditing(open)}
            returnFocusTo={() => editButton.current}
          />
        ) : null}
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
