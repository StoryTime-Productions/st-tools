import type { BucketSeason } from "@prisma/client";
import { normalizeNotes, normalizeTitle, seasonOfDay } from "./bucket-list-core";

export interface EventFolder {
  title: string;
  place: string | null;
  /** Noon UTC on the day named in the folder, or null when the name carries no date. */
  date: Date | null;
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

// "2026-03-08 Dinner @ Jack Astor's Dorval" (the standard) and the older
// "Dinner @ Jack Astor's Dorval - 8th of March 2026".
const ISO_NAME = /^(\d{4})-(\d{2})-(\d{2})\s+(.+?)(?:\s+@\s+(.+))?$/;
const LONG_NAME =
  /^(.*?)(?:\s+@\s+(.*?))?\s+-\s+(\d{1,2})(?:st|nd|rd|th)?\s+of\s+([A-Za-z]+)\s+(\d{4})$/;

function readName(name: string) {
  const iso = ISO_NAME.exec(name);
  if (iso) {
    const [, year, month, day, title, place] = iso;
    return { title, place, year: Number(year), month: Number(month) - 1, day: Number(day) };
  }
  const long = LONG_NAME.exec(name);
  if (!long) return null;
  const [, title, place, day, month, year] = long;
  return {
    title,
    place,
    year: Number(year),
    month: MONTHS.indexOf(month.toLowerCase()),
    day: Number(day),
  };
}

/** Reads the title, place and date out of an album name; a name in any other shape is the title as is. */
export function parseEventFolder(name: string): EventFolder {
  const plain = { title: normalizeTitle(name), place: null, date: null };
  const read = readName(name.trim());
  if (!read || read.month < 0) return plain;

  const date = new Date(Date.UTC(read.year, read.month, read.day, 12));
  // Date.UTC rolls 31 February over to March; a rolled date is not the one the name gave.
  if (date.getUTCMonth() !== read.month || date.getUTCDate() !== read.day) return plain;
  return { title: normalizeTitle(read.title), place: read.place?.trim() || null, date };
}

export interface EventDescription {
  people: string[];
  note: string | null;
}

/**
 * Reads a folder's description.txt: a "With: A, B" line and a "Notes: ..." line, in any order.
 * Anything else, including the template's own help lines, is ignored.
 */
export function parseDescription(text: string | null | undefined): EventDescription {
  const field = (name: string) =>
    new RegExp(`^\s*${name}:[ \t]*(.*)$`, "im").exec(text ?? "")?.[1].trim() ?? "";
  const people = field("with")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return { people, note: field("notes") || null };
}

/** Meteorological seasons; December counts toward the winter of its own year. */
export function seasonOf(date: Date): { season: BucketSeason; seasonYear: number } {
  return seasonOfDay(date.toISOString().slice(0, 10));
}

/** The notes a backfilled item gets: where it was, who was there and a line about the day, when known. */
export function backfillNotes(
  place: string | null,
  people: string[],
  note: string | null = null
): string | null {
  const lines = [
    place ? `Where: ${place}` : "",
    people.length ? `With: ${people.join(", ")}` : "",
    note ?? "",
  ];
  return normalizeNotes(lines.filter(Boolean).join("\n"));
}

export interface PersonMatch {
  name: string;
  /** The member this name is, or null when it becomes a guest. */
  userId: string | null;
  userName: string | null;
  /** More than one member has this name, so nobody is picked and the name stays a guest. */
  ambiguous: boolean;
  /** Set when an `--alias` chose the member, not the display name. */
  viaAlias?: boolean;
}

const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Reads `--alias` values (`"Name=member email"`) into a map from the name as written in a
 * description to the member's email: for people whose display name on the site is a handle.
 */
export function parseAliases(values: string[]) {
  const aliases = new Map<string, string>();
  for (const value of values) {
    const at = value.indexOf("=");
    const name = at > 0 ? value.slice(0, at) : "";
    const email =
      at > 0
        ? value
            .slice(at + 1)
            .trim()
            .toLowerCase()
        : "";
    if (!name.trim() || !email.includes("@")) {
      throw new Error(`--alias needs "Name=member email", got "${value}"`);
    }
    aliases.set(nameKey(name), email);
  }
  return aliases;
}

/**
 * Matches names from a description to members by display name: case-insensitive, otherwise exact,
 * and never a guess. A name that fits two members, or none, stays a guest. An alias (name to member
 * email) is an explicit instruction and wins over the display name.
 */
export function matchPeople(
  names: string[],
  users: { id: string; name: string | null; email?: string }[],
  aliases: Map<string, string> = new Map()
): PersonMatch[] {
  return names.map((name) => {
    const aliasEmail = aliases.get(nameKey(name));
    const aliased = aliasEmail
      ? users.find((user) => user.email?.toLowerCase() === aliasEmail)
      : undefined;
    if (aliased) {
      return {
        name,
        userId: aliased.id,
        userName: aliased.name ?? aliased.email ?? null,
        ambiguous: false,
        viaAlias: true,
      };
    }
    const hits = users.filter((user) => user.name !== null && sameName(user.name, name));
    const [only] = hits;
    return hits.length === 1
      ? { name, userId: only.id, userName: only.name, ambiguous: false }
      : { name, userId: null, userName: null, ambiguous: hits.length > 1 };
  });
}

/** The slot a backfilled event gets: its date at noon, Toronto time. */
export function backfillSlot(date: Date) {
  return `${date.toLocaleDateString("en-CA", { timeZone: "America/Toronto" })}T12:00`;
}
