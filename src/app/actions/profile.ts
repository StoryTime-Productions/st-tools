"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { pickedHome, suggestAddresses, type GeocodedAddress } from "@/lib/tomtom";

export type ProfileActionResult = { error: string } | { success: true };

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ALLOWED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_BACKGROUND_BYTES = 8 * 1024 * 1024;
const DEFAULT_BACKGROUND_IMAGE_OPACITY = 45;
const DEFAULT_BACKGROUND_IMAGE_STYLE = "STRETCH" as const;
const DEFAULT_BACKGROUND_PATTERN_SCALE = 100;

// ─── Update display name ───────────────────────────────────────────────────────
const profileSchema = z.object({
  name: z.string().min(1, "Name is required").max(100, "Name must be 100 characters or fewer"),
});

export async function updateProfileAction(
  values: z.infer<typeof profileSchema>
): Promise<ProfileActionResult> {
  const parsed = profileSchema.safeParse(values);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  await prisma.user.update({
    where: { id: user.id },
    data: { name: parsed.data.name },
  });

  revalidatePath("/settings/profile");
  return { success: true };
}

// ─── Update home address ──────────────────────────────────────────────────────
export type HomeAddressResult =
  | { error: string }
  | { success: true; address: string | null; located: boolean };

const positionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

/** Matches shown under the home address field while it is being typed. */
export async function suggestAddressesAction(input: string): Promise<GeocodedAddress[]> {
  const parsed = z.string().trim().min(4).max(300).safeParse(input);
  if (!parsed.success) return [];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  return suggestAddresses(parsed.data);
}

/** `picked` is the position of a chosen suggestion, so what was chosen is what gets saved. */
export async function updateHomeAddressAction(
  input: string,
  picked?: z.infer<typeof positionSchema>
): Promise<HomeAddressResult> {
  const parsed = z.string().trim().max(300, "Address is too long").safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const position = positionSchema.optional().safeParse(picked);
  if (!position.success) return { error: "That location isn't valid." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const current = await prisma.user.findUnique({
    where: { id: user.id },
    select: { homeAddress: true, homeLat: true },
  });
  // one saved before it could be placed does not count as unchanged
  const previous = current?.homeLat == null ? null : current.homeAddress;
  const home = pickedHome(parsed.data, previous, position.data);
  if (home && "error" in home) return { error: home.error! };
  if (home) {
    await prisma.user.update({
      where: { id: user.id },
      data: { homeAddress: home.address, homeLat: home.lat, homeLon: home.lon },
    });
  }
  const address = home ? home.address : (current?.homeAddress ?? null);
  const located = (home ? home.lat : current?.homeLat) != null;

  revalidatePath("/settings/profile");
  return { success: true, address, located };
}

// ─── Update appearance ────────────────────────────────────────────────────────
/** An empty value means "use the theme color" (null); a non-empty invalid value is kept so validation rejects it. */
function optionalHexColor(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }

  return normalizeHexColor(value) ?? value;
}

const appearanceSchema = z
  .object({
    primaryColor: z
      .string()
      .regex(HEX_COLOR_PATTERN, "Primary color must be a valid hex color")
      .nullable(),
    secondaryColor: z
      .string()
      .regex(HEX_COLOR_PATTERN, "Secondary color must be a valid hex color")
      .nullable(),
    backgroundMode: z.enum(["NONE", "COLOR", "IMAGE"]),
    backgroundImageStyle: z.enum(["STRETCH", "PATTERN"]),
    backgroundPatternScale: z
      .number()
      .int("Pattern scale must be a whole number")
      .min(10, "Pattern scale must be at least 10")
      .max(300, "Pattern scale must be 300 or less"),
    backgroundColor: z
      .string()
      .regex(HEX_COLOR_PATTERN, "Background color must be a valid hex color")
      .nullable(),
    backgroundImageOpacity: z
      .number()
      .int("Background opacity must be a whole number")
      .min(0, "Background opacity must be at least 0")
      .max(100, "Background opacity must be 100 or less"),
  })
  .superRefine((values, ctx) => {
    if (values.backgroundMode === "COLOR" && !values.backgroundColor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["backgroundColor"],
        message: "Background color must be a valid hex color",
      });
    }
  });

function normalizeHexColor(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  const prefixed = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;

  if (!HEX_COLOR_PATTERN.test(prefixed)) {
    return null;
  }

  if (prefixed.length === 4) {
    return `#${prefixed[1]}${prefixed[1]}${prefixed[2]}${prefixed[2]}${prefixed[3]}${prefixed[3]}`.toLowerCase();
  }

  return prefixed.toLowerCase();
}

function getFileExtension(fileName: string, fallback: string) {
  const extension = fileName.split(".").pop();
  return extension && extension.length > 0 ? extension.toLowerCase() : fallback;
}

function coerceBackgroundOpacity(value: FormDataEntryValue | null): number {
  if (typeof value !== "string") {
    return DEFAULT_BACKGROUND_IMAGE_OPACITY;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return DEFAULT_BACKGROUND_IMAGE_OPACITY;
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_BACKGROUND_IMAGE_OPACITY;
  }

  return Math.max(0, Math.min(100, Math.round(parsed)));
}

function coerceBackgroundPatternScale(value: FormDataEntryValue | null): number {
  if (typeof value !== "string") {
    return DEFAULT_BACKGROUND_PATTERN_SCALE;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return DEFAULT_BACKGROUND_PATTERN_SCALE;
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_BACKGROUND_PATTERN_SCALE;
  }

  return Math.max(10, Math.min(300, Math.round(parsed)));
}

