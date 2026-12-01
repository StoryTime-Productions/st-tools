import { NextResponse } from "next/server";
import { isDriveId } from "@/lib/drive-core";
import { fetchPhoto, getPhotoInfo } from "@/lib/drive";
import { getCurrentUser } from "@/lib/get-current-user";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * One photo from a Done item's Drive folder, streamed through the member session so the Drive
 * link never reaches the page. Only files whose parent is a linked folder are served.
 */
export async function GET(request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { fileId } = await params;
  if (!isDriveId(fileId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const size = new URL(request.url).searchParams.get("size") === "full" ? "full" : "thumb";

  const info = await getPhotoInfo(fileId);
  if (!info?.parents?.length) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const linked = await prisma.bucketItem.findFirst({
    where: { status: "DONE", driveFolderId: { in: info.parents } },
    select: { id: true },
  });
  if (!linked) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const upstream = await fetchPhoto(info, size);
  if (!upstream) return NextResponse.json({ error: "Photo unavailable" }, { status: 502 });

  return new Response(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? info.mimeType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
