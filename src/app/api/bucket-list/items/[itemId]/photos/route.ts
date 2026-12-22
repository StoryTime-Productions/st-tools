import { NextResponse } from "next/server";
import { listFolderPhotos } from "@/lib/drive";
import { getCurrentUser } from "@/lib/get-current-user";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The photos in a Done item's Drive folder, for the gallery. Any signed-in member can read them. */
export async function GET(_request: Request, { params }: { params: Promise<{ itemId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { itemId } = await params;
  if (!UUID.test(itemId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const item = await prisma.bucketItem.findUnique({
    where: { id: itemId },
    select: { status: true, driveFolderId: true },
  });
  if (!item || item.status !== "DONE" || !item.driveFolderId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const result = await listFolderPhotos(item.driveFolderId);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
