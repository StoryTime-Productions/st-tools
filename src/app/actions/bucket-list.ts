"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canManageItem, parseBucketInput } from "@/lib/bucket-list-core";
import { listFolderPhotos } from "@/lib/drive";
import { commitEventEdit, eventDetailsSchema, memberNamesFor } from "@/lib/event-edit";
import { getCurrentUser } from "@/lib/get-current-user";
import { EVENT_SELECT, EventEditError, type LoadedEvent } from "@/lib/past-event";
import { prisma } from "@/lib/prisma";

export type BucketActionResult = { error: string } | { success: true };

const saveSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string(),
  /** The description (for an item with a hangout, the hangout's). */
  notes: z.string().nullish(),
  season: z.string().nullish(),
  seasonYear: z.number().nullish(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12, "Use 12 tags or fewer").default([]),
  /** The main place, for an item that has a hangout. */
  place: z.string().trim().max(120, "Keep the place under 120 characters").optional(),
  /** A finished event's time, length and who came (admins). */
  event: eventDetailsSchema.optional(),
});

export type SaveBucketItemInput = z.input<typeof saveSchema>;

const idSchema = z.string().uuid();

const NOT_ALLOWED =
  "Only the person who suggested it or an admin can change this item; once it is done, only an admin.";

const HANGOUT_ADMIN_ONLY =
  "Only an admin can delete an item that has a hangout, because the hangout is deleted with it.";
const EDIT_HANGOUT_ADMIN_ONLY = "Only an admin can edit an item that has a hangout.";
const ONLY_FINISHED = "Only a finished event can change when it ran or who came.";
const NO_HANGOUT = "This item has no hangout yet, so it has no place, time or people to edit.";

function refresh() {
  revalidatePath("/bucket-list");
  revalidatePath("/hub");
  revalidatePath("/hub/calendar");
}

/**
 * Add an item (any member) or edit one (the suggester or an admin). Tags are free text: any member
 * can type a new one, and it joins the shared tag table. Once an item has a hangout, only an admin
 * edits it, and the one save also edits the hangout: its name, description and place, and for a
 * finished event when it ran and who came. That part is quiet (nothing goes to Discord).
 */
export async function saveBucketItemAction(
  input: SaveBucketItemInput
): Promise<BucketActionResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to use the bucket list." };

  const parsed = saveSchema.safeParse(input);
  if (!parsed.success)
    return { error: parsed.error.issues.map((issue) => issue.message).join(" ") };

  const fields = parseBucketInput(parsed.data);
  if (!fields.ok) return { error: fields.error };

  // the photos folder and a Done item's season are set by the app; nobody edits them here
  let seasonLocked = false;
  let hangout: LoadedEvent | null = null;
  if (parsed.data.id) {
    const existing = await prisma.bucketItem.findUnique({
      where: { id: parsed.data.id },
      select: {
        suggestedById: true,
        status: true,
        hangouts: {
          where: { status: { not: "CANCELLED" } },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: EVENT_SELECT,
        },
      },
    });
    if (!existing) return { error: "That item no longer exists." };
    if (!canManageItem(existing, user)) return { error: NOT_ALLOWED };
    seasonLocked = existing.status === "DONE";
    hangout = existing.hangouts[0] ?? null;
    if (hangout && user.role !== "ADMIN") return { error: EDIT_HANGOUT_ADMIN_ONLY };
    if (hangout && parsed.data.event && existing.status !== "DONE") return { error: ONLY_FINISHED };
    if (!hangout && (parsed.data.place || parsed.data.event)) return { error: NO_HANGOUT };
  }

  const tags = Array.from(new Set(parsed.data.tags));
  const known = await prisma.tag.findMany({
    where: { name: { in: tags } },
    select: { name: true },
  });
  const fresh = tags.filter((name) => !known.some((tag) => tag.name === name));
  const tagLinks = tags.map((name) => ({ name }));

  const { title, notes, season, seasonYear } = fields.value;
  const saveTags = async (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => {
    if (fresh.length > 0) {
      await tx.tag.createMany({ data: fresh.map((name) => ({ name })), skipDuplicates: true });
    }
  };

  if (hangout && parsed.data.id) {
    const memberNames = await memberNamesFor(
      parsed.data.event?.members?.map((m) => m.userId) ?? []
    );
    if (!memberNames) return { error: "One of those members no longer exists." };
    try {
      await commitEventEdit({
        event: hangout,
        itemId: parsed.data.id,
        actorId: user.id,
        memberNames,
        edit: { title, description: notes, place: parsed.data.place, ...parsed.data.event },
        inTx: async (tx) => {
          await saveTags(tx);
          // the item keeps the hangout's name and description, so the two never drift apart
          await tx.bucketItem.update({
            where: { id: parsed.data.id },
            data: {
              title,
              notes,
              ...(seasonLocked ? {} : { season, seasonYear }),
              tags: { set: tagLinks },
            },
          });
        },
      });
    } catch (error) {
      if (error instanceof EventEditError) return { error: error.message };
      throw error;
    }
  } else {
    await prisma.$transaction(async (tx) => {
      await saveTags(tx);
      if (parsed.data.id) {
        await tx.bucketItem.update({
          where: { id: parsed.data.id },
          data: {
            title,
            notes,
            ...(seasonLocked ? {} : { season, seasonYear }),
            tags: { set: tagLinks },
          },
        });
      } else {
        await tx.bucketItem.create({
          data: {
            title,
            notes,
            season,
            seasonYear,
            suggestedById: user.id,
            tags: { connect: tagLinks },
          },
        });
      }
    });
  }

  refresh();
  return { success: true };
}

