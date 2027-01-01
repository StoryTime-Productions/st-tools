"use server";

import { moveHangout } from "@/lib/hangout-time";
import { revalidatePath } from "next/cache";
import { revalidateHangoutPage } from "@/lib/hangout-live";
import { z } from "zod";
import { AttendanceStatus, HangoutStatus, Prisma, Role, StopType } from "@prisma/client";
import { keepInWindow, rankRuns } from "@/lib/availability";
import { applyAttendance, ENDED } from "@/lib/attendance";
import { torontoToUtc } from "@/lib/calendar";
import { resplitCosts } from "@/lib/cost-shares";
import { uploadCover } from "@/lib/cover-upload";
import { getCurrentUser } from "@/lib/get-current-user";
import { announceHangout, refreshAnnouncement, renameHangoutThread } from "@/lib/hangout-discord";
import { commitEventEdit, eventDetailsSchema, memberNamesFor } from "@/lib/event-edit";
import { syncEventFolderName } from "@/lib/hangout-done";
import { EVENT_SELECT, EventEditError } from "@/lib/past-event";
import { announceCancel, announceLockIn, queueUpdate } from "@/lib/hangout-updates";
import { logAvailabilitySave, logHangoutEvent } from "@/lib/hangout-events";
import { hangoutEnded, hasEnded } from "@/lib/hangouts";
import { prisma } from "@/lib/prisma";
import { recomputeRoutes } from "@/lib/routes";
import { locateAddress } from "@/lib/tomtom";

export type HangoutActionResult = { error: string } | { success: true };
export type CreateHangoutResult = { error: string } | { success: true; hangoutId: string };
export type AvailabilitySetupResult = HangoutActionResult | { confirmDrop: number };

const FORBIDDEN = "Forbidden: Admin access required";
const NOT_FOUND = "Hangout not found";
const NOT_COLLECTING = "Hangout not found or no longer collecting availability";

const hangoutDetailsSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120, "Title is too long"),
  description: z.string().trim().max(5000, "Description is too long").nullable(),
});

const updateHangoutSchema = hangoutDetailsSchema.extend({ hangoutId: z.string().uuid() });
const createHangoutSchema = hangoutDetailsSchema.extend({
  bucketItemId: z.string().uuid("Pick a bucket-list item"),
});

/** Why a hangout cannot be made from an item; shown to the admin as is. */
class ItemUnavailable extends Error {}
const ITEM_GONE = "That bucket-list item no longer exists.";
const ITEM_TAKEN = "That item is already planned or done.";

async function requireAdmin() {
  const currentUser = await getCurrentUser();
  return currentUser?.role === Role.ADMIN ? currentUser : null;
}

function revalidateHangout(hangoutId: string) {
  revalidatePath("/hub");
  revalidateHangoutPage(hangoutId);
}

/** A hangout is always made from a To do item; making it moves the item to In plan. */
export async function createHangoutAction(
  values: z.infer<typeof createHangoutSchema>
): Promise<CreateHangoutResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = createHangoutSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  let hangout: { id: string };
  let itemTitle: string;
  try {
    ({ hangout, itemTitle } = await prisma.$transaction(async (tx) => {
      const item = await tx.bucketItem.findUnique({
        where: { id: parsed.data.bucketItemId },
        select: { title: true },
      });
      if (!item) throw new ItemUnavailable(ITEM_GONE);
      const claimed = await tx.bucketItem.updateMany({
        where: { id: parsed.data.bucketItemId, status: "TODO" },
        data: { status: "IN_PLAN" },
      });
      if (claimed.count === 0) throw new ItemUnavailable(ITEM_TAKEN);
      const created = await tx.hangout.create({
        data: {
          title: parsed.data.title,
          description: parsed.data.description || null,
          bucketItemId: parsed.data.bucketItemId,
        },
        select: { id: true },
      });
      return { hangout: created, itemTitle: item.title };
    }));
  } catch (error) {
    if (error instanceof ItemUnavailable) return { error: error.message };
    throw error;
  }
  await logHangoutEvent({
    hangoutId: hangout.id,
    actorId: admin.id,
    kind: "origin.created",
    summary: `{actor} created the hangout from "${itemTitle}"`,
    after: { bucketItemId: parsed.data.bucketItemId },
  });
  await announceHangout(hangout.id);

  revalidateHangout(hangout.id);
  return { success: true, hangoutId: hangout.id };
}

