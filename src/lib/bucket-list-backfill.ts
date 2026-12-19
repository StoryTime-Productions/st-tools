import type { BucketSeason } from "@prisma/client";
import { normalizeNotes, normalizeTitle } from "./bucket-list-core";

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

/** The names on a "With: A, B" line of a folder's Drive description; none when there is no such line. */
export function parsePeople(description: string | null | undefined): string[] {
  const line = /^\s*with:\s*(.+)$/im.exec(description ?? "");
  return line
    ? line[1]
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)
    : [];
}

/** Meteorological seasons; December counts toward the winter of its own year. */
export function seasonOf(date: Date): { season: BucketSeason; seasonYear: number } {
  const month = date.getUTCMonth();
  const season: BucketSeason =
    month >= 2 && month <= 4
      ? "SPRING"
      : month >= 5 && month <= 7
        ? "SUMMER"
        : month >= 8 && month <= 10
          ? "FALL"
          : "WINTER";
  return { season, seasonYear: date.getUTCFullYear() };
}

/** The notes a backfilled item gets: where it was, and who was there when known. */
export function backfillNotes(place: string | null, people: string[]): string | null {
  const lines = [place ? `Where: ${place}` : "", people.length ? `With: ${people.join(", ")}` : ""];
  return normalizeNotes(lines.filter(Boolean).join("\n"));
}
