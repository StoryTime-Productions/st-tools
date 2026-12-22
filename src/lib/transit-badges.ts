import { lineName } from "@/lib/transit-names";

/** The metro lines, by number: colour and the name riders say. */
export const METRO_LINES = {
  "1": { name: "Green", colour: "#008e4f", ink: "#ffffff" },
  "2": { name: "Orange", colour: "#f1822f", ink: "#ffffff" },
  "4": { name: "Yellow", colour: "#ffe600", ink: "#171717" },
  "5": { name: "Blue", colour: "#0075bf", ink: "#ffffff" },
} as const;

export type MetroNumber = keyof typeof METRO_LINES;

/** What one leg of a trip looks like on the card: a metro roundel, a bus pill, an Uber pill... */
export type LegBadge =
  | { kind: "metro"; line: MetroNumber }
  | { kind: "bus"; line: string }
  | { kind: "rem"; line: string }
  | { kind: "train"; line: string }
  | { kind: "uber" }
  | { kind: "walk" }
  | { kind: "other"; text: string };

type LegLike = { mode: string; agency?: string; line?: string };

/** Classifies a stored leg (OTP modes: SUBWAY, BUS, TRAM, RAIL, CAR, WALK) for display. */
export function legBadge(leg: LegLike): LegBadge {
  const line = leg.line?.trim() ?? "";
  if (leg.mode === "WALK") return { kind: "walk" };
  if (leg.mode === "CAR" && /uber/i.test(leg.agency ?? leg.line ?? "")) return { kind: "uber" };
  if (leg.mode === "SUBWAY" && line in METRO_LINES)
    return { kind: "metro", line: line as MetroNumber };
  if (leg.mode === "BUS" && line) return { kind: "bus", line };
  if (
    leg.mode === "TRAM" &&
    (/rem|r[ée]seau express/i.test(leg.agency ?? "") || /^[AR]\d/i.test(line))
  )
    return { kind: "rem", line: line || "REM" };
  if (leg.mode === "RAIL") return { kind: "train", line };
  return { kind: "other", text: lineName(leg) };
}

/** Plain words for screen readers and tooltips: "Orange line", "Bus 160", "Uber". */
export function badgeText(badge: LegBadge): string {
  switch (badge.kind) {
    case "metro":
      return `${METRO_LINES[badge.line].name} line`;
    case "bus":
      return `Bus ${badge.line}`;
    case "rem":
      return `REM ${badge.line}`.trim();
    case "train":
      return `Train ${badge.line}`.trim();
    case "uber":
      return "Uber";
    case "walk":
      return "Walk";
    case "other":
      return badge.text;
  }
}
