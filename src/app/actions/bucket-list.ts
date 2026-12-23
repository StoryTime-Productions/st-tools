"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canManageItem, parseBucketInput } from "@/lib/bucket-list-core";
import { getCurrentUser } from "@/lib/get-current-user";
import { prisma } from "@/lib/prisma";

export type BucketActionResult = { error: string } | { success: true };

const saveSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string(),
  notes: z.string().nullish(),
  season: z.string().nullish(),
  seasonYear: z.number().nullish(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12, "Use 12 tags or fewer").default([]),
});

export type SaveBucketItemInput = z.input<typeof saveSchema>;

const idSchema = z.string().uuid();

const NOT_ALLOWED =
  "Only the person who suggested it or an admin can change this item; once it is done, only an admin.";

const HANGOUT_ADMIN_ONLY =
  "Only an admin can delete an item that has a hangout, because the hangout is deleted with it.";

function refresh() {
  revalidatePath("/bucket-list");
  revalidatePath("/hub");
  revalidatePath("/hub/calendar");
}

/**
 * Add an item (any member) or edit one (the suggester or an admin). Tags are free text: any member
 * can type a new one, and it joins the shared tag table.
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
  if (parsed.data.id) {
    const existing = await prisma.bucketItem.findUnique({
      where: { id: parsed.data.id },
      select: { suggestedById: true, status: true },
    });
    if (!existing) return { error: "That item no longer exists." };
    if (!canManageItem(existing, user)) return { error: NOT_ALLOWED };
    seasonLocked = existing.status === "DONE";
  }

  const tags = Array.from(new Set(parsed.data.tags));
  const known = await prisma.tag.findMany({
    where: { name: { in: tags } },
    select: { name: true },
  });
  const fresh = tags.filter((name) => !known.some((tag) => tag.name === name));

  const { title, notes, season, seasonYear } = fields.value;
  await prisma.$transaction(async (tx) => {
    if (fresh.length > 0) {
      await tx.tag.createMany({ data: fresh.map((name) => ({ name })), skipDuplicates: true });
    }
    const tagLinks = tags.map((name) => ({ name }));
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
