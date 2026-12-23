import { NextResponse } from "next/server";
import { rejectUnlessBot } from "@/lib/bot-auth";
import { flushUpdates, sendNudges, sendPaymentReminders } from "@/lib/bot-tick";
import { siteUrl } from "@/lib/hangout-discord";
import {
  announcePhotoFolders,
  ensureEventFolders,
  finishDueHangouts,
  pollNewPhotos,
  remindMissedDeadlines,
  syncDoneSeasons,
} from "@/lib/hangout-done";

export const dynamic = "force-dynamic";

/**
 * Called by STBot every minute (A4): availability nudges, debounced updates, payment reminders,
 * missed-deadline reminders, ended hangouts to Done with their photo folder, and the midnight
 * photo-folder announcement, new photos in Done events' folders, a folder for any Done event
 * without one, and each Done item's season from its date.
 */
export async function POST(request: Request) {
  const denied = rejectUnlessBot(request);
  if (denied) return denied;

  const origin = await siteUrl();
  const nudges = await sendNudges(origin);
  const updates = await flushUpdates(origin);
  const reminders = await sendPaymentReminders(origin);
  const missedDeadlines = await remindMissedDeadlines(origin);
  const finished = await finishDueHangouts();
  const folders = await ensureEventFolders();
  const seasons = await syncDoneSeasons();
  const photoFolders = await announcePhotoFolders();
  const newPhotos = await pollNewPhotos();
  return NextResponse.json({
    ok: true,
    nudges,
    updates,
    reminders,
    missedDeadlines,
    finished,
    folders,
    seasons,
    photoFolders,
    newPhotos,
  });
}
