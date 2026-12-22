import type { Prisma } from "@prisma/client";
import { actingAs } from "@/lib/api-actor";
import { prisma } from "@/lib/prisma";

// The append-only timeline of a hangout. Every hangout server action writes one entry through
// logHangoutEvent; tests/lib/hangout-events-coverage.test.ts fails when an action does not.
// Logging never fails the action it belongs to: an error is printed and swallowed.

export const HANGOUT_EVENT_KINDS = [
  "origin.created",
  "origin.promoted",
  "details.edited",
  "cover.changed",
  "availability.window",
  "availability.saved",
  "availability.reminder",
  "attendance.changed",
  "plan.locked",
  "plan.reopened",
  "plan.stop-added",
  "plan.stop-edited",
  "plan.stop-removed",
  "plan.stop-moved",
  "rides.car-added",
  "rides.car-edited",
  "rides.car-removed",
  "rides.assigned",
  "rides.unassigned",
  "rides.transit",
  "rides.recomputed",
  "costs.added",
  "costs.edited",
  "costs.removed",
  "lifecycle.cancelled",
  "lifecycle.done",
  "lifecycle.folder",
  "discord.posted",
  "photos.added",
  "import.album",
  "import.api",
] as const;

export type HangoutEventKind = (typeof HANGOUT_EVENT_KINDS)[number];

export interface HangoutEventInput {
  hangoutId: string;
  /** Null for the bot and system jobs; shown as "Someone" in the summary. */
  actorId: string | null;
  kind: HangoutEventKind;
  /** One line for the timeline; "{actor}" is replaced with the actor's name. */
  summary: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

/** Updates to the same person's availability within this window collapse into one entry. */
export const AVAILABILITY_MERGE_MS = 30 * 60 * 1000;

export const personName = (user: { name: string | null; email: string }) =>
  user.name ?? user.email.split("@")[0];

async function actorLabel(actorId: string | null) {
  if (!actorId) return "Someone";
  const user = await prisma.user.findUnique({
    where: { id: actorId },
    select: { name: true, email: true },
  });
  return user ? personName(user) : "Someone";
}

export async function logHangoutEvent(input: HangoutEventInput) {
  try {
    const via = actingAs()?.via;
    const said = input.summary.replaceAll("{actor}", await actorLabel(input.actorId));
    const summary = via ? `${said} (via ${via})` : said;
    await prisma.hangoutEvent.create({
      data: {
        hangoutId: input.hangoutId,
        actorId: input.actorId,
        kind: input.kind,
        summary,
        before: input.before,
        after: input.after,
      },
    });
  } catch (error) {
    console.error("hangout event not logged", input.kind, error);
  }
}

/** Where a bot post lives, kept in an entry's `after` so the timeline can link to it. */
export interface DiscordPostRef {
  channelId: string;
  messageId: string;
}

/** The jump link to a message; null without the guild id. */
export function discordMessageUrl(post: DiscordPostRef, guildId = process.env.DISCORD_GUILD_ID) {
  return guildId
    ? `https://discord.com/channels/${guildId}/${post.channelId}/${post.messageId}`
    : null;
}

/** One timeline entry for a message the bot posted, so it can be opened in Discord. */
export async function logBotPost(
  hangoutId: string,
  summary: string,
  channelId: string,
  messageId: string
) {
  await logHangoutEvent({
    hangoutId,
    actorId: null,
    kind: "discord.posted",
    summary,
    after: { discord: { channelId, messageId } },
  });
}

function availabilitySummary(before: string[], after: string[]) {
  const days = new Set(after.map((slot) => slot.slice(0, 10))).size;
  const verb = before.length === 0 ? "set" : after.length === 0 ? "cleared" : "changed";
  if (after.length === 0) return `{actor} ${verb} their availability`;
  return `{actor} ${verb} availability: ${days} ${days === 1 ? "day" : "days"}, ${after.length} ${
    after.length === 1 ? "slot" : "slots"
  }`;
}

/**
 * One entry per save, but a later save by the same person within AVAILABILITY_MERGE_MS updates that
 * entry instead (keeping its first "before"), so dragging the grid does not flood the timeline.
 */
export async function logAvailabilitySave(input: {
  hangoutId: string;
  actorId: string;
  before: string[];
  after: string[];
  now?: Date;
}) {
  const { hangoutId, actorId, before, after, now = new Date() } = input;
  try {
    const recent = await prisma.hangoutEvent.findFirst({
      where: {
        hangoutId,
        actorId,
        kind: "availability.saved",
        at: { gte: new Date(now.getTime() - AVAILABILITY_MERGE_MS) },
      },
      orderBy: { at: "desc" },
      select: { id: true, before: true },
    });
    if (!recent) {
      return await logHangoutEvent({
        hangoutId,
        actorId,
        kind: "availability.saved",
        summary: availabilitySummary(before, after),
        before: { slots: before },
        after: { slots: after },
      });
    }
    const first = (recent.before as { slots?: string[] } | null)?.slots ?? before;
    await prisma.hangoutEvent.update({
      where: { id: recent.id },
      data: {
        summary: availabilitySummary(first, after).replaceAll("{actor}", await actorLabel(actorId)),
        after: { slots: after },
        at: now,
      },
    });
  } catch (error) {
    console.error("availability event not logged", error);
  }
}
