import { NextResponse } from "next/server";
import { z } from "zod";
import { catalog, makeCtx, OpError, runOp } from "@/lib/admin-ops";
import { readJson } from "@/lib/api-route";
import { authenticateApi } from "@/lib/api-token";

export const dynamic = "force-dynamic";

const callSchema = z.strictObject({
  op: z.string().min(1).max(60),
  args: z.record(z.string(), z.unknown()).default({}),
});

/** Every operation with a one-line summary and the JSON shape of its `args`. */
export async function GET(request: Request) {
  const auth = await authenticateApi(request, "hangouts:admin");
  if ("response" in auth) return auth.response;
  return NextResponse.json({ ops: catalog() });
}

/**
 * Runs one operation as the token's owner: `{ "op": "attendance.set", "args": { ... } }`.
 * Answers `{ ok: true, result }`, or `{ error, problems? }` with 404, 409 (needs a human's
 * confirmation) or 422 (the rule that refused it, or people that did not match).
 */
export async function POST(request: Request) {
  const auth = await authenticateApi(request, "hangouts:admin");
  if ("response" in auth) return auth.response;
  const body = await readJson(request, callSchema);
  if ("response" in body) return body.response;

  try {
    const result = await runOp(body.data.op, body.data.args, makeCtx(auth.caller));
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    if (error instanceof OpError) {
      return NextResponse.json(
        { error: error.message, problems: error.problems },
        { status: error.status }
      );
    }
    console.error("admin op failed", body.data.op, error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
