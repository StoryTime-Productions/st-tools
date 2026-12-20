import type { HangoutStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  disambiguate,
  groupByStatus,
  seasonLabel,
  type BucketItemView,
  type BucketStatus,
} from "@/lib/bucket-list-core";
import { hangoutEnded } from "@/lib/lifecycle";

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
      status: true,
      startSlot: true,
      stops: {
        select: { durationMinutes: true, arriveBy: true },
        orderBy: { position: "asc" as const },
      },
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
  doneAt: Date | null;
  createdAt: Date;
  suggestedBy: { name: string | null } | null;
  hangouts: {
    id: string;
    title: string;
    status: HangoutStatus;
    startSlot: string | null;
    stops: { durationMinutes: number; arriveBy: string | null }[];
  }[];
  tags: { name: string }[];
};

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
    doneAt: row.doneAt,
    createdAt: row.createdAt,
    tags: row.tags.map((tag) => tag.name),
  };
}

/** Every item, grouped into the three list columns. The list is shared, so there is no per-viewer filtering. */
export async function getBucketList() {
  const rows = await prisma.bucketItem.findMany({ include: itemInclude });
  return groupByStatus(rows.map(toView));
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
