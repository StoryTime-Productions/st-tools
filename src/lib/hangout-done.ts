import { createHash } from "node:crypto";
import { HangoutStatus } from "@prisma/client";
import { addDays, todayKey, torontoToUtc } from "@/lib/calendar";
import { claim, unclaim } from "@/lib/bot-tick";
import { postToChannel } from "@/lib/discord";
import { deadlineReminderMessage, photoFolderMessage } from "@/lib/discord-messages";
import { doneDay, seasonOfDay } from "@/lib/bucket-list-core";
import {
  createEventFolder,
  deleteFolder,
  driveConfigured,
  listFolderPhotos,
  renameFolder,
} from "@/lib/drive";
import { logBotPost, logHangoutEvent } from "@/lib/hangout-events";
import { hangoutEnd } from "@/lib/lifecycle";
import { prisma } from "@/lib/prisma";

// The bot tick's end-of-hangout jobs: flip an ended hangout's item to Done and give it a photo
// folder, announce the folder at the next midnight, and nudge once when an availability deadline
// passes with nothing locked in. Each job claims a HangoutNotification row first, so overlapping
// ticks cannot do the same thing twice, and gives the claim back when the work fails.

const DAY_MS = 86_400_000;
/** How long after the end the midnight announcement may still go out (a missed tick catches up). */
const ANNOUNCE_WINDOW_MS = 7 * DAY_MS;
const FOLDER_URL = "https://drive.google.com/drive/folders/";

const clean = (value: string) =>
  value
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** `YYYY-MM-DD Title @ Place`, the place left out when there is none. */
export function eventFolderName(startSlot: string, title: string, place: string | null) {
  const where = place ? clean(place) : "";
  return `${startSlot.slice(0, 10)} ${clean(title)}${where ? ` @ ${where}` : ""}`.slice(0, 150);
}

/** The next 00:00 Toronto time after an instant. */
export function nextTorontoMidnight(after: Date) {
  const day = after.toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  return torontoToUtc(addDays(day, 1), 0);
}

/**
 * A confirmed hangout whose last stop has ended: its In plan item becomes Done at that moment and a
 * shared photo folder is created under the st-uff folder. Without Drive set up the item still goes
 * Done, just without a folder; a Drive failure leaves it for the next tick.
 */
export async function finishDueHangouts(now = new Date()) {
  const parent = process.env.DRIVE_ST_UFF_FOLDER_ID;
  const candidates = await prisma.hangout.findMany({
    where: {
      status: HangoutStatus.SCHEDULED,
      backfilledAt: null,
      startSlot: { not: null, lte: `${todayKey(now)}T23:59` },
      bucketItem: { is: { status: "IN_PLAN" } },
    },
    select: {
      id: true,
      title: true,
      startSlot: true,
      bucketItemId: true,
      bucketItem: { select: { driveFolderId: true } },
      stops: {
        select: { durationMinutes: true, arriveBy: true, type: true, title: true },
        orderBy: { position: "asc" },
      },
    },
  });

  let finished = 0;
  for (const hangout of candidates) {
    const end = hangoutEnd(hangout.startSlot!, hangout.stops);
    if (now < end || !hangout.bucketItemId) continue;
    if (!(await claim(hangout.id, "done", "finished"))) continue;

    let folderId = hangout.bucketItem?.driveFolderId ?? null;
    if (!folderId && parent && driveConfigured()) {
      const place = hangout.stops.find((stop) => stop.type !== "COMMUTE")?.title ?? null;
      const folder = await createEventFolder(
        parent,
        eventFolderName(hangout.startSlot!, hangout.title, place)
      );
      if (!folder) {
        console.error("event folder not created for", hangout.id);
        await unclaim(hangout.id, "done", "finished");
        continue;
      }
      folderId = folder.id;
      await logHangoutEvent({
        hangoutId: hangout.id,
        actorId: null,
        kind: "lifecycle.folder",
        summary: "A photo folder was created for the event",
        after: { driveFolderId: folder.id },
      });
    }

    const flipped = await prisma.bucketItem.updateMany({
      where: { id: hangout.bucketItemId, status: "IN_PLAN" },
      data: {
        status: "DONE",
        doneAt: end,
        ...seasonOfDay(hangout.startSlot!.slice(0, 10)),
        ...(folderId ? { driveFolderId: folderId } : {}),
      },
    });
    if (flipped.count === 0) continue;
    await logHangoutEvent({
      hangoutId: hangout.id,
      actorId: null,
      kind: "lifecycle.done",
      summary: "The hangout ended and its bucket-list item moved to Done",
    });
    finished++;
  }
  return finished;
}