export async function deleteBucketItemAction(id: string): Promise<BucketActionResult> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to use the bucket list." };
  if (!idSchema.safeParse(id).success) return { error: "That item no longer exists." };

  const existing = await prisma.bucketItem.findUnique({
    where: { id },
    select: { suggestedById: true, status: true, _count: { select: { hangouts: true } } },
  });
  if (!existing) return { error: "That item no longer exists." };
  if (!canManageItem(existing, user)) return { error: NOT_ALLOWED };
  if (existing._count.hangouts > 0 && user.role !== "ADMIN") return { error: HANGOUT_ADMIN_ONLY };

  // its hangouts go with it, so a deleted item is gone from the Hub too; the Drive photo folder is kept
  await prisma.$transaction([
    prisma.hangout.deleteMany({ where: { bucketItemId: id } }),
    prisma.bucketItem.delete({ where: { id } }),
  ]);
  refresh();
  return { success: true };
}

const cardPhotoSchema = z.object({
  itemId: idSchema,
  photoId: z.string().min(1).max(200).nullable(),
});

/** Pins which of a Done item's Drive photos is on its card; null goes back to the first one. */
export async function setCardPhotoAction(
  itemId: string,
  photoId: string | null
): Promise<BucketActionResult> {
  const user = await getCurrentUser();
  if (user?.role !== "ADMIN") return { error: "Only an admin can choose the card photo." };
  const parsed = cardPhotoSchema.safeParse({ itemId, photoId });
  if (!parsed.success) return { error: "Invalid photo" };

  const item = await prisma.bucketItem.findUnique({
    where: { id: parsed.data.itemId },
    select: { status: true, driveFolderId: true },
  });
  if (item?.status !== "DONE" || !item.driveFolderId) {
    return { error: "Only a finished hangout with a photo folder has a card photo." };
  }
  // only a photo from this hangout's own folder may be pinned
  if (parsed.data.photoId !== null) {
    const listed = await listFolderPhotos(item.driveFolderId);
    if (listed.state !== "ok" || !listed.photos.some((p) => p.id === parsed.data.photoId)) {
      return { error: "That photo is not in this hangout's folder." };
    }
  }

  await prisma.bucketItem.update({
    where: { id: parsed.data.itemId },
    data: { coverFileId: parsed.data.photoId },
  });
  refresh();
  return { success: true };
}
