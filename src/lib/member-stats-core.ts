import { seasonLabel, seasonOfDay } from "@/lib/bucket-list-core";

export type StatsPeriod = "season" | "all";

export interface StatsHangout {
  id: string;
  title: string;
  /** `YYYY-MM-DDTHH:mm` */
  startSlot: string;
  goingIds: string[];
  driverIds: string[];
}

export interface StatsBoard {
  project: { id: string; title: string };
  /** Owner, board members and card assignees. */
  userIds: string[];
}

export interface MemberStats {
  /** Past hangouts they went to, newest first. */
  attended: { id: string; title: string; day: string; drove: boolean }[];
  drove: number;
  suggested: { title: string; day: string }[];
  projects: string[];
}

/**
 * The season a day falls in, as these stats count it: unlike the bucket list, a winter runs on
 * from December into the next February ("Winter 2026-27").
 */
export function statsSeason(day: string) {
  const { season, seasonYear } = seasonOfDay(day);
  if (season !== "WINTER") return seasonLabel(season, seasonYear)!;
  const start = Number(day.slice(5, 7)) === 12 ? seasonYear : seasonYear - 1;
  return `${seasonLabel(season, start)}-${String(start + 1).slice(2)}`;
}

/**
 * What each member took part in. Hangouts and ideas follow the period; projects are what they are
 * on now, whichever period is shown.
 */
export function buildMemberStats({
  userIds,
  hangouts,
  ideas,
  boards,
  today,
  period,
}: {
  userIds: string[];
  hangouts: StatsHangout[];
  /** `day` is when it was suggested, `YYYY-MM-DD`. */
  ideas: { suggestedById: string | null; title: string; day: string }[];
  boards: StatsBoard[];
  /** `YYYY-MM-DD` */
  today: string;
  period: StatsPeriod;
}): { total: number; byUser: Map<string, MemberStats> } {
  const inPeriod = (day: string) => period === "all" || statsSeason(day) === statsSeason(today);
  const past = hangouts
    .filter((h) => h.startSlot.slice(0, 10) < today && inPeriod(h.startSlot.slice(0, 10)))
    .sort((a, b) => b.startSlot.localeCompare(a.startSlot));
  const counted = ideas.filter((idea) => inPeriod(idea.day));

  const byUser = new Map<string, MemberStats>();
  for (const userId of userIds) {
    const attended = past
      .filter((h) => h.goingIds.includes(userId))
      .map((h) => ({
        id: h.id,
        title: h.title,
        day: h.startSlot.slice(0, 10),
        drove: h.driverIds.includes(userId),
      }));
    const projects = new Map(
      boards
        .filter((board) => board.userIds.includes(userId))
        .map((board) => [board.project.id, board.project.title])
    );
    byUser.set(userId, {
      attended,
      drove: attended.filter((h) => h.drove).length,
      suggested: counted
        .filter((idea) => idea.suggestedById === userId)
        .map(({ title, day }) => ({ title, day })),
      projects: [...projects.values()].sort((a, b) => a.localeCompare(b)),
    });
  }
  return { total: past.length, byUser };
}