export async function updateHangoutAction(
  values: z.infer<typeof updateHangoutSchema>
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = updateHangoutSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const result = await prisma.hangout.updateMany({
    where: { id: parsed.data.hangoutId },
    data: {
      title: parsed.data.title,
      description: parsed.data.description || null,
    },
  });
  if (result.count === 0) return { error: NOT_FOUND };
  await logHangoutEvent({
    hangoutId: parsed.data.hangoutId,
    actorId: admin.id,
    kind: "details.edited",
    summary: "{actor} edited the hangout details",
    after: { title: parsed.data.title, description: parsed.data.description || null },
  });
  await syncEventFolderName(parsed.data.hangoutId);

  revalidateHangout(parsed.data.hangoutId);
  return { success: true };
}

export async function cancelHangoutAction(hangoutId: string): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = z.string().uuid().safeParse(hangoutId);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const result = await prisma.hangout.updateMany({
    where: { id: parsed.data },
    data: { status: HangoutStatus.CANCELLED },
  });
  if (result.count === 0) return { error: NOT_FOUND };
  // the item goes back on the list; the cancelled hangout stays under it as a record
  await prisma.bucketItem.updateMany({
    where: { hangouts: { some: { id: parsed.data } }, status: "IN_PLAN" },
    data: { status: "TODO" },
  });
  await logHangoutEvent({
    hangoutId: parsed.data,
    actorId: admin.id,
    kind: "lifecycle.cancelled",
    summary: "{actor} cancelled the hangout",
  });
  await announceCancel(parsed.data);
  await refreshAnnouncement(parsed.data);

  revalidateHangout(parsed.data);
  return { success: true };
}

async function saveHangoutCover(hangoutId: string, coverImageUrl: string | null, actorId: string) {
  const result = await prisma.hangout.updateMany({
    where: { id: hangoutId },
    data: { coverImageUrl },
  });
  if (result.count === 0) return { error: NOT_FOUND };
  await logHangoutEvent({
    hangoutId,
    actorId,
    kind: "cover.changed",
    summary: coverImageUrl ? "{actor} changed the cover image" : "{actor} removed the cover image",
  });

  revalidateHangout(hangoutId);
  return { success: true } as const;
}

export async function setHangoutCoverUrlAction(
  hangoutId: string,
  url: string | null
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = z
    .object({
      hangoutId: z.string().uuid(),
      url: z
        .string()
        .trim()
        .url("Enter a full image URL")
        .refine((value) => /^https?:\/\//i.test(value), "Image URLs must start with http(s)://")
        .nullable(),
    })
    .safeParse({ hangoutId, url });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  return saveHangoutCover(parsed.data.hangoutId, parsed.data.url, admin.id);
}

export async function uploadHangoutCoverAction(formData: FormData): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const hangoutId = z.string().uuid().safeParse(formData.get("hangoutId"));
  if (!hangoutId.success) return { error: "Invalid hangout" };

  const cover = await uploadCover(
    formData.get("cover"),
    `${admin.id}/hangout-covers/${hangoutId.data}`
  );
  if ("error" in cover) return cover;

  return saveHangoutCover(hangoutId.data, cover.url, admin.id);
}

const ONLY_FINISHED = "Only a finished event with a hangout can be edited here.";

const pastEventSchema = eventDetailsSchema.extend({
  hangoutId: z.string().uuid(),
  title: z.string().trim().max(100, "Keep the name under 100 characters").optional(),
  description: z.string().trim().max(500, "Keep the description under 500 characters").nullish(),
  place: z.string().trim().max(120, "Keep the place under 120 characters").optional(),
});

export type PastEventInput = z.input<typeof pastEventSchema>;

/**
 * An admin fixes up a finished event: its name, description and place, when it ran, who came
 * (members and guests) and how each got there. Every field is optional and an absent one is left
 * alone, so the admin API can change one thing at a time. Quiet on purpose: the event is over, so
 * nothing is queued for Discord. Logged on the timeline; the Drive folder follows the name, place and
 * date. The item editor does the same through `saveBucketItemAction`.
 */
