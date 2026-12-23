import { BucketListView } from "@/app/bucket-list/_components/bucket-list-view";
import { BUCKET_STATUSES } from "@/lib/bucket-list-core";
import { getBucketList, withPhotoCovers } from "@/lib/bucket-list";
import { getCurrentUser } from "@/lib/get-current-user";
import { getItemTimeline } from "@/lib/hangout-timeline";
import { getMemberOptions } from "@/lib/hangouts";

export default async function BucketListPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string }>;
}) {
  const user = await getCurrentUser();
  // layout.tsx redirects signed-out visitors; this only narrows the type
  if (!user) return null;

  const grouped = await withPhotoCovers(await getBucketList());
  const { item: itemId } = await searchParams;
  const open = itemId
    ? BUCKET_STATUSES.flatMap((status) => grouped[status]).find((item) => item.id === itemId)
    : undefined;
  // only an admin can edit a finished event, so only then is the member list needed
  const editable = user.role === "ADMIN" && open?.status === "DONE" && open.hangoutId !== null;
  const modal = open
    ? {
        item: open,
        timeline: await getItemTimeline(open.id),
        members: editable ? await getMemberOptions() : null,
      }
    : null;

  return (
    <BucketListView
      grouped={grouped}
      viewer={{ id: user.id, role: user.role }}
      modal={modal}
      missingItem={Boolean(itemId) && !open}
    />
  );
}
