import { prisma } from "@/lib/prisma";
import { buildMemberStats, type StatsPeriod } from "@/lib/member-stats-core";

const torontoDay = (date: Date) =>
  date.toLocaleDateString("en-CA", { timeZone: "America/Toronto" });

/** Admin only: callers check the role before asking. */
export async function getMemberStats(userIds: string[], period: StatsPeriod, now = new Date()) {
  const [hangouts, ideas, boards] = await Promise.all([
    prisma.hangout.findMany({
      where: { status: "SCHEDULED", startSlot: { not: null } },
      select: {
        id: true,
        title: true,
        startSlot: true,
        attendees: { where: { status: "GOING" }, select: { userId: true } },
        cars: { select: { driverId: true } },
      },
    }),
    prisma.bucketItem.findMany({
      orderBy: { createdAt: "desc" },
      select: { suggestedById: true, title: true, createdAt: true },
    }),
    prisma.board.findMany({
      where: { project: { is: { finishedAt: null } } },
      select: {
        ownerId: true,
        project: { select: { id: true, title: true } },
        members: { select: { userId: true } },
        columns: { select: { cards: { select: { assigneeId: true } } } },
      },
    }),
  ]);

  return buildMemberStats({
    userIds,
    period,
    today: torontoDay(now),
    hangouts: hangouts.map((h) => ({
      id: h.id,
      title: h.title,
      startSlot: h.startSlot!,
      goingIds: h.attendees.map((a) => a.userId),
      driverIds: h.cars.flatMap((car) => car.driverId ?? []),
    })),
    ideas: ideas.map((idea) => ({
      suggestedById: idea.suggestedById,
      title: idea.title,
      day: torontoDay(idea.createdAt),
    })),
    boards: boards.map((board) => ({
      project: board.project!,
      userIds: [
        board.ownerId,
        ...board.members.map((m) => m.userId),
        ...board.columns.flatMap((c) => c.cards.flatMap((card) => card.assigneeId ?? [])),
      ],
    })),
  });
}
