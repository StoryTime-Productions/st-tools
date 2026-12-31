"use client";

import { useEffect, useId, useState } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { DrivePhoto } from "@/lib/drive";
import { cn } from "@/lib/utils";

type Loaded =
  | { state: "loading" }
  | { state: "ok"; photos: DrivePhoto[] }
  | { state: "not-configured" | "not-shared" | "error" };

const AUTOMATIC = "automatic";

const MESSAGES = {
  loading: "Loading photos...",
  "not-shared": "St-tools can't see the photo folder yet.",
  "not-configured": "Photos aren't set up on this server.",
  error: "Couldn't load the photos.",
} as const;

/** Which of the folder's photos is on the card in the list. */
export function CardPhotoPicker({
  itemId,
  value,
  onChange,
}: {
  itemId: string;
  /** The pinned photo, or null for the first one in the folder. */
  value: string | null;
  onChange: (photoId: string | null) => void;
}) {
  const ids = useId();
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

  useEffect(() => {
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
  }, [itemId]);

  const photos = loaded.state === "ok" ? loaded.photos : [];

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Card photo</legend>
      {loaded.state !== "ok" ? (
        <p role="status" className="text-muted-foreground text-sm">
          {MESSAGES[loaded.state]}
        </p>
      ) : photos.length === 0 ? (
        <p className="text-muted-foreground text-sm">No photos in the folder yet.</p>
      ) : (
        <RadioGroup
          aria-label="Card photo"
          value={value ?? AUTOMATIC}
          onValueChange={(next) => onChange(next === AUTOMATIC ? null : next)}
          className="gap-2"
        >
          <label htmlFor={`${ids}-auto`} className="flex min-h-11 items-center gap-2 text-sm">
            <RadioGroupItem id={`${ids}-auto`} value={AUTOMATIC} />
            First photo in the folder
          </label>
          <div className="grid max-h-80 auto-rows-max grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-4">
            {photos.map((photo, index) => (
              <label
                key={photo.id}
                className={cn(
                  "bg-muted relative block aspect-square cursor-pointer overflow-hidden rounded-xl",
                  "has-focus-visible:ring-ring/50 has-focus-visible:ring-[3px]",
                  value === photo.id && "ring-primary ring-2"
                )}
              >
                {/* streamed through an authenticated route, so next/image can't optimise it */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/bucket-list/photos/${photo.id}?size=thumb`}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover"
                />
                <RadioGroupItem
                  value={photo.id}
                  aria-label={`Photo ${index + 1} of ${photos.length}`}
                  className="bg-background absolute top-1.5 left-1.5"
                />
              </label>
            ))}
          </div>
        </RadioGroup>
      )}
    </fieldset>
  );
}
