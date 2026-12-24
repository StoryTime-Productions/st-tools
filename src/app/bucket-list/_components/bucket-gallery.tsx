"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DrivePhoto } from "@/lib/drive";

type Loaded =
  | { state: "loading" }
  | { state: "ok"; photos: DrivePhoto[] }
  | { state: "not-configured" | "not-shared" | "error" };

const MESSAGES = {
  "not-shared": "St-tools can't see this folder yet. Share it with the St-tools service account.",
  "not-configured": "Photos aren't set up on this server yet.",
  error: "Couldn't load the photos. Try again in a moment.",
} as const;

const photoUrl = (id: string, size: "thumb" | "full") =>
  `/api/bucket-list/photos/${id}?size=${size}`;

/** A Done item's Drive photos: a collapsible section, a thumbnail grid, and a lightbox. Loads only when opened. */
export function BucketGallery({
  itemId,
  itemTitle,
  photoCount = null,
}: {
  itemId: string;
  itemTitle: string;
  /** How many photos the folder holds, when the page already looked; shown in the heading. */
  photoCount?: number | null;
}) {
  const [shown, setShown] = useState(false);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [viewing, setViewing] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!shown) return;
    let cancelled = false;
    fetch(`/api/bucket-list/items/${itemId}/photos`)
      .then((response) => (response.ok ? response.json() : { state: "error" }))
      .catch(() => ({ state: "error" }))
      .then((body: Loaded) => {
        if (!cancelled) setLoaded(body);
      });
    return () => {
      cancelled = true;
    };
  }, [shown, itemId, attempt]);

  const photos = loaded.state === "ok" ? loaded.photos : [];
  const current = viewing === null ? null : photos[viewing];
  // the lightbox has no trigger element, so Esc would drop focus on the page; return it to the
  // thumbnail for the photo that was last shown
  const thumbs = useRef<(HTMLButtonElement | null)[]>([]);
  const lastViewed = useRef(0);
  useEffect(() => {
    if (viewing !== null) lastViewed.current = viewing;
  }, [viewing]);

  function step(delta: number) {
    setViewing((index) =>
      index === null ? index : (index + delta + photos.length) % photos.length
    );
  }

  function retry() {
    setLoaded({ state: "loading" });
    setAttempt((n) => n + 1);
  }

  return (
    <Collapsible open={shown} onOpenChange={setShown} className="border-y">
      <h3>
        <CollapsibleTrigger className="group focus-visible:ring-ring/50 flex min-h-11 w-full items-center gap-2 text-sm font-semibold outline-none focus-visible:ring-[3px]">
          <Images aria-hidden="true" className="size-4" />
          {photoCount ? `Photos (${photoCount})` : "Photos"}
          <ChevronDown
            aria-hidden="true"
            className="ml-auto size-4 transition-transform group-data-[state=open]:rotate-180"
          />
        </CollapsibleTrigger>
      </h3>

      <CollapsibleContent className="pb-3">
        <div aria-live="polite">
          {loaded.state === "loading" ? (
            <p className="text-muted-foreground text-sm">Loading photos...</p>
          ) : loaded.state === "ok" ? (
            photos.length === 0 ? (
              <p className="text-muted-foreground text-sm">No photos in the folder yet.</p>
            ) : (
              <ul
                className={photos.length <= 2 ? "grid grid-cols-2 gap-2" : "grid grid-cols-3 gap-2"}
              >
                {photos.map((photo, index) => (
                  <li key={photo.id}>
                    <button
                      type="button"
                      ref={(node) => {
                        thumbs.current[index] = node;
                      }}
                      onClick={() => setViewing(index)}
                      aria-label={`Open photo ${index + 1} of ${photos.length}`}
                      className="bg-muted focus-visible:ring-ring/50 block aspect-square w-full overflow-hidden rounded-xl outline-none focus-visible:ring-[3px]"
                    >
                      {/* streamed through an authenticated route, so next/image can't optimise it */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photoUrl(photo.id, "thumb")}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="space-y-2 text-sm">
              <p role="status">{MESSAGES[loaded.state]}</p>
              {loaded.state === "error" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="max-sm:h-11"
                  onClick={retry}
                >
                  Retry
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </CollapsibleContent>

      <Dialog open={current != null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent
          className="sm:max-w-3xl"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            thumbs.current[lastViewed.current]?.focus();
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") step(-1);
            if (event.key === "ArrowRight") step(1);
          }}
        >
          <DialogHeader>
            <DialogTitle>{itemTitle}</DialogTitle>
            <DialogDescription>
              Photo {(viewing ?? 0) + 1} of {photos.length}
            </DialogDescription>
          </DialogHeader>
          {current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoUrl(current.id, "full")}
              alt={`${itemTitle}, photo ${(viewing ?? 0) + 1} of ${photos.length}`}
              className="max-h-[70dvh] w-full rounded-lg object-contain"
            />
          ) : null}
          {photos.length > 1 ? (
            <div className="flex justify-between gap-2">
              <Button type="button" variant="outline" className="h-11" onClick={() => step(-1)}>
                <ChevronLeft aria-hidden="true" />
                Previous
              </Button>
              <Button type="button" variant="outline" className="h-11" onClick={() => step(1)}>
                Next
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </Collapsible>
  );
}
