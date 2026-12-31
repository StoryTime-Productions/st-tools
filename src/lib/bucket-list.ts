import type { HangoutStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  groupByStatus,
  noteProse,
  noteWhere,
  doneDay,
  seasonOfDay,
  type BucketItemView,
  type BucketPerson,
  type BucketStop,
  type BucketStatus,
  type HangoutState,
} from "@/lib/bucket-list-core";
import { listFolderPhotos } from "@/lib/drive";
import { hangoutEnded, hangoutPhase, unpaidCount, type ShareMoney } from "@/lib/lifecycle";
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
      coverImageUrl: true,
      status: true,
      startSlot: true,
      availabilityDeadline: true,
      availability: { select: { userId: true } },
      costs: {
        select: {
          shares: {
            select: { userId: true, status: true, amountCents: true, paidCents: true },
          },
        },
      },
      stops: {
        select: { durationMinutes: true, arriveBy: true, type: true, title: true },
        orderBy: { position: "asc" as const },
      },
      attendees: {
        where: { status: "GOING" as const },
        select: {
          commute: true,
          user: { select: { id: true, name: true, email: true, avatarUrl: true } },
        },
      },
      guests: { select: { name: true, commute: true }, orderBy: { createdAt: "asc" as const } },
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
    availabilityDeadline?: Date | null;
    availability?: { userId: string }[];
    costs?: { shares: (ShareMoney & { userId: string })[] }[];
    id: string;
    title: string;
    description: string | null;
    coverImageUrl: string | null;
    status: HangoutStatus;
    startSlot: string | null;
    stops: { durationMinutes: number; arriveBy: string | null; type: string; title: string }[];
    attendees: {
      commute: string | null;
      user: { id: string; name: string | null; email: string; avatarUrl: string | null };
    }[];
    guests: { name: string; commute: string | null }[];
  }[];
  tags: { name: string }[];
};

function peopleOf(hangout: ItemRow["hangouts"][number] | null): BucketPerson[] {
  if (!hangout) return [];
  return [
    ...hangout.attendees.map(({ user, commute }) => ({
      id: user.id,
      name: user.name ?? user.email.split("@")[0],
      avatarUrl: user.avatarUrl,
      member: true,
      note: commute,
    })),
    ...hangout.guests.map((guest) => ({
      id: null,
      name: guest.name,
      avatarUrl: null,
      member: false,
      note: guest.commute,
    })),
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

function stateOf(
  hangout: ItemRow["hangouts"][number] | null,
  viewerId: string | undefined
): HangoutState | null {
  if (!hangout) return null;
  const shares = (hangout.costs ?? []).flatMap((cost) => cost.shares);
  const unpaid = unpaidCount(shares);
  const phase = hangoutPhase(hangout, hangout.stops, unpaid);
  if (phase === "CANCELLED") return null;
  const deadline = hangout.availabilityDeadline ?? null;
  const deadlinePassed =
    phase === "COLLECTING" && deadline !== null && deadline.getTime() < Date.now();
  return {
    phase,
    unpaid,
    toConfirm: shares.filter((share) => share.status === "SENT").length,
    deadline: deadline?.toISOString() ?? null,
    deadlinePassed,
    needsAvailability:
      phase === "COLLECTING" &&
      !deadlinePassed &&
      !!viewerId &&
      !(hangout.availability ?? []).some((answer) => answer.userId === viewerId),
    owedCents: shares
      .filter((share) => share.userId === viewerId && share.status === "UNPAID")
      .reduce((sum, share) => sum + Math.max(0, share.amountCents - share.paidCents), 0),
  };
}

function toView(row: ItemRow, viewerId?: string): BucketItemView {
  const hangout = row.hangouts[0] ?? null;
  // a Done item's season and year are not chosen: they follow the day the hangout happened
  const day = row.status === "DONE" ? doneDay(hangout?.startSlot ?? null, row.doneAt) : null;
  const auto = day ? seasonOfDay(day) : null;
  const mainStop = hangout?.stops.find((stop) => stop.type !== "COMMUTE");
  return {
    id: row.id,
    // once there is a hangout it owns the name: that is what the cards and the editor show
    title: hangout?.title ?? row.title,
    notes: row.notes,
    status: row.status,
    season: auto?.season ?? row.season,
    seasonYear: auto?.seasonYear ?? row.seasonYear,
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
    hangoutCoverUrl: hangout?.coverImageUrl ?? null,
    hangoutSlot: hangout?.startSlot ?? null,
    eventStart: hangout?.startSlot?.slice(11, 16) ?? null,
    eventMinutes: mainStop?.durationMinutes ?? null,
    hangoutState: stateOf(hangout, viewerId),
  };
}

/** Every item, grouped into the three list columns. The list is shared, so there is no per-viewer filtering. */
export async function getBucketList(viewerId?: string) {
  const rows = await prisma.bucketItem.findMany({ include: itemInclude });
  return groupByStatus(rows.map((row) => toView(row, viewerId)));
}

/**
 * Looks in each Done item's Drive folder so the card knows its cover and photo count before it
 * paints, and never changes height afterwards. A folder that cannot be read leaves the count unknown.
 */
export async function withPhotoCovers(
  grouped: Record<BucketStatus, BucketItemView[]>
): Promise<Record<BucketStatus, BucketItemView[]>> {
  const done = await Promise.all(
    grouped.DONE.map(async (item) => {
      if (!item.driveFolderId) return item;
      const result = await listFolderPhotos(item.driveFolderId);
      if (result.state !== "ok") return item;
      const { photos } = result;
      return { ...item, photoCount: photos.length, firstPhotoId: photos[0]?.id ?? null };
    })
  );
  return { ...grouped, DONE: done };
}

export async function getBucketItem(id: string) {
  const row = await prisma.bucketItem.findUnique({ where: { id }, include: itemInclude });
  return row ? toView(row) : null;
}

/** The item a hangout belongs to, for the hangout page. */
export async function getBucketItemForHangout(hangoutId: string) {
  const row = await prisma.bucketItem.findFirst({
    where: { hangouts: { some: { id: hangoutId } } },
    include: itemInclude,
  });
  return row ? toView(row) : null;
}