export async function updateAppearanceAction(formData: FormData): Promise<ProfileActionResult> {
  if (!(formData instanceof FormData)) {
    return { error: "Invalid appearance payload." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const primaryColor = optionalHexColor(formData.get("primaryColor"));
  const secondaryColor = optionalHexColor(formData.get("secondaryColor"));

  const modeRaw = formData.get("backgroundMode");
  const backgroundMode =
    modeRaw === "NONE" || modeRaw === "COLOR" || modeRaw === "IMAGE" ? modeRaw : null;

  const backgroundImageStyleRaw = formData.get("backgroundImageStyle");
  const backgroundImageStyle =
    backgroundImageStyleRaw === "STRETCH" || backgroundImageStyleRaw === "PATTERN"
      ? backgroundImageStyleRaw
      : DEFAULT_BACKGROUND_IMAGE_STYLE;

  const backgroundColor = normalizeHexColor(
    typeof formData.get("backgroundColor") === "string"
      ? (formData.get("backgroundColor") as string)
      : null
  );

  const backgroundImageOpacity = coerceBackgroundOpacity(formData.get("backgroundImageOpacity"));
  const backgroundPatternScale = coerceBackgroundPatternScale(
    formData.get("backgroundPatternScale")
  );

  const parsed = appearanceSchema.safeParse({
    primaryColor,
    secondaryColor,
    backgroundMode,
    backgroundImageStyle,
    backgroundPatternScale,
    backgroundColor,
    backgroundImageOpacity,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const currentUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { backgroundImageUrl: true },
  });

  let nextBackgroundImageUrl = currentUser?.backgroundImageUrl ?? null;

  const removeBackgroundImage = formData.get("removeBackgroundImage") === "true";
  if (removeBackgroundImage) {
    nextBackgroundImageUrl = null;
  }

  const backgroundFile = formData.get("backgroundImage");
  if (backgroundFile instanceof File && backgroundFile.size > 0) {
    if (!ALLOWED_IMAGE_MIME.includes(backgroundFile.type)) {
      return { error: "Only JPEG, PNG, WebP and GIF images are allowed" };
    }

    if (backgroundFile.size > MAX_BACKGROUND_BYTES) {
      return { error: "Background image must be smaller than 8 MB" };
    }

    const ext = getFileExtension(backgroundFile.name, "jpg");
    const path = `${user.id}/background.${ext}`;
    const bytes = await backgroundFile.arrayBuffer();

    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(path, bytes, { contentType: backgroundFile.type, upsert: true });

    if (uploadError) {
      return { error: uploadError.message };
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from("avatars").getPublicUrl(path);

    nextBackgroundImageUrl = `${publicUrl}?v=${Date.now()}`;
  }

  if (parsed.data.backgroundMode === "IMAGE" && !nextBackgroundImageUrl) {
    return { error: "Please upload a background image or switch to a different background mode" };
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      primaryColor: parsed.data.primaryColor,
      secondaryColor: parsed.data.secondaryColor,
      backgroundMode: parsed.data.backgroundMode,
      backgroundImageStyle: parsed.data.backgroundImageStyle,
      backgroundPatternScale: parsed.data.backgroundPatternScale,
      backgroundColor: parsed.data.backgroundMode === "COLOR" ? parsed.data.backgroundColor : null,
      backgroundImageUrl:
        parsed.data.backgroundMode === "IMAGE"
          ? nextBackgroundImageUrl
          : parsed.data.backgroundMode === "NONE"
            ? null
            : (currentUser?.backgroundImageUrl ?? null),
      backgroundImageOpacity: parsed.data.backgroundImageOpacity,
    },
  });

  revalidatePath("/settings/profile");
  revalidatePath("/dashboard");
  revalidatePath("/boards");
  revalidatePath("/admin/members");

  return { success: true };
}

// ─── Upload avatar ─────────────────────────────────────────────────────────────
export async function updateAvatarAction(formData: FormData): Promise<ProfileActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const file = formData.get("avatar") as File | null;
  if (!file || file.size === 0) return { error: "No file provided" };
  if (!ALLOWED_IMAGE_MIME.includes(file.type))
    return { error: "Only JPEG, PNG, WebP and GIF images are allowed" };
  if (file.size > MAX_AVATAR_BYTES) return { error: "File must be smaller than 5 MB" };

  const ext = getFileExtension(file.name, "jpg");
  const path = `${user.id}/avatar.${ext}`;
  const bytes = await file.arrayBuffer();

  const { error: uploadError } = await supabase.storage
    .from("avatars")
    .upload(path, bytes, { contentType: file.type, upsert: true });

  if (uploadError) return { error: uploadError.message };

  const {
    data: { publicUrl },
  } = supabase.storage.from("avatars").getPublicUrl(path);

  const cacheBustedAvatarUrl = `${publicUrl}?v=${Date.now()}`;

  await prisma.user.update({
    where: { id: user.id },
    data: { avatarUrl: cacheBustedAvatarUrl },
  });

  revalidatePath("/settings/profile");
  return { success: true };
}

// ─── Discord account link ──────────────────────────────────────────────────────
export async function connectDiscordAction(): Promise<ProfileActionResult> {
  const supabase = await createClient();
  const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const { data, error } = await supabase.auth.linkIdentity({
    provider: "discord",
    options: {
      redirectTo: `${origin}/auth/callback?next=/settings/profile`,
      skipBrowserRedirect: true,
    },
  });
  if (error || !data.url) return { error: error?.message ?? "Could not start Discord linking" };

  redirect(data.url);
}

export async function disconnectDiscordAction(): Promise<ProfileActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const identity = user.identities?.find((item) => item.provider === "discord");
  if (identity) {
    const { error } = await supabase.auth.unlinkIdentity(identity);
    if (error) return { error: error.message };
  }

  await prisma.user.update({ where: { id: user.id }, data: { discordId: null } });
  revalidatePath("/settings/profile");
  return { success: true };
}
