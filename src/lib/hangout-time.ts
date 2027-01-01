import { hangoutEnd } from "@/lib/lifecycle";
import { seasonOf } from "@/lib/bucket-list-backfill";
import { prisma } from "@/lib/prisma";

/** Moves a locked-in hangout; a Done item's date and season follow. Callers check who may. */
export async function moveHangout(hangoutId: string, slot: string) {
  const hangout = await prisma.hangout.findUnique({
    where: { id: hangoutId },
    select: {
      bucketItemId: true,
      bucketItem: { select: { status: true } },
      stops: { select: { durationMinutes: true, arriveBy: true } },
    },
  });
  await prisma.hangout.update({ where: { id: hangoutId }, data: { startSlot: slot } });
  if (hangout?.bucketItemId && hangout.bucketItem?.status === "DONE") {
    await prisma.bucketItem.update({
      where: { id: hangout.bucketItemId },
      data: {
        doneAt: hangoutEnd(slot, hangout.stops),
        ...seasonOf(new Date(`${slot.slice(0, 10)}T12:00:00Z`)),
      },
    });
  }
}
