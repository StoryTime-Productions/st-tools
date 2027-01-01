"use client";

import { useId, useState, useTransition } from "react";
import { AlertCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { saveBucketItemAction, setCardPhotoAction } from "@/app/actions/bucket-list";
import { CardPhotoPicker } from "@/app/bucket-list/_components/card-photo-picker";
import {
  cameOf,
  guestsOf,
  TagFields,
  WhoCameFields,
  withGuest,
  withTag,
  type EventMember,
  type GuestRow,
} from "@/app/bucket-list/_components/item-fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_BUCKET_NOTES,
  MAX_BUCKET_TITLE,
  MAX_SEASON_YEAR,
  MIN_SEASON_YEAR,
  type BucketItemView,
  type BucketSeason,
} from "@/lib/bucket-list-core";

export type { EventMember };

const NO_SEASON = "none";
const SEASON_OPTIONS: ReadonlyArray<{ value: BucketSeason; label: string }> = [
  { value: "SPRING", label: "Spring" },
  { value: "SUMMER", label: "Summer" },
  { value: "FALL", label: "Fall" },
  { value: "WINTER", label: "Winter" },
];

/** "1:00 p.m." for a start like "21:25" plus 155 minutes, with "(next day)" once it passes midnight. */
export function endTime(start: string, minutes: number) {
  const [hours, mins] = start.split(":").map(Number);
  const total = hours * 60 + mins + minutes;
  const clock = new Date(Date.UTC(2000, 0, 1, 0, total % 1440)).toLocaleTimeString("en-CA", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  });
  return total >= 1440 ? `${clock} (next day)` : clock;
}

interface BucketItemDialogProps {
  /** Set by the hangout page, where a finished event also picks its card photo. */
  onHangoutPage?: boolean;
  /** Present when editing; absent for the "Add an item" button, which brings its own trigger. */
  item?: BucketItemView;
  /** Every member, for an admin: lets a finished event's guest list be corrected. */
  members?: EventMember[] | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where focus goes when the dialog closes, when it has no trigger of its own. */
  returnFocusTo?: () => HTMLElement | null;
}

/**
 * The one editor for a bucket-list item. A plain idea has a title, notes, season and tags. Once
 * it has a hangout the same window also edits the hangout: its name, description and place, and for
 * a finished event when it ran, who came and how each got there. Event changes are quiet (nothing
 * goes to Discord) and are logged on the timeline. Mounted only while open when editing.
 */
