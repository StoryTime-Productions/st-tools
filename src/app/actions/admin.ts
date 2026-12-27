"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Role } from "@prisma/client";
import { getCurrentUser } from "@/lib/get-current-user";
import { prisma } from "@/lib/prisma";
import { locateAddress } from "@/lib/tomtom";

export type AdminActionResult = { error: string } | { success: true };

const updateRoleSchema = z.object({
  userId: z.string().uuid(),
  role: z.nativeEnum(Role),
});

export async function updateUserRoleAction(userId: string, role: Role): Promise<AdminActionResult> {
  // Authorise — only ADMINs may change roles
  const currentUser = await getCurrentUser();
  if (!currentUser || currentUser.role !== Role.ADMIN) {
    return { error: "Forbidden: Admin access required" };
  }

  const parsed = updateRoleSchema.safeParse({ userId, role });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  if (parsed.data.userId === currentUser.id && parsed.data.role !== Role.ADMIN) {
    return { error: "You can't change your own role." };
  }

  await prisma.user.update({
    where: { id: parsed.data.userId },
    data: { role: parsed.data.role },
  });

  revalidatePath("/admin/members");
  return { success: true };
}

const memberSchema = z.object({
  userId: z.string().uuid(),
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be 100 characters or fewer"),
  homeAddress: z.string().trim().max(300, "Address is too long"),
  discordId: z
    .string()
    .trim()
    .regex(/^(\d{17,20})?$/, "A Discord ID is 17 to 20 digits"),
  /** Set when the address was picked from the suggestions. */
  position: z
    .object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
    .optional(),
});

/** An admin correcting another member's details. Email and sign-in methods stay the member's own. */
export async function updateMemberAction(
  values: z.input<typeof memberSchema>
): Promise<AdminActionResult> {
  const currentUser = await getCurrentUser();
  if (!currentUser || currentUser.role !== Role.ADMIN) {
    return { error: "Forbidden: Admin access required" };
  }

  const parsed = memberSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { userId, name, homeAddress, discordId, position } = parsed.data;

  const member = await prisma.user.findUnique({
    where: { id: userId },
    select: { homeAddress: true },
  });
  if (!member) return { error: "That member no longer exists." };

  // null means the address did not change, so its map position is left alone
  const home =
    position && homeAddress && homeAddress !== member.homeAddress
      ? { address: homeAddress, lat: position.lat, lon: position.lon }
      : await locateAddress(homeAddress || null, member.homeAddress);
  if (home && "error" in home) return { error: home.error! };

  try {
    await prisma.user.update({
      where: { id: userId },
      data: {
        name,
        discordId: discordId || null,
        ...(home && { homeAddress: home.address, homeLat: home.lat, homeLon: home.lon }),
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      return { error: "Another member already has that Discord ID." };
    }
    throw error;
  }

  revalidatePath("/admin/members");
  return { success: true };
}