/**
 * The app owns each Done event's photo folder; nobody sets or edits the link. A Done item with no
 * folder (finished before Drive was set up, or made by a migration or backfill) gets one here, a few
 * per pass. A folder that has vanished from Drive is only noted on the timeline (see
 * `syncEventFolderName`), never swapped: the app may merely have lost access to it, and a new folder
 * would hide the photos that are still in the old one. Nothing is announced in Discord for these.
 */
export async function ensureEventFolders(limit = 5) {
  const parent = process.env.DRIVE_ST_UFF_FOLDER_ID;
  if (!parent || !driveConfigured()) return 0;
  const live = { status: { not: HangoutStatus.CANCELLED }, startSlot: { not: null } };
  const items = await prisma.bucketItem.findMany({
    where: { status: "DONE", driveFolderId: null, hangouts: { some: live } },
    orderBy: { doneAt: "desc" },
    take: limit,
    select: {
      id: true,
      hangouts: {
        where: live,
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          title: true,
          startSlot: true,
          stops: { select: { type: true, title: true }, orderBy: { position: "asc" } },
        },
      },
    },
  });

  let created = 0;
  for (const item of items) {
    const hangout = item.hangouts[0];
    if (!hangout?.startSlot) continue;
    const place = hangout.stops.find((stop) => stop.type !== "COMMUTE")?.title ?? null;
    const folder = await createEventFolder(
      parent,
      eventFolderName(hangout.startSlot, hangout.title, place)
    );
    if (!folder) {
      console.error("event folder not created for", hangout.id);
      continue;
    }
    // two overlapping ticks can both get here; only the first to save keeps its folder
    const linked = await prisma.bucketItem.updateMany({
      where: { id: item.id, driveFolderId: null },
      data: { driveFolderId: folder.id },
    });
    if (linked.count === 0) {
      await deleteFolder(folder.id);
      continue;
    }
    await logHangoutEvent({
      hangoutId: hangout.id,
      actorId: null,
      kind: "lifecycle.folder",
      summary: "A photo folder was created for the event",
      after: { driveFolderId: folder.id },
    });
    created++;
  }
  return created;
}

/**
 * A Done item's season and year are the day its hangout happened, never typed in. Reads already show
 * them that way; this keeps the saved values in step (a migrated item, or a hangout whose date was
 * changed after it finished).
 */
export async function syncDoneSeasons() {
  const items = await prisma.bucketItem.findMany({
    where: { status: "DONE" },
    select: {
      id: true,
      season: true,
      seasonYear: true,
      doneAt: true,
      hangouts: {
        where: { status: { not: HangoutStatus.CANCELLED } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { startSlot: true },
      },
    },
  });

  let fixed = 0;
  for (const item of items) {
    const day = doneDay(item.hangouts[0]?.startSlot ?? null, item.doneAt);
    if (!day) continue;
    const want = seasonOfDay(day);
    if (item.season === want.season && item.seasonYear === want.seasonYear) continue;
    await prisma.bucketItem.update({ where: { id: item.id }, data: want });
    fixed++;
  }
  return fixed;
}

/**
 * Keeps the event's Drive folder named after its hangout (`YYYY-MM-DD Title @ Place`). The app is
 * the only side that names the folder; nothing reads a rename made in Drive. Best effort: a Drive
 * failure never fails the caller, and a folder that is gone is noted on the timeline.
 */
export async function syncEventFolderName(hangoutId: string) {
  try {
    const hangout = await prisma.hangout.findUnique({
      where: { id: hangoutId },
      select: {
        title: true,
        startSlot: true,
        bucketItem: { select: { driveFolderId: true } },
        stops: { select: { type: true, title: true }, orderBy: { position: "asc" } },
      },
    });
    const folderId = hangout?.bucketItem?.driveFolderId;
    if (!hangout?.startSlot || !folderId) return "none" as const;

    const place = hangout.stops.find((stop) => stop.type !== "COMMUTE")?.title ?? null;
    const name = eventFolderName(hangout.startSlot, hangout.title, place);
    const result = await renameFolder(folderId, name);
    if (result === "renamed" || result === "missing") {
      await logHangoutEvent({
        hangoutId,
        actorId: null,
        kind: "lifecycle.folder",
        summary:
          result === "renamed"
            ? `The photo folder was renamed to ${name}`
            : "The photo folder could not be found in Drive",
        after: { driveFolderId: folderId, name },
      });
    }
    return result;
  } catch (error) {
    console.error("event folder rename failed for", hangoutId, error);
    return "failed" as const;
  }
}

/**
 * At the first midnight (Toronto) after the event, a plain message in the hangout's thread with the
 * photo folder link. No mentions.
 */
export async function announcePhotoFolders(now = new Date()) {
  const items = await prisma.bucketItem.findMany({
    where: {
      status: "DONE",
      driveFolderId: { not: null },
      doneAt: { gte: new Date(now.getTime() - ANNOUNCE_WINDOW_MS), lte: now },
      hangouts: {
        some: {
          status: HangoutStatus.SCHEDULED,
          backfilledAt: null,
          discordThreadId: { not: null },
        },
      },
    },
    select: {
      doneAt: true,
      driveFolderId: true,
      hangouts: {
        where: {
          status: HangoutStatus.SCHEDULED,
          backfilledAt: null,
          discordThreadId: { not: null },
        },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, title: true, discordThreadId: true },
      },
    },
  });

  let posted = 0;
  for (const item of items) {
    const hangout = item.hangouts[0];
    if (!hangout || now < nextTorontoMidnight(item.doneAt!)) continue;
    if (!(await claim(hangout.id, "photos", "announced"))) continue;

    const sent = await postToChannel(
      hangout.discordThreadId!,
      photoFolderMessage({
        hangoutTitle: hangout.title,
        folderUrl: FOLDER_URL + item.driveFolderId,
      })
    );
    if (sent) {
      posted++;
      await logBotPost(
        hangout.id,
        "STBot posted the photo folder link",
        hangout.discordThreadId!,
        sent
      );
    } else await unclaim(hangout.id, "photos", "announced");
  }
  return posted;
}

