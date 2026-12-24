import { headers } from "next/headers";
import { editMessage, renameThread, startThread } from "@/lib/discord";
import { announcementMessage, pastMessage, truncate } from "@/lib/discord-messages";
import { logBotPost } from "@/lib/hangout-events";
import { prisma } from "@/lib/prisma";

const THREAD_NAME_MAX = 100;

/** Absolute site address: Discord rejects relative link buttons, so never return "". */
export async function siteUrl() {
  const headerStore = await headers();
  const origin = headerStore.get("origin");
  if (origin) return origin;

  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");

  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  if (host) {
    const local = host.startsWith("localhost") || host.startsWith("127.0.0.1");
    return `${headerStore.get("x-forwarded-proto") ?? (local ? "http" : "https")}://${host}`;
  }

  return process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000";
}

async function hangoutUrl(hangoutId: string) {
  return `${await siteUrl()}/hub/hangouts/${hangoutId}`;
}

const ANNOUNCE_SELECT = {
  title: true,
  status: true,
  description: true,
  coverImageUrl: true,
  discordThreadUrl: true,
  discordThreadId: true,
  discordMessageId: true,
  availabilityDates: true,
  availabilityDeadline: true,
  startSlot: true,
  idea: { select: { proposerName: true } },
} as const;

type AnnounceRow = {
  title: string;
  status: string;
  description: string | null;
  coverImageUrl: string | null;
  availabilityDates: string[];
  availabilityDeadline: Date | null;
  startSlot: string | null;
  idea: { proposerName: string } | null;
};

function announcementFor(
  hangoutId: string,
  hangout: AnnounceRow,
  url: string,
  counts: { going: number; maybe: number } = { going: 0, maybe: 0 }
) {
  const scheduled = hangout.status === "SCHEDULED" && Boolean(hangout.startSlot);
  return announcementMessage({
    hangoutId,
    title: hangout.title,
    description: hangout.description,
    url,
    availabilityUrl: url,
    proposedBy: hangout.idea?.proposerName,
    deadline: hangout.availabilityDeadline,
    dates: hangout.availabilityDates,
    coverUrl: hangout.coverImageUrl,
    scheduled,
    ...(scheduled ? counts : {}),
  });
}

/** "<title>" before a start time is locked, "<title> · Oct 3" after (M1). */
export function threadName(title: string, startSlot: string | null) {
  if (!startSlot) return truncate(title, THREAD_NAME_MAX);
  const day = new Date(`${startSlot.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const suffix = ` · ${day}`;
  return `${truncate(title, THREAD_NAME_MAX - suffix.length)}${suffix}`;
}

/**
 * Gives a hangout that was never announced its own thread, with a plain opener: no RSVP buttons,
 * since it may be long over. Does nothing when it already has one. Returns whether it has one now.
 */
export async function openPastThread(hangoutId: string) {
  try {
    const channelId = process.env.DISCORD_HANGOUTS_CHANNEL_ID;
    if (!channelId) return false;
    const hangout = await prisma.hangout.findUnique({
      where: { id: hangoutId },
      select: ANNOUNCE_SELECT,
    });
    if (!hangout) return false;
    if (hangout.discordThreadId || hangout.discordThreadUrl) return true;

    const started = await startThread(
      channelId,
      threadName(hangout.title, hangout.startSlot),
      pastMessage({
        title: hangout.title,
        description: hangout.description,
        url: await hangoutUrl(hangoutId),
        day: hangout.startSlot?.slice(0, 10) ?? null,
      })
    );
    if (!started) return false;

    const guildId = process.env.DISCORD_GUILD_ID;
    await logBotPost(
      hangoutId,
      "STBot opened a thread for the hangout",
      channelId,
      started.messageId
    );
    // no discordMessageId: the opener must never be re-rendered as an RSVP announcement
    await prisma.hangout.update({
      where: { id: hangoutId },
      data: {
        discordThreadId: started.threadId,
        ...(guildId
          ? { discordThreadUrl: `https://discord.com/channels/${guildId}/${started.threadId}` }
          : {}),
      },
    });
    return true;
  } catch (error) {
    console.error("Hangout thread failed", error);
    return false;
  }
}

/**
 * Posts the M1 announcement as a thread opener and stores the ids. Best effort: any failure is
 * logged and swallowed. Skipped when no channel is configured or the hangout already has a thread
 * (admin pasted one, or it was announced before).
 */
export async function announceHangout(hangoutId: string) {
  try {
    const channelId = process.env.DISCORD_HANGOUTS_CHANNEL_ID;
    if (!channelId) return;

    const hangout = await prisma.hangout.findUnique({
      where: { id: hangoutId },
      select: ANNOUNCE_SELECT,
    });
    if (!hangout || hangout.discordThreadId || hangout.discordThreadUrl) return;

    const url = await hangoutUrl(hangoutId);
    const started = await startThread(
      channelId,
      threadName(hangout.title, hangout.startSlot),
      announcementFor(hangoutId, hangout, url)
    );
    if (!started) return;

    const guildId = process.env.DISCORD_GUILD_ID;
    await logBotPost(
      hangoutId,
      "STBot announced the hangout in Discord",
      channelId,
      started.messageId
    );
    await prisma.hangout.update({
      where: { id: hangoutId },
      data: {
        discordThreadId: started.threadId,
        discordMessageId: started.messageId,
        ...(guildId
          ? { discordThreadUrl: `https://discord.com/channels/${guildId}/${started.threadId}` }
          : {}),
      },
    });
  } catch (error) {
    console.error("Hangout announcement failed", error);
  }
}

/**
 * Re-renders the M1 opener in place with the live Going / Maybe counts. Best effort; returns
 * whether Discord accepted the edit (false when never announced or no channel configured).
 */
export async function refreshAnnouncement(hangoutId: string) {
  try {
    const channelId = process.env.DISCORD_HANGOUTS_CHANNEL_ID;
    if (!channelId) return false;
    const hangout = await prisma.hangout.findUnique({
      where: { id: hangoutId },
      select: ANNOUNCE_SELECT,
    });
    if (!hangout?.discordMessageId) return false;

    const [going, maybe] = await Promise.all([
      prisma.hangoutAttendee.count({ where: { hangoutId, status: "GOING" } }),
      prisma.hangoutAttendee.count({ where: { hangoutId, status: "MAYBE" } }),
    ]);
    return await editMessage(
      channelId,
      hangout.discordMessageId,
      announcementFor(hangoutId, hangout, await hangoutUrl(hangoutId), { going, maybe })
    );
  } catch (error) {
    console.error("Hangout announcement refresh failed", error);
    return false;
  }
}

/** Renames the hangout's thread once a start time is locked in. Best effort. */
export async function renameHangoutThread(hangoutId: string) {
  try {
    const hangout = await prisma.hangout.findUnique({
      where: { id: hangoutId },
      select: { title: true, startSlot: true, discordThreadId: true },
    });
    if (!hangout?.discordThreadId) return;
    await renameThread(hangout.discordThreadId, threadName(hangout.title, hangout.startSlot));
  } catch (error) {
    console.error("Hangout thread rename failed", error);
  }
}