export function BucketItemDialog({
  item,
  members = null,
  open: controlledOpen,
  onOpenChange,
  returnFocusTo,
  onHangoutPage = false,
}: BucketItemDialogProps) {
  const ids = useId();
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const [title, setTitle] = useState(item?.title ?? "");
  const [notes, setNotes] = useState(item?.description ?? item?.notes ?? "");
  const [place, setPlace] = useState(item?.place ?? "");
  const [season, setSeason] = useState<string>(item?.season ?? NO_SEASON);
  const [year, setYear] = useState(item?.seasonYear ? String(item.seasonYear) : "");
  const [tags, setTags] = useState<string[]>(item?.tags ?? []);
  const [newTag, setNewTag] = useState("");
  const [cardPhoto, setCardPhoto] = useState(item?.coverFileId ?? null);
  const [startTime, setStartTime] = useState(item?.eventStart ?? "");
  const [minutes, setMinutes] = useState(item?.eventMinutes ? String(item.eventMinutes) : "");
  const [came, setCame] = useState<Map<string, string>>(() => cameOf(item));
  const [guests, setGuests] = useState<GuestRow[]>(() => guestsOf(item));
  const [newGuest, setNewGuest] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // a Done item's season and year follow the day it happened, and its photos folder is the app's
  const done = item?.status === "DONE";
  const hasHangout = Boolean(item?.hangoutId);
  // when it ran and who came can only be corrected on a finished event, by an admin
  const editsEvent = done && hasHangout && members !== null;

  function reset() {
    setTitle(item?.title ?? "");
    setNotes(item?.description ?? item?.notes ?? "");
    setPlace(item?.place ?? "");
    setSeason(item?.season ?? NO_SEASON);
    setYear(item?.seasonYear ? String(item.seasonYear) : "");
    setTags(item?.tags ?? []);
    setNewTag("");
    setStartTime(item?.eventStart ?? "");
    setMinutes(item?.eventMinutes ? String(item.eventMinutes) : "");
    setCame(cameOf(item));
    setGuests(guestsOf(item));
    setNewGuest("");
    setError(null);
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    if (next) reset();
    setInnerOpen(next);
    onOpenChange?.(next);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const hasSeason = season !== NO_SEASON;
    // a tag typed but not yet added still counts
    const finalTags = withTag(tags, newTag);
    const finalGuests = withGuest(guests, newGuest);

    startTransition(async () => {
      const result = await saveBucketItemAction({
        id: item?.id,
        title,
        notes,
        season: !done && hasSeason ? season : null,
        seasonYear: !done && hasSeason && year.trim() !== "" ? Number(year) : null,
        tags: finalTags,
        ...(hasHangout ? { place } : {}),
        ...(editsEvent
          ? {
              event: {
                ...(startTime ? { startTime } : {}),
                ...(minutes.trim() !== "" ? { minutes: Number(minutes) } : {}),
                members: [...came].map(([userId, note]) => ({ userId, note })),
                guests: finalGuests,
              },
            }
          : {}),
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      if (item && cardPhoto !== item.coverFileId) {
        const pinned = await setCardPhotoAction(item.id, cardPhoto);
        if ("error" in pinned) {
          setError(pinned.error);
          return;
        }
      }
      toast.success(item ? "Saved" : "Item added");
      setInnerOpen(false);
      onOpenChange?.(false);
    });
  }

  const length = Number(minutes);
  const ends =
    startTime && Number.isInteger(length) && length > 0 ? endTime(startTime, length) : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {item ? null : (
        <DialogTrigger asChild>
          <Button type="button" className="gap-2">
            <Plus aria-hidden="true" className="size-4" />
            Add an item
          </Button>
        </DialogTrigger>
      )}

      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          // on a touch screen, focusing the first field would pop the keyboard up at once
          if (window.matchMedia?.("(pointer: coarse)").matches) {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocusTo?.();
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {!item ? "Add to Touching Grass" : hasHangout ? "Edit hangout" : "Edit"}
          </DialogTitle>
          <DialogDescription>
            {!item
              ? "Anyone in the group can add one. An admin turns it into a hangout."
              : hasHangout
                ? "Nobody is notified. Changes are logged on the timeline."
                : "Only you and admins can change this item."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor={`${ids}-title`}>Title</Label>
            <Input
              id={`${ids}-title`}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Overnight camping at Mont-Tremblant"
              maxLength={MAX_BUCKET_TITLE}
              autoComplete="off"
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor={`${ids}-notes`}>Description (optional)</Label>
            <Textarea
              id={`${ids}-notes`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={MAX_BUCKET_NOTES}
              rows={3}
            />
          </div>

          {hasHangout ? (
            <div className="space-y-2">
              <Label htmlFor={`${ids}-place`}>Place</Label>
              <Input
                id={`${ids}-place`}
                value={place}
                onChange={(event) => setPlace(event.target.value)}
                placeholder="Where is it?"
                maxLength={120}
                autoComplete="off"
                aria-describedby={`${ids}-place-help`}
              />
              <p id={`${ids}-place-help`} className="text-muted-foreground text-xs">
                The photo folder in Google Drive is renamed to match.
              </p>
            </div>
          ) : null}

          {editsEvent ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor={`${ids}-start`}>Started at</Label>
                <Input
                  id={`${ids}-start`}
                  type="time"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${ids}-minutes`}>Length (minutes)</Label>
                <Input
                  id={`${ids}-minutes`}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1440}
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                  placeholder="155"
                />
              </div>
              {ends ? (
                <p className="text-muted-foreground col-span-2 -mt-1 text-xs">Ends at {ends}</p>
              ) : null}
            </div>
          ) : null}

          {done ? (
            <p className="text-muted-foreground text-sm">
              The season and the photos folder are set by the app from when the hangout happened.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor={`${ids}-season`}>Season (optional)</Label>
                <Select
                  value={season}
                  onValueChange={(next) => {
                    setSeason(next);
                    if (next === NO_SEASON) setYear("");
                  }}
                >
                  <SelectTrigger id={`${ids}-season`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_SEASON}>No season</SelectItem>
                    {SEASON_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${ids}-year`}>Year (optional)</Label>
                <Input
                  id={`${ids}-year`}
                  type="number"
                  inputMode="numeric"
                  min={MIN_SEASON_YEAR}
                  max={MAX_SEASON_YEAR}
                  value={year}
                  onChange={(event) => setYear(event.target.value)}
                  disabled={season === NO_SEASON}
                  placeholder={season === NO_SEASON ? "Pick a season" : "2027"}
                />
              </div>
            </div>
          )}

          <TagFields tags={tags} setTags={setTags} newTag={newTag} setNewTag={setNewTag} />

          {editsEvent ? (
            <WhoCameFields
              members={members ?? []}
              came={came}
              setCame={setCame}
              guests={guests}
              setGuests={setGuests}
              newGuest={newGuest}
              setNewGuest={setNewGuest}
            />
          ) : null}

          {onHangoutPage && item && done && item.driveFolderId ? (
            <CardPhotoPicker itemId={item.id} value={cardPhoto} onChange={setCardPhoto} />
          ) : null}

          {error ? (
            <p
              id={`${ids}-error`}
              role="alert"
              className="text-destructive flex items-start gap-2 text-sm"
            >
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}

          <DialogFooter
            showCloseButton
            className="bg-background sticky -bottom-6 -mx-6 -mb-6 border-t px-6 py-3 max-sm:flex-row max-sm:pb-[4.5rem] max-sm:[&>button]:flex-1"
          >
            <Button type="submit" disabled={isPending || title.trim().length === 0}>
              {isPending ? "Saving..." : item ? "Save changes" : "Add item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