export async function updatePastEventAction(input: PastEventInput): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = pastEventSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { hangoutId, ...edit } = parsed.data;

  const event = await prisma.hangout.findFirst({
    where: { id: hangoutId, status: { not: HangoutStatus.CANCELLED } },
    select: { ...EVENT_SELECT, bucketItem: { select: { id: true, status: true } } },
  });
  if (!event?.bucketItem || event.bucketItem.status !== "DONE") return { error: ONLY_FINISHED };

  const memberNames = await memberNamesFor(edit.members?.map((m) => m.userId) ?? []);
  if (!memberNames) return { error: "One of those members no longer exists." };

  try {
    await commitEventEdit({
      event,
      itemId: event.bucketItem.id,
      actorId: admin.id,
      edit,
      memberNames,
    });
  } catch (error) {
    if (error instanceof EventEditError) return { error: error.message };
    throw error;
  }
  return { success: true };
}

const dayKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must look like 2026-10-03")
  .refine((key) => !Number.isNaN(Date.parse(`${key}T00:00:00Z`)), "Invalid date");

const availabilitySetupSchema = z
  .object({
    hangoutId: z.string().uuid(),
    dates: z.array(dayKey).min(1, "Pick at least one date").max(60, "Pick 60 dates or fewer"),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
    deadline: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Deadline needs a date and time")
      .nullable(),
  })
  .refine((setup) => setup.endHour > setup.startHour, "End time must be after the start time");

export async function setAvailabilitySetupAction(
  values: z.infer<typeof availabilitySetupSchema>,
  confirmDrop = false
): Promise<AvailabilitySetupResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = availabilitySetupSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { hangoutId, dates, startHour, endHour, deadline } = parsed.data;
  const window = { dates: [...new Set(dates)].sort(), startHour, endHour };

  const responses = await prisma.hangoutAvailability.findMany({
    where: { hangoutId },
    select: { userId: true, slots: true },
  });
  const trimmed = responses
    .map(({ userId, slots }) => ({ userId, slots: keepInWindow(slots, window), before: slots }))
    .filter(({ slots, before }) => slots.length !== before.length);
  if (trimmed.length > 0 && !confirmDrop) return { confirmDrop: trimmed.length };

  const [deadlineDay, deadlineTime] = deadline?.split("T") ?? [];
  const [hours, minutes] = deadlineTime?.split(":").map(Number) ?? [];

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.hangout.updateMany({
      where: { id: hangoutId, status: HangoutStatus.COLLECTING },
      data: {
        availabilityDates: window.dates,
        windowStartHour: startHour,
        windowEndHour: endHour,
        availabilityDeadline: deadline ? torontoToUtc(deadlineDay, hours * 60 + minutes) : null,
      },
    });
    if (result.count === 0) return false;
    for (const { userId, slots } of trimmed) {
      const where = { hangoutId_userId: { hangoutId, userId } };
      if (slots.length === 0) await tx.hangoutAvailability.delete({ where });
      else await tx.hangoutAvailability.update({ where, data: { slots } });
    }
    return true;
  });
  if (!updated) return { error: NOT_COLLECTING };
  await logHangoutEvent({
    hangoutId,
    actorId: admin.id,
    kind: "availability.window",
    summary: `{actor} opened availability: ${window.dates.length} ${
      window.dates.length === 1 ? "date" : "dates"
    }, ${startHour}:00 to ${endHour}:00${deadline ? `, deadline ${deadline.replace("T", " ")}` : ""}`,
    after: { dates: window.dates, startHour, endHour, deadline },
  });

  revalidateHangout(hangoutId);
  return { success: true };
}

const saveAvailabilitySchema = z.object({
  hangoutId: z.string().uuid(),
  slots: z.array(z.string()).max(6000),
});

export async function saveAvailabilityAction(
  values: z.infer<typeof saveAvailabilitySchema>
): Promise<HangoutActionResult> {
  const currentUser = await getCurrentUser();
  if (!currentUser) return { error: "Unauthorized" };

  const parsed = saveAvailabilitySchema.safeParse(values);
  if (!parsed.success) return { error: "Invalid availability" };
  const { hangoutId } = parsed.data;

  const hangout = await prisma.hangout.findUnique({
    where: { id: hangoutId },
    select: { status: true, availabilityDates: true, windowStartHour: true, windowEndHour: true },
  });
  if (hangout?.status !== HangoutStatus.COLLECTING) return { error: NOT_COLLECTING };

  const slots = keepInWindow(parsed.data.slots, {
    dates: hangout.availabilityDates,
    startHour: hangout.windowStartHour,
    endHour: hangout.windowEndHour,
  });
  const where = { hangoutId, userId: currentUser.id };
  const previous = await prisma.hangoutAvailability.findUnique({
    where: { hangoutId_userId: where },
    select: { slots: true },
  });
  if (slots.length === 0) await prisma.hangoutAvailability.deleteMany({ where });
  else
    await prisma.hangoutAvailability.upsert({
      where: { hangoutId_userId: where },
      create: { ...where, slots },
      update: { slots },
    });
  await logAvailabilitySave({
    hangoutId,
    actorId: currentUser.id,
    before: previous?.slots ?? [],
    after: slots,
  });

  revalidateHangoutPage(hangoutId);
  return { success: true };
}

