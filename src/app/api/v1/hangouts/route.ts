import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { authenticateApi } from "@/lib/api-token";
import { readJson } from "@/lib/api-route";
import { siteUrl } from "@/lib/hangout-discord";
import { createPastHangout, listPastHangouts, pastHangoutSchema } from "@/lib/past-hangouts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authenticateApi(request, "hangouts:backfill");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ hangouts: await listPastHangouts(auth.caller) });
}

/** Adds a hangout that already happened. 201 when made, 200 when `key` matched an earlier create. */
export async function POST(request: Request) {
  const auth = await authenticateApi(request, "hangouts:backfill");
  if ("response" in auth) return auth.response;
  const body = await readJson(request, pastHangoutSchema);
  if ("response" in body) return body.response;

  const result = await createPastHangout(auth.caller, body.data);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, problems: result.problems },
      { status: result.status }
    );
  }
  revalidatePath("/hub");
  revalidatePath("/bucket-list");
  return NextResponse.json(
    {
      id: result.id,
      url: `${await siteUrl()}/hub/hangouts/${result.id}`,
      commutes: result.commutes,
    },
    { status: result.created ? 201 : 200 }
  );
}
