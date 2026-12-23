import type { HangoutStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  disambiguate,
  groupByStatus,
  seasonLabel,
  noteProse,
  noteWhere,
  type BucketItemView,
  type BucketPerson,
  type BucketStop,
  type BucketStatus,
} from "@/lib/bucket-list-core";
import { listFolderPhotos } from "@/lib/drive";
import { hangoutEnded } from "@/lib/lifecycle";
import { scheduleStops, timeText } from "@/lib/itinerary";

export * from "@/lib/bucket-list-core";

const itemInclude = {
  suggestedBy: { select: { name: true } },
  // the item's current hangout: the newest one that was not cancelled
  hangouts: {
    where: { status: { not: "CANCELLED" as const } },
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      startSlot: true,
      stops: {
        select: { durationMinutes: true, arriveBy: true, type: true, title: true },
        orderBy: { position: "asc" as const },
      },
      attendees: {
        where: { status: "GOING" as const },
        select: { user: { select: { name: true, email: true, avatarUrl: true } } },
      },
      guests: { select: { name: true }, orderBy: { createdAt: "asc" as const } },
    },
  },
  tags: { select: { name: true }, orderBy: { name: "asc" as const } },
};

type ItemRow = {
  id: string;
  title: string;
  notes: string | null;
  status: BucketStatus;
  season: BucketItemView["season"];
  seasonYear: number | null;
  suggestedById: string | null;
  driveFolderId: string | null;
  coverFileId: string | null;
  discordMessageUrl: string | null;
  doneAt: Date | null;
  createdAt: Date;
  suggestedBy: { name: string | null } | null;
  hangouts: {
    id: string;
    title: string;
    description: string | null;
    status: HangoutStatus;
    startSlot: string | null;
    stops: { durationMinutes: number; arriveBy: string | null; type: string; title: string }[];
    attendees: { user: { name: string | null; email: string; avatarUrl: string | null } }[];
    guests: { name: string }[];
  }[];
  tags: { name: string }[];
};

function peopleOf(hangout: ItemRow["hangouts"][number] | null): BucketPerson[] {
  if (!hangout) return [];
  return [
    ...hangout.attendees.map(({ user }) => ({
      name: user.name ?? user.email.split("@")[0],
      avatarUrl: user.avatarUrl,
      member: true,
    })),
    ...hangout.guests.map((guest) => ({ name: guest.name, avatarUrl: null, member: false })),
  ];
}

/** The hangout's stops, commutes left out, each with its clock time when something pins the clock. */
function stopsOf(hangout: ItemRow["hangouts"][number] | null): BucketStop[] {
  if (!hangout) return [];
  const { times } = scheduleStops(hangout.startSlot, hangout.stops);
  const startDay = hangout.startSlot?.slice(0, 10) ?? null;
  return hangout.stops.flatMap((stop, index) =>
    stop.type === "COMMUTE"
      ? []
      : [
          {
            title: stop.title,
            when: "at" in times[index] ? timeText(times[index], startDay) : null,
            durationMinutes: stop.durationMinutes,
          },
        ]
  );
}

function toView(row: ItemRow): BucketItemView {
  const hangout = row.hangouts[0] ?? null;
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    status: row.status,
    season: row.season,
    seasonYear: row.seasonYear,
    suggestedById: row.suggestedById,
    suggestedByName: row.suggestedBy?.name ?? null,
    hangoutId: hangout?.id ?? null,
    hangoutTitle: hangout?.title ?? null,
    hangoutEnded: hangout ? hangoutEnded(hangout, hangout.stops) : false,
    driveFolderId: row.driveFolderId,
    coverFileId: row.coverFileId,
    photoCount: null,
    firstPhotoId: null,
    place: hangout?.stops.find((stop) => stop.type !== "COMMUTE")?.title ?? noteWhere(row.notes),
    description: hangout?.description ?? noteProse(row.notes),
    people: peopleOf(hangout),
    doneAt: row.doneAt,
    createdAt: row.createdAt,
    tags: row.tags.map((tag) => tag.name),
    discordMessageUrl: row.discordMessageUrl,
    stops: stopsOf(hangout),
  };
}

/** Every item, grouped into the three list columns. The list is shared, so there is no per-viewer filtering. */
export async function getBucketList() {
  const rows = await prisma.bucketItem.findMany({ include: itemInclude });
  return groupByStatus(rows.map(toView));
}

/**
 * Looks in each Done item's Drive folder so the card knows its cover and photo count before it
 * paints, and never changes height afterwards. A folder that cannot be read counts as no photos.
 */
export async function withPhotoCovers(
  grouped: Record<BucketStatus, BucketItemView[]>
): Promise<Record<BucketStatus, BucketItemView[]>> {
  const done = await Promise.all(
    grouped.DONE.map(async (item) => {
      if (!item.driveFolderId) return item;
      const result = await listFolderPhotos(item.driveFolderId);
      const photos = result.state === "ok" ? result.photos : [];
      return { ...item, photoCount: photos.length, firstPhotoId: photos[0]?.id ?? null };
    })
  );
  return { ...grouped, DONE: done };
}

export async function getBucketItem(id: string) {
  const row = await prisma.bucketItem.findUnique({ where: { id }, include: itemInclude });
  return row ? toView(row) : null;
}

/** To do items an admin can plan a hangout from, for the create dialog. */
export async function getPlannableItems() {
  const rows = await prisma.bucketItem.findMany({
    where: { status: "TODO" },
    select: {
      id: true,
      title: true,
      notes: true,
      season: true,
      seasonYear: true,
      suggestedBy: { select: { name: true } },
    },
    orderBy: [{ title: "asc" }, { createdAt: "asc" }],
  });
  return disambiguate(
    rows.map((row) => ({
      id: row.id,
      title: row.title,
      notes: row.notes,
      detail: [seasonLabel(row.season, row.seasonYear), `by ${row.suggestedBy?.name ?? "someone"}`]
        .filter(Boolean)
        .join(" · "),
    }))
  );
}

/** The item a hangout belongs to, for the hangout page. */
export async function getBucketItemForHangout(hangoutId: string) {
  const row = await prisma.bucketItem.findFirst({
    where: { hangouts: { some: { id: hangoutId } } },
    include: itemInclude,
  });
  return row ? toView(row) : null;
}
