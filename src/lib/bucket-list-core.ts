// Pure bucket-list rules and wording. No database access, so client components can import it.

export type BucketStatus = "TODO" | "IN_PLAN" | "DONE";
export type BucketSeason = "SPRING" | "SUMMER" | "FALL" | "WINTER";

export const MAX_BUCKET_TITLE = 80;
export const MAX_BUCKET_NOTES = 1000;
export const MIN_SEASON_YEAR = 2020;
export const MAX_SEASON_YEAR = 2100;

/** Column order on the list page. */
export const BUCKET_STATUSES: readonly BucketStatus[] = ["TODO", "IN_PLAN", "DONE"];
const SEASONS: readonly BucketSeason[] = ["SPRING", "SUMMER", "FALL", "WINTER"];
const STATUS_LABELS: Record<BucketStatus, string> = {
  TODO: "To do",
  IN_PLAN: "In plan",
  DONE: "Done",
};
const SEASON_LABELS: Record<BucketSeason, string> = {
  SPRING: "Spring",
  SUMMER: "Summer",
  FALL: "Fall",
  WINTER: "Winter",
};

export interface BucketPerson {
  /** The member's id (for the admin editor); null for a guest. */
  id: string | null;
  name: string;
  avatarUrl: string | null;
  /** Has a profile; everyone else on the event is a guest. */
  member: boolean;
  /** How they got there and back, in words (a past event); null when nobody wrote it. */
  note: string | null;
}

/** One stop of the item's hangout for the modal's read-only summary: when (as text) and for how long. */
export interface BucketStop {
  title: string;
  /** e.g. `12:00 PM`; null when nothing pins the clock. */
  when: string | null;
  durationMinutes: number;
}

/** Where an item's hangout stands, and what the person looking still has to do about it. */
export interface HangoutState {
  phase: "COLLECTING" | "SCHEDULED" | "SETTLING_UP" | "DONE";
  unpaid: number;
  toConfirm: number;
  /** ISO instant answers are due by; null without one. */
  deadline: string | null;
  deadlinePassed: boolean;
  /** Still collecting, not past the deadline, and the viewer has not answered. */
  needsAvailability: boolean;
  /** What the viewer still has to pay. */
  owedCents: number;
}

export interface BucketItemView {
  id: string;
  title: string;
  notes: string | null;
  status: BucketStatus;
  season: BucketSeason | null;
  seasonYear: number | null;
  suggestedById: string | null;
  suggestedByName: string | null;
  hangoutId: string | null;
  hangoutTitle: string | null;
  /** The linked hangout's last stop has finished, so the item can be offered as "Mark as done?". */
  hangoutEnded: boolean;
  driveFolderId: string | null;
  /** The Drive photo pinned as the cover; null means the first photo by file name. */
  coverFileId: string | null;
  /** How many photos the Drive folder holds; null until the page looks (and for items with no folder). */
  photoCount: number | null;
  /** The first photo by file name, the cover when none is pinned. */
  firstPhotoId: string | null;
  /** Where it happened: the hangout's first stop that is not a commute, else the notes' "Where:" line. */
  place: string | null;
  /** The one-sentence description shown on the Done card; null when there is none. */
  description: string | null;
  /** Who was there: members who were going, then guests. */
  people: BucketPerson[];
  doneAt: Date | null;
  createdAt: Date;
  tags: string[];
  /** Link to the Discord post an `/idea` item came from; null for items added in the app. */
  discordMessageUrl: string | null;
  /** The hangout's stops in order, commutes left out. */
  stops: BucketStop[];
  /** The hangout's cover image (its logo); null when it has none or the item has no hangout. */
  hangoutCoverUrl: string | null;
  /** The hangout's start (`YYYY-MM-DDTHH:mm`); null without a date or a hangout. */
  hangoutSlot: string | null;
  /** The hangout's start clock time ("HH:mm"), for the event editor; null without a date. */
  eventStart: string | null;
  /** How long its main (first non-commute) stop lasts, in minutes; null without one. */
  eventMinutes: number | null;
  /** Null without a hangout. */
  hangoutState?: HangoutState | null;
}