const lockInSchema = z.object({
  hangoutId: z.string().uuid(),
  slot: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Invalid time"),
});

export async function lockInHangoutAction(
  values: z.infer<typeof lockInSchema>
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = lockInSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { hangoutId, slot } = parsed.data;

  const hangout = await prisma.hangout.findUnique({
    where: { id: hangoutId },
    select: {
      status: true,
      availabilityDates: true,
      windowStartHour: true,
      windowEndHour: true,
      availability: { select: { userId: true, slots: true } },
    },
  });
  if (hangout?.status !== HangoutStatus.COLLECTING) return { error: NOT_COLLECTING };

  const responses = hangout.availability;
  const window = {
    dates: hangout.availabilityDates,
    startHour: hangout.windowStartHour,
    endHour: hangout.windowEndHour,
  };
  const run = rankRuns(window, responses).find((r) => `${r.day}T${r.start}` === slot);
  if (!run) return { error: "That time is no longer a top option" };

  const locked = await prisma.$transaction(async (tx) => {
    const result = await tx.hangout.updateMany({
      where: { id: hangoutId, status: HangoutStatus.COLLECTING },
      data: { status: HangoutStatus.SCHEDULED, startSlot: slot },
    });
    if (result.count === 0) return false;
    await tx.hangoutAttendee.deleteMany({ where: { hangoutId } });
    await tx.hangoutAttendee.createMany({
      data: responses.map(({ userId }) => ({
        hangoutId,
        userId,
        status: run.free.includes(userId) ? AttendanceStatus.GOING : AttendanceStatus.MAYBE,
      })),
    });
    return true;
  });
  if (!locked) return { error: NOT_COLLECTING };
  await logHangoutEvent({
    hangoutId,
    actorId: admin.id,
    kind: "plan.locked",
    summary: `{actor} locked in ${slot.replace("T", " ")}`,
    after: { startSlot: slot, going: run.free.length, maybe: responses.length - run.free.length },
  });
  await resplitCosts(hangoutId);
  await renameHangoutThread(hangoutId);
  await refreshAnnouncement(hangoutId);
  await announceLockIn(hangoutId);

  revalidateHangout(hangoutId);
  return { success: true };
}

export async function reopenAvailabilityAction(hangoutId: string): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = z.string().uuid().safeParse(hangoutId);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  if (await hangoutEnded(parsed.data)) return { error: ENDED };

  const reopened = await prisma.$transaction(async (tx) => {
    const result = await tx.hangout.updateMany({
      where: { id: parsed.data, status: HangoutStatus.SCHEDULED },
      data: { status: HangoutStatus.COLLECTING, startSlot: null, stopRoute: Prisma.DbNull },
    });
    if (result.count === 0) return false;
    await tx.hangoutAttendee.deleteMany({ where: { hangoutId: parsed.data } });
    await tx.hangoutCar.deleteMany({ where: { hangoutId: parsed.data } });
    await tx.hangoutCostShare.deleteMany({ where: { cost: { hangoutId: parsed.data } } });
    return true;
  });
  if (!reopened) return { error: "Hangout not found or not scheduled" };
  await logHangoutEvent({
    hangoutId: parsed.data,
    actorId: admin.id,
    kind: "plan.reopened",
    summary: "{actor} re-opened availability",
  });
  await refreshAnnouncement(parsed.data);

  revalidateHangout(parsed.data);
  return { success: true };
}

const attendanceSchema = z.object({
  hangoutId: z.string().uuid(),
  status: z.nativeEnum(AttendanceStatus),
});

