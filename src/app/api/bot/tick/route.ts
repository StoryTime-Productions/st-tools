import { NextResponse } from "next/server";
import { rejectUnlessBot } from "@/lib/bot-auth";
import { flushUpdates, sendNudges, sendPaymentReminders } from "@/lib/bot-tick";
import { siteUrl } from "@/lib/hangout-discord";
import {
  announcePhotoFolders,
  finishDueHangouts,
  pollNewPhotos,
  remindMissedDeadlines,
} from "@/lib/hangout-done";

export const dynamic = "force-dynamic";

/**
 * Called by STBot every minute (A4): availability nudges, debounced updates, payment reminders,
 * missed-deadline reminders, ended hangouts to Done with their photo folder, and the midnight
 * photo-folder announcement, and new photos in Done events' folders.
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
  const photoFolders = await announcePhotoFolders();
  const newPhotos = await pollNewPhotos();
  return NextResponse.json({
    ok: true,
    nudges,
    updates,
    reminders,
    missedDeadlines,
    finished,
    photoFolders,
    newPhotos,
  });
}
