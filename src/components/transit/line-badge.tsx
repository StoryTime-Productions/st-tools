import { Bus, Footprints, TrainFront } from "lucide-react";
import { badgeText, legBadge, METRO_LINES, type LegBadge } from "@/lib/transit-badges";
import { cn } from "@/lib/utils";

type LegLike = { mode: string; agency?: string; line?: string };

const PILL =
  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold leading-none";

/**
 * One leg as a transit sign: a coloured roundel for a metro line, a blue pill for a bus, a black
 * pill for an Uber. The words are always there (screen reader and tooltip), never colour alone.
 */
export function LineBadge({ badge, className }: { badge: LegBadge; className?: string }) {
  const text = badgeText(badge);
  const label = <span className="sr-only">{text}</span>;
  switch (badge.kind) {
    case "metro": {
      const line = METRO_LINES[badge.line];
      return (
        <span title={text} className={cn("inline-flex items-center gap-1.5", className)}>
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-full text-lg leading-none font-extrabold ring-1 ring-black/10 dark:ring-0"
            style={{ background: line.colour, color: line.ink }}
          >
            {badge.line}
          </span>
          {label}
        </span>
      );
    }
    case "bus":
      return (
        <span title={text} className={cn(PILL, "bg-[#0070a8] text-white", className)}>
          <Bus aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">{badge.line}</span>
          {label}
        </span>
      );
    case "rem":
      return (
        <span title={text} className={cn(PILL, "bg-[#6cb33f] text-neutral-900", className)}>
          <TrainFront aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">REM {badge.line === "REM" ? "" : badge.line}</span>
          {label}
        </span>
      );
    case "train":
      return (
        <span title={text} className={cn(PILL, "bg-[#6d2c91] text-white", className)}>
          <TrainFront aria-hidden="true" className="size-3.5" />
          <span aria-hidden="true">{badge.line || "Train"}</span>
          {label}
        </span>
      );
    case "uber":
      return (
        <span
          title={text}
          className={cn(
            "inline-flex items-center rounded-full bg-black px-3 py-1 text-sm leading-none font-bold tracking-tight text-white ring-1 ring-black/0 dark:ring-white/25",
            className
          )}
        >
          <span aria-hidden="true">Uber</span>
          {label}
        </span>
      );
    case "walk":
      return (
        <span title={text} className={cn("text-foreground/70 inline-flex items-center", className)}>
          <Footprints aria-hidden="true" className="size-4" />
          {label}
        </span>
      );
    case "other":
      return <span className={cn(PILL, "bg-muted text-foreground", className)}>{text}</span>;
  }
}

/** A trip as a strip of line badges in order, walks left out unless the trip is only a walk. */
export function RouteStrip({ legs, className }: { legs: LegLike[]; className?: string }) {
  const badges = legs.map(legBadge);
  const rides = badges.filter((badge) => badge.kind !== "walk");
  const shown = rides.length > 0 ? rides : badges.slice(0, 1);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      {shown.map((badge, index) => (
        <span key={index} className="inline-flex items-center gap-1.5">
          {index > 0 ? (
            <>
              <span aria-hidden="true" className="text-muted-foreground text-sm">
                ›
              </span>
              <span className="sr-only"> then </span>
            </>
          ) : null}
          <LineBadge badge={badge} />
        </span>
      ))}
    </span>
  );
}
