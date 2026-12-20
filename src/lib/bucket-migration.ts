import type { BucketStatus, HangoutStatus } from "@prisma/client";
import type { TimedStop } from "@/lib/itinerary";
import { hangoutEnd } from "@/lib/lifecycle";

// Decides what the flow-redesign migration does with the old HangoutIdea rows and with hangouts that
// have no bucket-list item. Pure: scripts/link-hangouts-to-items.ts reads the rows, calls this,
// prints every decision, and writes only with --apply.

export interface IdeaRow {
  id: string;
  title: string;
  details: string | null;
  proposerDiscordId: string;
  proposerName: string;
  hangoutId: string | null;
}

export interface HangoutRow {
  id: string;
  title: string;
  status: HangoutStatus;
  startSlot: string | null;
  stops: TimedStop[];
  hasItem: boolean;
}

export interface Decision {
  kind: "idea-item" | "hangout-item" | "skip";
  title: string;
  notes: string | null;
  status: BucketStatus;
  doneAt: Date | null;
  /** The user matched to the idea's Discord id; null when nobody matches or there is no idea. */
  suggestedById: string | null;
  hangoutId: string | null;
  reason: string;
}

/** Which item status a hangout still without an item should get, and when it finished. */
export function itemStateForHangout(hangout: HangoutRow, now: Date) {
  if (hangout.status === "CANCELLED") return { status: "TODO" as const, doneAt: null };
  if (hangout.status === "SCHEDULED" && hangout.startSlot) {
    const end = hangoutEnd(hangout.startSlot, hangout.stops);
    if (now >= end) return { status: "DONE" as const, doneAt: end };
  }
  return { status: "IN_PLAN" as const, doneAt: null };
}

export function planItemMigration(input: {
  ideas: IdeaRow[];
  hangouts: HangoutRow[];
  /** Discord id to user id, for the suggester. */
  usersByDiscordId: Map<string, string>;
  existingTitles: Set<string>;
  now: Date;
}): Decision[] {
  const { ideas, hangouts, usersByDiscordId, existingTitles, now } = input;
  const ideaByHangout = new Map(ideas.filter((i) => i.hangoutId).map((i) => [i.hangoutId!, i]));
  const decisions: Decision[] = [];
  const suggester = (idea: IdeaRow | undefined) =>
    (idea && usersByDiscordId.get(idea.proposerDiscordId)) || null;

  for (const idea of ideas.filter((i) => !i.hangoutId)) {
    const skip = existingTitles.has(idea.title.trim().toLowerCase());
    decisions.push({
      kind: skip ? "skip" : "idea-item",
      title: idea.title,
      notes: idea.details,
      status: "TODO",
      doneAt: null,
      suggestedById: suggester(idea),
      hangoutId: null,
      reason: skip
        ? "an item with this title already exists (already migrated?)"
        : `idea by ${idea.proposerName}, no hangout`,
    });
  }

  for (const hangout of hangouts.filter((h) => !h.hasItem)) {
    const idea = ideaByHangout.get(hangout.id);
    const state = itemStateForHangout(hangout, now);
    decisions.push({
      kind: "hangout-item",
      title: idea?.title ?? hangout.title,
      notes: idea?.details ?? null,
      ...state,
      suggestedById: suggester(idea),
      hangoutId: hangout.id,
      reason: `${hangout.status.toLowerCase()} hangout "${hangout.title}"${
        idea ? ` from the idea by ${idea.proposerName}` : ""
      } becomes ${state.status}`,
    });
  }
  return decisions;
}
