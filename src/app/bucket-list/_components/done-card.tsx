"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/link-pending";
import { ImageOff, MapPin } from "lucide-react";
import { ProjectCover } from "@/app/hub/_components/project-cover";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { doneDay, unpaidLabel, type BucketItemView } from "@/lib/bucket-list-core";
import { projectInitials } from "@/lib/hub-format";
import { cn } from "@/lib/utils";

const MAX_AVATARS = 5;

const DATE = new Intl.DateTimeFormat("en-CA", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Toronto",
});

const thumb = (fileId: string) => `/api/bucket-list/photos/${fileId}?size=thumb`;

function Cover({ item }: { item: BucketItemView }) {
  const [broken, setBroken] = useState(false);
  const cover = item.coverFileId ?? item.firstPhotoId;
  const count = item.photoCount ?? 0;
  // the server already looked in the folder, so this is the final height from the first paint
  if (!cover || count === 0 || broken) {
    return (
      <div
        aria-hidden="true"
        className="bg-muted text-foreground/70 flex h-12 items-center justify-center gap-1.5 rounded-t-3xl text-xs"
      >
        {/* said only when the folder was read and is empty, not when it couldn't be */}
        {item.photoCount === 0 || !item.driveFolderId ? (
          <>
            <ImageOff aria-hidden="true" className="size-3.5" />
            No photos yet
          </>
        ) : item.photoCount === null ? (
          "Photos unavailable"
        ) : null}
      </div>
    );
  }
  return (
    <div className="bg-muted relative aspect-[2/1] overflow-hidden rounded-t-3xl sm:aspect-video">
      {/* Drive thumbnails come through our own route, so next/image has nothing to optimise */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={thumb(cover)}
        alt=""
        className="size-full object-cover"
        onError={() => setBroken(true)}
      />
      <span className="absolute right-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
        {count} {count === 1 ? "photo" : "photos"}
      </span>
    </div>
  );
}

function AvatarStack({ item }: { item: BucketItemView }) {
  if (item.people.length === 0) return null;
  const shown = item.people.slice(0, MAX_AVATARS);
  const more = item.people.length - shown.length;
  const names = item.people.map((person) => person.name);
  const label = `With ${
    names.length <= 3
      ? names.length > 1
        ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
        : names[0]
      : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
  }`;
  return (
    <div role="img" aria-label={label} className="flex items-center -space-x-1.5">
      {shown.map((person) => (
        <Avatar key={person.name} aria-hidden="true" className="ring-card size-7 ring-2">
          {person.avatarUrl ? <AvatarImage src={person.avatarUrl} alt="" /> : null}
          <AvatarFallback
            className={cn(
              "text-[10px]",
              person.member
                ? "bg-primary text-primary-foreground font-semibold"
                : "bg-card text-foreground border-foreground/40 border border-dashed"
            )}
          >
            {projectInitials(person.name)}
          </AvatarFallback>
        </Avatar>
      ))}
      {more > 0 ? (
        <span
          aria-hidden="true"
          className="bg-muted text-foreground ring-card z-10 flex size-7 items-center justify-center rounded-full border text-[10px] font-medium ring-2"
        >
          +{more}
        </span>
      ) : null}
    </div>
  );
}

/**
 * A Done item, photo first: cover, title, date and place, one line about the day, and who was there.
 * The whole card is one link (the title stretches over it); `actions` sit above it.
 */
export function DoneCard({
  item,
  href,
  actions,
}: {
  item: BucketItemView;
  /** Where the card goes: the item's modal, or its hangout page until the modal exists. */
  href: string | null;
  actions?: ReactNode;
}) {
  // the hangout's cover image hangs over the bottom edge of the photo; with none, nothing changes
  const logo = item.hangoutId !== null ? item.hangoutCoverUrl : null;
  const title = (
    <span className="line-clamp-2 break-words" title={item.title}>
      {item.title}
    </span>
  );
  return (
    <Card className="has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-background relative gap-0 rounded-3xl py-0 transition-shadow hover:shadow-md has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-offset-2">
      <div className="relative">
        <Cover item={item} />
        {logo ? (
          <ProjectCover
            title={item.title}
            coverImageUrl={logo}
            className="ring-card absolute -bottom-6 left-4 size-12 rounded-2xl ring-4"
          />
        ) : null}
      </div>
      <div className={cn("space-y-2 p-4", logo && "pt-8")}>
        <h4 className="text-base font-semibold">
          {href ? (
            <Link
              href={href}
              data-item-link={item.id}
              className="after:absolute after:inset-0 after:rounded-3xl focus:outline-none"
            >
              {title}
              <LinkPending />
            </Link>
          ) : (
            title
          )}
        </h4>
        {item.doneAt || item.place ? (
          <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm">
            {item.doneAt ? (
              <span className="shrink-0">
                {DATE.format(new Date(`${doneDay(item.hangoutSlot, item.doneAt)}T12:00:00Z`))}
              </span>
            ) : null}
            {item.doneAt && item.place ? <span aria-hidden="true">·</span> : null}
            {item.place ? (
              <>
                <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{item.place}</span>
              </>
            ) : null}
          </p>
        ) : null}
        {item.description ? (
          <p className="line-clamp-2 text-sm break-words">{item.description}</p>
        ) : null}
        {unpaidLabel(item.hangoutState) ? (
          <Badge variant="outline">{unpaidLabel(item.hangoutState)}</Badge>
        ) : null}
        <AvatarStack item={item} />
      </div>
      {actions ? (
        <div className="[&_button]:bg-background/80 [&_button]:hover:bg-background absolute top-2 right-2 z-10 [&_button]:rounded-full [&_button]:backdrop-blur">
          {actions}
        </div>
      ) : null}
    </Card>
  );
}
