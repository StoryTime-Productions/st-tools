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

// "Dinner @ Jack Astor's Dorval - 8th of March 2026"
const EVENT_NAME =
  /^(.*?)(?:\s+@\s+(.*?))?\s+-\s+(\d{1,2})(?:st|nd|rd|th)?\s+of\s+([A-Za-z]+)\s+(\d{4})$/;

/** Reads the title, place and date out of an album name; a name in any other shape is the title as is. */
export function parseEventFolder(name: string): EventFolder {
  const match = EVENT_NAME.exec(name.trim());
  const month = match ? MONTHS.indexOf(match[4].toLowerCase()) : -1;
  if (!match || month === -1) return { title: normalizeTitle(name), place: null, date: null };

  const [, title, place, day, , year] = match;
  const date = new Date(Date.UTC(Number(year), month, Number(day), 12));
  // Date.UTC rolls 31 February over to March; a rolled date is not the one the name gave.
  if (date.getUTCMonth() !== month || date.getUTCDate() !== Number(day)) {
    return { title: normalizeTitle(name), place: null, date: null };
  }
  return { title: normalizeTitle(title), place: place?.trim() || null, date };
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