export async function setAttendanceAction(
  values: z.infer<typeof attendanceSchema>
): Promise<HangoutActionResult> {
  const currentUser = await getCurrentUser();
  if (!currentUser) return { error: "Unauthorized" };

  const parsed = attendanceSchema.safeParse(values);
  if (!parsed.success) return { error: "Invalid attendance" };
  const { hangoutId, status } = parsed.data;

  const error = await applyAttendance(hangoutId, currentUser.id, status);
  if (error) return { error };
  revalidateHangout(hangoutId);
  return { success: true };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);

const stopSchema = z.object({
  type: z.nativeEnum(StopType),
  title: z.string().trim().min(1, "Stop name is required").max(120, "Stop name is too long"),
  address: optionalText(300),
  durationMinutes: z.number().int().min(0).max(1440, "Duration must be 24 hours or less"),
  arriveBy: z
    .string()
    .regex(/^([1-9]|1[0-4])T([01]\d|2[0-3]):[0-5]\d$/, "Arrive-by needs a day (1-14) and a time")
    .nullable(),
  notes: optionalText(2000),
  bring: optionalText(500),
  cashCents: z.number().int().min(0).max(1_000_000).nullable(),
  costItemId: z.string().uuid().nullable().optional(),
});

export type StopValues = z.input<typeof stopSchema>;

/** Stop data to save: a linked cost item must belong to the hangout and replaces the typed cash (C9). */
async function stopCost(hangoutId: string, values: z.output<typeof stopSchema>) {
  const { costItemId, ...rest } = values;
  if (!costItemId) return { data: { ...rest, costItemId: null } };
  const cost = await prisma.hangoutCost.findFirst({
    where: { id: costItemId, hangoutId },
    select: { id: true },
  });
  if (!cost) return { error: "Cost item not found" };
  return { data: { ...rest, cashCents: null, costItemId } };
}
const EDITABLE = { not: HangoutStatus.CANCELLED };
const STOP_NOT_FOUND = "Stop not found or hangout cancelled";

/** An admin corrects when a locked-in hangout is or was. Quiet: nothing goes to Discord. */
export async function setHangoutTimeAction(
  hangoutId: string,
  slot: string
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };
  if (!z.string().uuid().safeParse(hangoutId).success) return { error: NOT_FOUND };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(slot) || Number.isNaN(Date.parse(slot)))
    return { error: "Pick a date and a time" };
  const hangout = await prisma.hangout.findFirst({
    where: { id: hangoutId, status: HangoutStatus.SCHEDULED },
    select: { startSlot: true },
  });
  if (!hangout) return { error: "Lock in a time first" };

  await moveHangout(hangoutId, slot);
  await logHangoutEvent({
    hangoutId,
    actorId: admin.id,
    kind: "details.edited",
    summary: `{actor} moved it to ${slot}`,
    before: { startSlot: hangout.startSlot },
    after: { startSlot: slot },
  });
  await syncEventFolderName(hangoutId);
  await recomputeRoutes(hangoutId, { past: await hasEnded(hangoutId) });
  revalidateHangout(hangoutId);
  return { success: true };
}

export async function addStopAction(
  hangoutId: string,
  values: StopValues
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = stopSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!z.string().uuid().safeParse(hangoutId).success) return { error: NOT_FOUND };

  const hangout = await prisma.hangout.findFirst({
    where: { id: hangoutId, status: EDITABLE },
    select: { stops: { select: { position: true }, orderBy: { position: "desc" }, take: 1 } },
  });
  if (!hangout) return { error: "Hangout not found or cancelled" };
  // an admin may correct the itinerary afterwards: nothing is posted, and it routes as a past event
  const over = await hasEnded(hangoutId);

  const place = await locateAddress(parsed.data.address);
  if (place && "error" in place) return { error: place.error! };
  const cost = await stopCost(hangoutId, parsed.data);
  if (!cost.data) return { error: cost.error! };

  await prisma.hangoutStop.create({
    data: {
      ...cost.data,
      ...place,
      hangoutId,
      position: (hangout.stops[0]?.position ?? -1) + 1,
    },
  });
  await logHangoutEvent({
    hangoutId,
    actorId: admin.id,
    kind: "plan.stop-added",
    summary: `{actor} added the stop ${parsed.data.title}`,
    after: { title: parsed.data.title, address: parsed.data.address, type: parsed.data.type },
  });
  if (!over) await queueUpdate(hangoutId, "Itinerary", "—", `Added ${parsed.data.title}`);

  if (over) await syncEventFolderName(hangoutId);
  await recomputeRoutes(hangoutId, { past: over });
  revalidateHangout(hangoutId);
  return { success: true };
}

