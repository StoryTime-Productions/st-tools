import { NextResponse } from "next/server";
import type { ZodType } from "zod";

const MAX_BODY_BYTES = 64 * 1024;

/** Reads a JSON body of at most 64 KB and checks it; the other result is the 400/413 to send. */
export async function readJson<T>(
  request: Request,
  schema: ZodType<T>
): Promise<{ data: T } | { response: NextResponse }> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return { response: NextResponse.json({ error: "Body too large" }, { status: 413 }) };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { response: NextResponse.json({ error: "Body must be JSON" }, { status: 400 }) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      response: NextResponse.json(
        {
          error: "Invalid request",
          problems: parsed.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        { status: 400 }
      ),
    };
  }
  return { data: parsed.data };
}
