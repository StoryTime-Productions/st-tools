"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import {
  BucketItemDialog,
  type EventMember,
} from "@/app/bucket-list/_components/bucket-item-dialog";
import { Button } from "@/components/ui/button";
import type { BucketItemView } from "@/lib/bucket-list-core";

/** The one editor on the hangout page, before and after it happens. */
export function EditHangoutDetails({
  item,
  members,
  threadUrl,
}: {
  item: BucketItemView;
  members: EventMember[];
  threadUrl: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  return (
    <>
      <Button ref={button} type="button" variant="outline" onClick={() => setEditing(true)}>
        <Pencil aria-hidden="true" className="size-4" />
        Edit
      </Button>
      {/* mounted only while open, so every open starts from the saved hangout */}
      {editing ? (
        <BucketItemDialog
          item={item}
          members={members}
          threadUrl={threadUrl}
          open
          returnFocusTo={() => button.current}
          onOpenChange={(open) => {
            setEditing(open);
            if (!open) router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