const NOTE_META_LINE = /^\s*(where|with):/i;

/** The prose of an item's notes, without the backfill's "Where:" and "With:" lines. */
export function noteProse(notes: string | null) {
  const prose = (notes ?? "")
    .split("\n")
    .filter((line) => !NOTE_META_LINE.test(line))
    .join("\n")
    .trim();
  return prose || null;
}

/** The place from a backfilled note's "Where:" line. */
export function noteWhere(notes: string | null) {
  return /^\s*where:[ \t]*(.+)$/im.exec(notes ?? "")?.[1].trim() || null;
}

export interface BucketInput {
  title: string;
  notes: string | null;
  season: BucketSeason | null;
  seasonYear: number | null;
}

export type BucketInputResult = { ok: true; value: BucketInput } | { ok: false; error: string };

export function statusLabel(status: BucketStatus) {
  return STATUS_LABELS[status];
}

/**
 * The meteorological season of a calendar day (`YYYY-MM-DD`): Mar-May spring, Jun-Aug summer,
 * Sep-Nov fall, Dec-Feb winter. The year is the calendar year of the day, so December 2026 and
 * January 2027 are "Winter 2026" and "Winter 2027".
 */
export function seasonOfDay(day: string): { season: BucketSeason; seasonYear: number } {
  const month = Number(day.slice(5, 7));
  const season: BucketSeason =
    month >= 3 && month <= 5
      ? "SPRING"
      : month >= 6 && month <= 8
        ? "SUMMER"
        : month >= 9 && month <= 11
          ? "FALL"
          : "WINTER";
  return { season, seasonYear: Number(day.slice(0, 4)) };
}

/** The day a Done item happened: its hangout's start day, else the Toronto day it was marked done. */
export function doneDay(startSlot: string | null, doneAt: Date | null): string | null {
  if (startSlot) return startSlot.slice(0, 10);
  return doneAt ? doneAt.toLocaleDateString("en-CA", { timeZone: "America/Toronto" }) : null;
}

/** "Summer 2027", "Summer" (no year), or null when no season is set. */
export function seasonLabel(season: BucketSeason | null, year: number | null) {
  if (!season) return null;
  return year ? `${SEASON_LABELS[season]} ${year}` : SEASON_LABELS[season];
}