/** One reminder in the thread when a collecting hangout's availability deadline has passed. */
export async function remindMissedDeadlines(origin: string, now = new Date()) {
  const hangouts = await prisma.hangout.findMany({
    where: {
      status: HangoutStatus.COLLECTING,
      discordThreadId: { not: null },
      availabilityDeadline: { lte: now, gte: new Date(now.getTime() - ANNOUNCE_WINDOW_MS) },
    },
    select: { id: true, title: true, discordThreadId: true },
  });

  let posted = 0;
  for (const hangout of hangouts) {
    if (!(await claim(hangout.id, "deadline", "passed"))) continue;
    const sent = await postToChannel(
      hangout.discordThreadId!,
      deadlineReminderMessage({
        hangoutTitle: hangout.title,
        hangoutUrl: `${origin}/hub/hangouts/${hangout.id}`,
      })
    );
    if (!sent) {
      await unclaim(hangout.id, "deadline", "passed");
      continue;
    }
    posted++;
    await logHangoutEvent({
      hangoutId: hangout.id,
      actorId: null,
      kind: "availability.reminder",
      summary: "The availability deadline passed with no time locked in; a reminder was posted",
      after: { discord: { channelId: hangout.discordThreadId!, messageId: sent } },
    });
  }
  return posted;
}

/** How long after an event its folder is still checked for new photos. */
const PHOTO_WATCH_MS = 60 * DAY_MS;

/**
 * Adds an "added N photos" entry to the timeline when people drop new photos into a Done event's
 * folder. The watermark is the last `photos.added` entry, which keeps the folder's file ids; ids
 * not in it are new. One claim per batch (keyed by the new ids) keeps overlapping ticks from
 * logging it twice, and it is given back when the entry cannot be written.
 */
export async function pollNewPhotos(now = new Date()) {
  if (!driveConfigured()) return 0;
  const items = await prisma.bucketItem.findMany({
    where: {
      status: "DONE",
      driveFolderId: { not: null },
      doneAt: { gte: new Date(now.getTime() - PHOTO_WATCH_MS) },
      hangouts: { some: { status: HangoutStatus.SCHEDULED, backfilledAt: null } },
    },
    select: {
      driveFolderId: true,
      hangouts: {
        where: { status: HangoutStatus.SCHEDULED, backfilledAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });

  let logged = 0;
  for (const item of items) {
    const hangout = item.hangouts[0];
    if (!hangout) continue;
    const listing = await listFolderPhotos(item.driveFolderId!);
    if (listing.state !== "ok") continue;

    const last = await prisma.hangoutEvent.findFirst({
      where: { hangoutId: hangout.id, kind: "photos.added" },
      orderBy: { at: "desc" },
      select: { after: true },
    });
    const seen = new Set((last?.after as { fileIds?: string[] } | null)?.fileIds ?? []);
    const fresh = listing.photos.map((photo) => photo.id).filter((id) => !seen.has(id));
    if (fresh.length === 0) continue;

    const key = createHash("sha1").update(fresh.sort().join(",")).digest("hex").slice(0, 16);
    if (!(await claim(hangout.id, "photos-added", key))) continue;
    try {
      await prisma.hangoutEvent.create({
        data: {
          hangoutId: hangout.id,
          actorId: null,
          kind: "photos.added",
          summary: `${fresh.length} ${fresh.length === 1 ? "photo was" : "photos were"} added to the folder`,
          after: { count: fresh.length, fileIds: listing.photos.map((photo) => photo.id) },
        },
      });
      logged++;
    } catch (error) {
      console.error("photos.added not logged for", hangout.id, error);
      await unclaim(hangout.id, "photos-added", key);
    }
  }
  return logged;
}