async function findEditableStop(stopId: string) {
  if (!z.string().uuid().safeParse(stopId).success) return null;
  return prisma.hangoutStop.findFirst({
    where: { id: stopId, hangout: { status: EDITABLE } },
    select: { id: true, hangoutId: true, position: true, address: true, lat: true, title: true },
  });
}

export async function updateStopAction(
  stopId: string,
  values: StopValues
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const parsed = stopSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const stop = await findEditableStop(stopId);
  if (!stop) return { error: STOP_NOT_FOUND };
  const over = await hasEnded(stop.hangoutId);

  const place = await locateAddress(
    parsed.data.address,
    // one saved before it could be placed is looked up again
    stop.lat === null ? null : stop.address
  );
  if (place && "error" in place) return { error: place.error! };

  const cost = await stopCost(stop.hangoutId, parsed.data);
  if (!cost.data) return { error: cost.error! };

  await prisma.hangoutStop.update({ where: { id: stop.id }, data: { ...cost.data, ...place } });
  await logHangoutEvent({
    hangoutId: stop.hangoutId,
    actorId: admin.id,
    kind: "plan.stop-edited",
    summary: `{actor} edited the stop ${stop.title}`,
    before: { title: stop.title, address: stop.address },
    after: { title: parsed.data.title, address: parsed.data.address },
  });
  if (!over)
    await queueUpdate(
      stop.hangoutId,
      "Itinerary",
      stop.title,
      parsed.data.title === stop.title ? "details changed" : parsed.data.title
    );

  if (over) await syncEventFolderName(stop.hangoutId);
  await recomputeRoutes(stop.hangoutId, { past: over });
  revalidateHangout(stop.hangoutId);
  return { success: true };
}

export async function deleteStopAction(stopId: string): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const stop = await findEditableStop(stopId);
  if (!stop) return { error: STOP_NOT_FOUND };
  const over = await hasEnded(stop.hangoutId);

  await prisma.hangoutStop.delete({ where: { id: stop.id } });
  await logHangoutEvent({
    hangoutId: stop.hangoutId,
    actorId: admin.id,
    kind: "plan.stop-removed",
    summary: `{actor} removed the stop ${stop.title}`,
    before: { title: stop.title, address: stop.address },
  });
  if (!over) await queueUpdate(stop.hangoutId, "Itinerary", stop.title, "removed");

  if (over) await syncEventFolderName(stop.hangoutId);
  await recomputeRoutes(stop.hangoutId, { past: over });
  revalidateHangout(stop.hangoutId);
  return { success: true };
}

export async function moveStopAction(
  stopId: string,
  direction: -1 | 1
): Promise<HangoutActionResult> {
  const admin = await requireAdmin();
  if (!admin) return { error: FORBIDDEN };

  const stop = await findEditableStop(stopId);
  if (!stop) return { error: STOP_NOT_FOUND };
  const over = await hasEnded(stop.hangoutId);

  const neighbour = await prisma.hangoutStop.findFirst({
    where: {
      hangoutId: stop.hangoutId,
      position: direction < 0 ? { lt: stop.position } : { gt: stop.position },
    },
    orderBy: { position: direction < 0 ? "desc" : "asc" },
    select: { id: true, position: true },
  });
  if (!neighbour) return { success: true };

  await prisma.$transaction([
    prisma.hangoutStop.update({ where: { id: stop.id }, data: { position: neighbour.position } }),
    prisma.hangoutStop.update({ where: { id: neighbour.id }, data: { position: stop.position } }),
  ]);
  await logHangoutEvent({
    hangoutId: stop.hangoutId,
    actorId: admin.id,
    kind: "plan.stop-moved",
    summary: `{actor} moved ${stop.title} ${direction < 0 ? "up" : "down"}`,
  });
  if (!over)
    await queueUpdate(
      stop.hangoutId,
      "Itinerary",
      stop.title,
      direction < 0 ? "moved up" : "moved down"
    );

  if (over) await syncEventFolderName(stop.hangoutId);
  await recomputeRoutes(stop.hangoutId, { past: over });
  revalidateHangout(stop.hangoutId);
  return { success: true };
}
