import { NextResponse } from "next/server";
import { authenticateApi } from "@/lib/api-token";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Members by display name, so a caller can check who is on St-tools before adding a hangout. */
export async function GET(request: Request) {
  const auth = await authenticateApi(request, "hangouts:backfill");
  if ("response" in auth) return auth.response;

  const q = new URL(request.url).searchParams.get("q")?.trim().slice(0, 80);
  const people = await prisma.user.findMany({
    where: q ? { name: { contains: q, mode: "insensitive" } } : {},
    orderBy: { name: "asc" },
    take: 100,
    select: { name: true },
  });
  return NextResponse.json({
    people: people.flatMap((person) => (person.name ? [person.name] : [])),
  });
}
