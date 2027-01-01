import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { syncEventFolderName } from "@/lib/hangout-done";
import { logHangoutEvent } from "@/lib/hangout-events";
import { revalidateHangoutPage } from "@/lib/hangout-live";
import { applyEventEdit, planEventEdit, type EventEdit, type LoadedEvent } from "@/lib/past-event";
import { prisma } from "@/lib/prisma";

// Shared by the item editor and the admin API: validation of the finished-event fields, and the
// one routine that applies an edit as a unit.

const note = z.string().trim().max(300, "Keep each note under 300 characters").nullish();

/** The fields only a finished event has: when it ran, who came, and how each got there. */
export const eventDetailsSchema = z.object({
  /** Clock time it started, `HH:mm`; the day is kept. */
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Start time must look like 21:25")
    .optional(),
  /** Minutes the main place lasted. */
  minutes: z.number().int().min(1, "A length is at least a minute").max(1440).optional(),
  members: z
    .array(z.object({ userId: z.string().uuid(), note, carId: z.string().uuid().optional() }))
    .max(200)
    .optional(),
  guests: z
    .array(
      z.object({
        name: z.string().trim().min(1, "A guest needs a name").max(80, "Keep guest names short"),
        note,
        carId: z.string().uuid().optional(),
      })
    )
    .max(100, "That is a lot of guests")
    .optional(),
});

export type EventDetailsInput = z.input<typeof eventDetailsSchema>;

/** Display names for member ids, or null when one of them is not a member any more. */
export async function memberNamesFor(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true, email: true },
  });
  if (users.length !== unique.length) return null;
  return new Map(users.map((user) => [user.id, user.name ?? user.email] as const));
}

/**
 * Applies one edit to a finished (or planned) event in a single transaction: the hangout's own
 * fields, its place, who came, the item's name and notes kept in step, and any extra writes the
 * caller needs in the same transaction. One timeline entry, and the Drive folder follows the name,
 * place and date. Nothing is queued for Discord. Throws `EventEditError` for a bad edit.
 */
export async function commitEventEdit(args: {
  event: LoadedEvent;
  itemId: string;
  actorId: string;
  edit: EventEdit;
  memberNames: Map<string, string>;
  /** More writes that belong to the same save (tags, season). */
  inTx?: (tx: Prisma.TransactionClient) => Promise<void>;
}) {
  const plan = planEventEdit(args.event, args.edit, args.memberNames);
  await prisma.$transaction(async (tx) => {
    await applyEventEdit(tx, args.event.id, plan);
    const item: { title?: string; notes?: string | null } = {};
    if (plan.hangout.title !== undefined) item.title = plan.hangout.title;
    if (plan.hangout.description !== undefined) item.notes = plan.hangout.description;
    if (Object.keys(item).length > 0) {
      await tx.bucketItem.update({ where: { id: args.itemId }, data: item });
    }
    await args.inTx?.(tx);
  });

  if (!plan.empty) {
    await logHangoutEvent({
      hangoutId: args.event.id,
      actorId: args.actorId,
      kind: "details.edited",
      summary: "{actor} edited the event",
      before: plan.before,
      after: plan.after,
    });
    await syncEventFolderName(args.event.id);
  }
  revalidateHangoutPage(args.event.id);
  revalidatePath("/bucket-list");
  revalidatePath("/hub");
  return plan;
}
