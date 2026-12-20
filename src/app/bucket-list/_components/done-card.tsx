"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import type { BucketItemView } from "@/lib/bucket-list-core";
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

type Photos = { id: string }[] | null;

/** The item's Drive photos, or null while they load. Anything that goes wrong reads as no photos. */
function usePhotos(itemId: string, hasFolder: boolean): Photos {
  const [photos, setPhotos] = useState<Photos>(hasFolder ? null : []);
  useEffect(() => {
    if (!hasFolder) return;
    let live = true;
    fetch(`/api/bucket-list/items/${itemId}/photos`)
      .then((response) => response.json())
      .then((body: { state?: string; photos?: { id: string }[] }) => {
        if (live) setPhotos(body.state === "ok" ? (body.photos ?? []) : []);
      })
      .catch(() => live && setPhotos([]));
    return () => {
      live = false;
    };
  }, [itemId, hasFolder]);
  return photos;
}

function Cover({ item, photos }: { item: BucketItemView; photos: Photos }) {
  const [broken, setBroken] = useState(false);
  if (photos && (photos.length === 0 || broken)) {
    return <div aria-hidden="true" className="bg-muted h-12" />;
  }
  const cover = item.coverFileId ?? photos?.[0]?.id;
  return (
    <div className="bg-muted relative aspect-[2/1] sm:aspect-video">
      {cover ? (
        // Drive thumbnails come through our own route, so next/image has nothing to optimise
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumb(cover)}
          alt=""
          className="size-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : null}
      {photos ? (
        <span className="absolute right-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
          {photos.length} {photos.length === 1 ? "photo" : "photos"}
        </span>
      ) : null}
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
    <div role="img" aria-label={label} className="flex items-center -space-x-2">
      {shown.map((person) => (
        <Avatar key={person.name} aria-hidden="true" className="ring-card size-7 ring-2">
          {person.avatarUrl ? <AvatarImage src={person.avatarUrl} alt="" /> : null}
          <AvatarFallback
            className={cn(
              "text-[10px]",
              person.member
                ? "bg-primary/15 text-primary font-semibold"
                : "bg-muted text-muted-foreground border"
            )}
          >
            {projectInitials(person.name)}
          </AvatarFallback>
        </Avatar>
      ))}
      {more > 0 ? (
        <span
          aria-hidden="true"
          className="bg-muted text-muted-foreground ring-card z-10 flex size-7 items-center justify-center rounded-full border text-[10px] font-medium ring-2"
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
  const photos = usePhotos(item.id, Boolean(item.driveFolderId));
  const title = (
    <span className="line-clamp-2 break-words" title={item.title}>
      {item.title}
    </span>
  );
  return (
    <Card className="focus-within:ring-ring relative gap-0 py-0 transition-shadow focus-within:ring-2 focus-within:ring-offset-2 hover:shadow-md">
      <div className="overflow-hidden rounded-t-xl">
        <Cover item={item} photos={photos} />
      </div>
      <div className="space-y-2 p-4">
        <h3 className="text-base font-semibold">
          {href ? (
            <Link
              href={href}
              data-item-link={item.id}
              className="after:absolute after:inset-0 after:rounded-xl focus:outline-none"
            >
              {title}
            </Link>
          ) : (
            title
          )}
        </h3>
        {item.doneAt || item.place ? (
          <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm">
            {item.doneAt ? (
              <span className="shrink-0">{DATE.format(new Date(item.doneAt))}</span>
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
        <AvatarStack item={item} />
      </div>
      {actions ? <div className="absolute top-2 right-2 z-10">{actions}</div> : null}
    </Card>
  );
}
