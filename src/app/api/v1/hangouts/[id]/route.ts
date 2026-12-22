import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateApi } from "@/lib/api-token";
import { readJson } from "@/lib/api-route";
import { siteUrl } from "@/lib/hangout-discord";
import { deletePastHangout, pastHangoutSchema, replacePastHangout } from "@/lib/past-hangouts";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: "Hangout not found" }, { status: 404 });
const isId = (id: string) => z.string().uuid().safeParse(id).success;

/** Replaces the whole hangout with the body (same shape as create). Only this token's own. */
export async function PUT(request: Request, { params }: Context) {
  const auth = await authenticateApi(request, "hangouts:backfill");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!isId(id)) return notFound();
  const body = await readJson(request, pastHangoutSchema);
  if ("response" in body) return body.response;

  const result = await replacePastHangout(auth.caller, id, body.data);
  if (!result.ok) {
    return result.status === 404
      ? notFound()
      : NextResponse.json(
          { error: result.error, problems: "problems" in result ? result.problems : undefined },
          { status: result.status }
        );
  }
  revalidatePath("/hub");
  revalidatePath(`/hub/hangouts/${id}`);
  revalidatePath("/bucket-list");
  return NextResponse.json({
    id,
    url: `${await siteUrl()}/hub/hangouts/${id}`,
    commutes: result.commutes,
  });
}

export async function DELETE(request: Request, { params }: Context) {
  const auth = await authenticateApi(request, "hangouts:backfill");
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!isId(id) || !(await deletePastHangout(auth.caller, id))) return notFound();
  revalidatePath("/hub");
  revalidatePath("/bucket-list");
  return NextResponse.json({ ok: true });
}
