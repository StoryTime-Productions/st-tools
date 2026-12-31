import type { HangoutEventKind } from "@/lib/hangout-events";

// Pure helpers behind the timeline modal: which family an entry belongs to, how its before/after
// JSON reads as lines, and the Discord jump link. No database, so the tests stay small.

export type TimelineFamily =
  | "Availability"
  | "Attendance"
  | "Plan"
  | "Rides"
  | "Costs"
  | "Discord"
  | "Hangout";

export const TIMELINE_FAMILIES: TimelineFamily[] = [
  "Availability",
  "Attendance",
  "Plan",
  "Rides",
  "Costs",
  "Discord",
  "Hangout",
];

export function timelineFamily(kind: string): TimelineFamily {
  const group = kind.split(".")[0];
  switch (group) {
    case "availability":
      return "Availability";
    case "attendance":
      return "Attendance";
    case "plan":
      return "Plan";
    case "rides":
      return "Rides";
    case "costs":
      return "Costs";
    case "discord":
      return "Discord";
    default:
      return "Hangout";
  }
}

export interface TimelineActor {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface TimelineEntryView {
  id: string;
  at: string;
  kind: HangoutEventKind | string;
  family: TimelineFamily;
  summary: string;
  /** Null for the bot and system jobs. */
  actor: TimelineActor | null;
  /** The bot's own post in Discord, when this entry has one. */
  discordUrl: string | null;
  detail: { before: string[]; after: string[] } | null;
}

const HIDDEN_KEYS = new Set(["discord", "riderId", "bucketItemId", "driveFolderId"]);
const MAX_LINES = 20;

const label = (key: string) => {
  const spaced = key.replace(/Cents$/, "").replace(/([A-Z])/g, " $1");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
};

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function valueText(key: string, value: unknown) {
  if (typeof value === "number" && key.endsWith("Cents")) return money(value);
  if (Array.isArray(value)) return value.join(", ");
  const text = String(value);
  return ["type", "mode", "direction"].includes(key)
    ? text.charAt(0) + text.slice(1).toLowerCase()
    : text;
}

/** A before/after JSON value as readable lines; empty when it holds nothing worth showing. */
export function detailLines(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value))
    return value.slice(0, MAX_LINES).map((item) => readableSlots(String(item)));
  if (typeof value !== "object") return [String(value)];
  return Object.entries(value as Record<string, unknown>)
    .filter(([key, item]) => !HIDDEN_KEYS.has(key) && item !== null && item !== undefined)
    .slice(0, MAX_LINES)
    .map(([key, item]) => `${label(key)}: ${readableSlots(valueText(key, item))}`);
}

/** Before and after side by side, or null when neither side has anything to show. */
export function entryDetail(before: unknown, after: unknown) {
  const detail = { before: detailLines(before), after: detailLines(after) };
  return detail.before.length === 0 && detail.after.length === 0 ? null : detail;
}

/** The `discord` reference an entry carries when the bot posted a message for it. */
export function discordPostOf(after: unknown) {
  if (!after || typeof after !== "object") return null;
  const post = (after as { discord?: { channelId?: unknown; messageId?: unknown } }).discord;
  return typeof post?.channelId === "string" && typeof post.messageId === "string"
    ? { channelId: post.channelId, messageId: post.messageId }
    : null;
}

const ISO_SLOT = /(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/g;
const SLOT_FORMAT = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

/** Rewrites slot stamps such as 2026-12-12T18:00 (Toronto wall time) as "Sat, Dec 12, 6:00 p.m.". */
export function readableSlots(text: string) {
  return text.replace(ISO_SLOT, (_, y, mo, d, h, mi) =>
    SLOT_FORMAT.format(new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi)))
  );
}
