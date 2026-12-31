"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

/** Place inside a card's <Link>: a spinner on the card while the page it opens is still loading. */
export function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      role="status"
      className="bg-background/90 absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border p-2"
    >
      <Loader2 aria-hidden="true" className="size-5 animate-spin" />
      <span className="sr-only">Opening</span>
    </span>
  );
}
