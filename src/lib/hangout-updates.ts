import { actingAs } from "@/lib/api-actor";
import { torontoToUtc } from "@/lib/calendar";
import { postToChannel } from "@/lib/discord";
import { cancelMessage, lockInMessage, type ChangeArea, truncate } from "@/lib/discord-messages";
import { siteUrl } from "@/lib/hangout-discord";
import { logBotPost } from "@/lib/hangout-events";
import { hasEnded } from "@/lib/hangouts";
import { prisma } from "@/lib/prisma";

const LINE_PART_MAX = 80;

/** Fixing up a finished event through a token is not news: nothing goes to its thread. */
const quiet = async (hangoutId: string) => Boolean(actingAs()) && (await hasEnded(hangoutId));

export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Queues one before -> after line for the 5-minute M3 digest. Best effort: never fails the action. */
export async function queueUpdate(
  hangoutId: string,
  area: ChangeArea,
  before: string,
  after: string
) {
  try {
    if (await quiet(hangoutId)) return;
    await prisma.hangoutPendingUpdate.create({
      data: {
        hangoutId,
        area,
        before: truncate(before, LINE_PART_MAX),
        after: truncate(after, LINE_PART_MAX),
      },
    });
  } catch (error) {
    console.error("Hangout update queue failed", error);
  }
}

async function threadOf(hangoutId: string) {
  const hangout = await prisma.hangout.findUnique({
    where: { id: hangoutId },
    select: {
      title: true,
      coverImageUrl: true,
      startSlot: true,
      discordThreadId: true,
      attendees: { select: { status: true } },
    },
  });
  return hangout?.discordThreadId ? hangout : null;
}

/** M3: the grey "Cancelled" embed goes out immediately (no debounce). Best effort. */
export async function announceCancel(hangoutId: string) {
  try {
    if (await quiet(hangoutId)) return;
    const hangout = await threadOf(hangoutId);
    if (!hangout?.discordThreadId) return;
    const sent = await postToChannel(
      hangout.discordThreadId,
      cancelMessage({ hangoutTitle: hangout.title })
    );
    if (sent) {
      await logBotPost(
        hangoutId,
        "STBot announced the cancellation",
        hangout.discordThreadId,
        sent
      );
    }
  } catch (error) {
    console.error("Hangout cancel post failed", error);
  }
}

/** M3: the "Locked in" embed (When, Going, Maybe, cover) goes out immediately. Best effort. */
export async function announceLockIn(hangoutId: string) {
  try {
    if (await quiet(hangoutId)) return;
    const hangout = await threadOf(hangoutId);
    if (!hangout?.discordThreadId || !hangout.startSlot) return;
    const startsAt = torontoToUtc(
      hangout.startSlot.slice(0, 10),
      Number(hangout.startSlot.slice(11, 13)) * 60 + Number(hangout.startSlot.slice(14, 16))
    );
    const count = (status: string) => hangout.attendees.filter((a) => a.status === status).length;
    const sent = await postToChannel(
      hangout.discordThreadId,
      lockInMessage({
        hangoutTitle: hangout.title,
        url: `${await siteUrl()}/hub/hangouts/${hangoutId}`,
        startsAt,
        coverUrl: hangout.coverImageUrl,
        going: count("GOING"),
        maybe: count("MAYBE"),
      })
    );
    if (sent) {
      await logBotPost(
        hangoutId,
        "STBot announced the locked-in time",
        hangout.discordThreadId,
        sent
      );
    }
  } catch (error) {
    console.error("Hangout lock-in post failed", error);
  }
}
