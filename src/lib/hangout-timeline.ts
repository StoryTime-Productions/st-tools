import { discordMessageUrl, personName } from "@/lib/hangout-events";
import {
  discordPostOf,
  entryDetail,
  readableSlots,
  timelineFamily,
  type TimelineEntryView,
} from "@/lib/hangout-timeline-core";
import { prisma } from "@/lib/prisma";

const MAX_ENTRIES = 300;

/** Newest first: every logged event of the hangouts planned from a bucket-list item. */
export async function getItemTimeline(itemId: string): Promise<TimelineEntryView[]> {
  const rows = await prisma.hangoutEvent.findMany({
    // route recomputes were logged once; they are noise, so the old ones stay hidden
    where: { hangout: { bucketItemId: itemId }, kind: { not: "rides.recomputed" } },
    orderBy: { at: "desc" },
    take: MAX_ENTRIES,
    select: {
      id: true,
      at: true,
      kind: true,
      summary: true,
      before: true,
      after: true,
      actor: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
  });

  return rows.map((row) => {
    const post = discordPostOf(row.after);
    return {
      id: row.id,
      at: row.at.toISOString(),
      kind: row.kind,
      family: timelineFamily(row.kind),
      summary: readableSlots(
        row.summary.replaceAll("{actor}", row.actor ? personName(row.actor) : "Someone")
      ),
      actor: row.actor
        ? { id: row.actor.id, name: personName(row.actor), avatarUrl: row.actor.avatarUrl }
        : null,
      discordUrl: post ? discordMessageUrl(post) : null,
      detail: entryDetail(row.before, row.kind === "discord.posted" ? null : row.after),
    };
  });
}

/** The item's cancelled hangouts, newest first: no card lists them, so the item links to them. */
export async function getCancelledHangouts(itemId: string) {
  return prisma.hangout.findMany({
    where: { bucketItemId: itemId, status: "CANCELLED" },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, startSlot: true, createdAt: true },
  });
}