/** "Sat, Dec 6" for a hangout's `YYYY-MM-DDTHH:mm` start, "No date yet" without one; tells same-titled options apart. */
export function slotDateLabel(startSlot: string | null) {
  if (!startSlot) return "No date yet";
  return new Date(`${startSlot.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-CA", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Adds "(1 of 2)" to options whose title and detail are both the same, so a picker never shows two identical rows. */
export function disambiguate<T extends { title: string; detail: string }>(options: T[]): T[] {
  const key = (option: T) => `${option.title}\u0000${option.detail}`;
  const totals = new Map<string, number>();
  for (const option of options) totals.set(key(option), (totals.get(key(option)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return options.map((option) => {
    const total = totals.get(key(option)) ?? 1;
    if (total === 1) return option;
    const n = (seen.get(key(option)) ?? 0) + 1;
    seen.set(key(option), n);
    return { ...option, detail: `${option.detail} (${n} of ${total})` };
  });
}

export function normalizeTitle(title: string) {
  return title.trim().replace(/\s+/g, " ").slice(0, MAX_BUCKET_TITLE);
}

export function normalizeNotes(notes: string | null | undefined) {
  const trimmed = (notes ?? "").trim().slice(0, MAX_BUCKET_NOTES);
  return trimmed === "" ? null : trimmed;
}

/** Tidies and checks what a member typed. A year without a season is refused, as is a year out of range. */
export function parseBucketInput(raw: {
  title: string;
  notes?: string | null;
  season?: string | null;
  seasonYear?: number | null;
}): BucketInputResult {
  const title = normalizeTitle(raw.title);
  if (title === "") return { ok: false, error: "Give it a title." };

  const season = raw.season ? (SEASONS.find((s) => s === raw.season) ?? null) : null;
  if (raw.season && !season) return { ok: false, error: "Pick a valid season." };

  const year = raw.seasonYear ?? null;
  if (year !== null) {
    if (!season) return { ok: false, error: "Pick a season to go with the year." };
    if (!Number.isInteger(year) || year < MIN_SEASON_YEAR || year > MAX_SEASON_YEAR) {
      return { ok: false, error: "Pick a valid year." };
    }
  }

  return {
    ok: true,
    value: { title, notes: normalizeNotes(raw.notes), season, seasonYear: year },
  };
}

interface Actor {
  id: string;
  role: "ADMIN" | "MEMBER";
}

/**
 * Any member can add an item; only the suggester or an admin edits or deletes one, and once an item
 * is Done only an admin does (its details are the record of the event).
 */
export function canManageItem(
  item: { suggestedById: string | null; status?: BucketStatus },
  actor: Actor
) {
  if (actor.role === "ADMIN") return true;
  if (item.status === "DONE") return false;
  return item.suggestedById !== null && item.suggestedById === actor.id;
}

/** The list page columns, newest first inside each. */
export function groupByStatus(items: BucketItemView[]): Record<BucketStatus, BucketItemView[]> {
  const grouped: Record<BucketStatus, BucketItemView[]> = { TODO: [], IN_PLAN: [], DONE: [] };
  for (const item of items) grouped[item.status].push(item);
  const byCreated = (a: BucketItemView, b: BucketItemView) =>
    b.createdAt.getTime() - a.createdAt.getTime();
  grouped.TODO.sort(byCreated);
  // soonest date first, then the ones still collecting by their deadline
  const planKey = (item: BucketItemView) =>
    item.hangoutSlot ? `0${item.hangoutSlot}` : `1${item.hangoutState?.deadline ?? "~"}`;
  grouped.IN_PLAN.sort((a, b) => planKey(a).localeCompare(planKey(b)) || byCreated(a, b));
  grouped.DONE.sort(
    (a, b) => (b.doneAt ?? b.createdAt).getTime() - (a.doneAt ?? a.createdAt).getTime()
  );
  return grouped;
}

/**
 * A column split under season headings: newest year first and Winter, Fall, Summer, Spring inside a
 * year, then seasons with no year, then "No season". Items keep the order they came in.
 * `keepOrder` leaves the groups in that order too: Done arrives sorted by event date, and a January
 * event is in that year's "Winter", which the season rank would put above its summer.
 */
export function groupBySeason(items: BucketItemView[], { keepOrder = false } = {}) {
  const groups = new Map<string, { label: string; rank: number; items: BucketItemView[] }>();
  for (const item of items) {
    const label = seasonLabel(item.season, item.seasonYear) ?? "No season";
    const rank = item.season ? (item.seasonYear ?? 0) * 10 + SEASONS.indexOf(item.season) : -1;
    const group = groups.get(label) ?? { label, rank, items: [] };
    group.items.push(item);
    groups.set(label, group);
  }
  const found = [...groups.values()];
  return keepOrder ? found : found.sort((a, b) => b.rank - a.rank);
}

/** "1 unpaid · 1 to confirm" while money is out; null once settled. */
export function unpaidLabel(state: HangoutState | null | undefined) {
  if (state?.phase !== "SETTLING_UP") return null;
  if (state.toConfirm === 0) return `${state.unpaid} unpaid`;
  return `${state.unpaid - state.toConfirm} unpaid · ${state.toConfirm} to confirm`;
}

/** The items waiting on the viewer: an answer or a payment. */
export function itemsNeedingYou(grouped: Record<BucketStatus, BucketItemView[]>) {
  return BUCKET_STATUSES.flatMap((status) => grouped[status]).filter(
    (item) => item.hangoutState?.needsAvailability || (item.hangoutState?.owedCents ?? 0) > 0
  );
}
