import { NextResponse } from "next/server";
import { z } from "zod";
import { recordError } from "@/lib/error-events";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  route: z.string().max(200).optional(),
});

/** Browser errors from the error boundaries. Unauthenticated by design (a crash can happen signed out). */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  await recordError({ source: "client", ...parsed.data });
  return NextResponse.json({ ok: true });
}
