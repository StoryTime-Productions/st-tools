// Gives every hangout without a bucket-list item one, and turns each HangoutIdea that has no
// hangout into a To do item. Dry run by default: prints every decision and deletes nothing. Add
// --apply to write. HangoutIdea rows are kept (dropped in a later cleanup).
// Usage: pnpm items:link [--apply]
import { prisma } from "../src/lib/prisma";
import { planItemMigration } from "../src/lib/bucket-migration";

async function main() {
  const apply = process.argv.includes("--apply");
  const [ideas, hangouts, users, items] = await Promise.all([
    prisma.hangoutIdea.findMany(),
    prisma.hangout.findMany({
      select: {
        id: true,
        title: true,
        status: true,
        startSlot: true,
        stops: { select: { durationMinutes: true, arriveBy: true }, orderBy: { position: "asc" } },
        bucketItem: { select: { id: true } },
        bucketItemId: true,
      },
    }),
    prisma.user.findMany({
      where: { discordId: { not: null } },
      select: { id: true, discordId: true },
    }),
    prisma.bucketItem.findMany({ select: { title: true } }),
  ]);

  const decisions = planItemMigration({
    ideas,
    hangouts: hangouts.map(({ bucketItem, bucketItemId, ...h }) => ({
      ...h,
      hasItem: !!bucketItem || !!bucketItemId,
    })),
    usersByDiscordId: new Map(users.map((u) => [u.discordId!, u.id])),
    existingTitles: new Set(items.map((i) => i.title.trim().toLowerCase())),
    now: new Date(),
  });

  for (const d of decisions) {
    console.log(
      `${d.kind === "skip" ? "SKIP" : d.status.padEnd(7)} "${d.title}"  ${d.reason}` +
        (d.kind !== "skip" && !d.suggestedById ? "  (suggester unmatched)" : "")
    );
  }
  const writes = decisions.filter((d) => d.kind !== "skip");
  console.log(`${writes.length} items to create, ${decisions.length - writes.length} skipped.`);

  if (!apply) return console.log("Dry run: nothing written. Re-run with --apply.");
  await prisma.$transaction(
    writes.map((d) =>
      prisma.bucketItem.create({
        data: {
          title: d.title,
          notes: d.notes,
          status: d.status,
          doneAt: d.doneAt,
          suggestedById: d.suggestedById,
          // A cancelled hangout (To do) is kept under its item without taking the old one-to-one link.
          hangoutId: d.status === "TODO" ? null : d.hangoutId,
          hangouts: d.hangoutId ? { connect: { id: d.hangoutId } } : undefined,
        },
      })
    )
  );
  console.log("Written.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
