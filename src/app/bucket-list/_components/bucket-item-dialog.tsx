"use client";

import { useId, useRef, useState, useTransition } from "react";
import { AlertCircle, Plus, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { saveBucketItemAction, setCardPhotoAction } from "@/app/actions/bucket-list";
import { CardPhotoPicker } from "@/app/bucket-list/_components/card-photo-picker";
import { updateHangoutAction } from "@/app/actions/hangouts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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

export interface EventMember {
  id: string;
  name: string;
}

const NO_SEASON = "none";
const SEASON_OPTIONS: ReadonlyArray<{ value: BucketSeason; label: string }> = [
  { value: "SPRING", label: "Spring" },
  { value: "SUMMER", label: "Summer" },
  { value: "FALL", label: "Fall" },
  { value: "WINTER", label: "Winter" },
];

/** The list with one more tag typed by a member; blank and same-name-in-any-case tags are ignored. */
function withTag(tags: string[], raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name === "" || tags.some((tag) => tag.toLowerCase() === name.toLowerCase())) return tags;
  return [...tags, name];
}

interface GuestRow {
  name: string;
  note: string;
}

/** Adds a guest unless it is blank or already there (names match ignoring case). */
export function withGuest(guests: GuestRow[], raw: string) {
  const name = raw.trim();
  if (!name || guests.some((guest) => guest.name.toLowerCase() === name.toLowerCase())) {
    return guests;
  }
  return [...guests, { name, note: "" }];
}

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
  /** The hangout's Discord thread link. Given (even empty) by the hangout page, which can change it. */
  threadUrl?: string;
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
  threadUrl,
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
  const [thread, setThread] = useState(threadUrl ?? "");
  const [cardPhoto, setCardPhoto] = useState(item?.coverFileId ?? null);
  const [startTime, setStartTime] = useState(item?.eventStart ?? "");
  const [minutes, setMinutes] = useState(item?.eventMinutes ? String(item.eventMinutes) : "");
  const [came, setCame] = useState<Map<string, string>>(() => cameOf(item));
  const [guests, setGuests] = useState<GuestRow[]>(() => guestsOf(item));
  const [newGuest, setNewGuest] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const tagInput = useRef<HTMLInputElement>(null);
  const guestInput = useRef<HTMLInputElement>(null);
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

  function removeTag(name: string) {
    setTags((current) => current.filter((tag) => tag !== name));
    // the chip that had focus is gone, so keep focus inside the form
    tagInput.current?.focus();
  }

  function addTag() {
    setTags(withTag(tags, newTag));
    setNewTag("");
  }

  function toggleMember(id: string, checked: boolean) {
    setCame((current) => {
      const next = new Map(current);
      if (checked) next.set(id, next.get(id) ?? "");
      else next.delete(id);
      return next;
    });
  }

  function addGuest() {
    setGuests(withGuest(guests, newGuest));
    setNewGuest("");
  }

  function removeGuest(name: string) {
    setGuests((current) => current.filter((guest) => guest.name !== name));
    guestInput.current?.focus();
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
      if (item?.hangoutId && threadUrl !== undefined && thread.trim() !== threadUrl) {
        const linked = await updateHangoutAction({
          hangoutId: item.hangoutId,
          title,
          description: notes,
          discordThreadUrl: thread.trim() || null,
        });
        if ("error" in linked) {
          setError(linked.error);
          return;
        }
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

          <fieldset className="space-y-2">
            <legend className="text-sm leading-none font-medium">Tags (optional)</legend>
            <div className="flex gap-2">
              <Input
                ref={tagInput}
                aria-label="New tag"
                value={newTag}
                onChange={(event) => setNewTag(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addTag();
                  }
                }}
                placeholder="Type a tag, press Enter"
                maxLength={40}
                autoComplete="off"
              />
              <Button type="button" variant="outline" onClick={addTag}>
                Add tag
              </Button>
            </div>
            {tags.length > 0 ? (
              <ul className="flex flex-wrap gap-2" aria-label="Tags on this item">
                {tags.map((name) => (
                  <li key={name}>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-label={`Remove tag ${name}`}
                      onClick={() => removeTag(name)}
                      className="rounded-full"
                    >
                      {name}
                      <X aria-hidden="true" className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </fieldset>

          {editsEvent ? (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm leading-none font-medium">
                  Members who came ({came.size})
                </legend>
                <p className="text-muted-foreground text-xs">
                  Anyone you leave unticked is recorded as not there. Add how someone got there and
                  back under their name.
                </p>
                <ul className="divide-y rounded-lg border">
                  {(members ?? []).map((member) => {
                    const here = came.has(member.id);
                    return (
                      <li key={member.id} className="space-y-2 px-3 py-2">
                        <label
                          htmlFor={`${ids}-m-${member.id}`}
                          className="flex min-h-11 cursor-pointer items-center gap-3 text-sm md:min-h-9"
                        >
                          <Checkbox
                            id={`${ids}-m-${member.id}`}
                            checked={here}
                            onCheckedChange={(checked) => toggleMember(member.id, checked === true)}
                          />
                          <span className="min-w-0 break-words">{member.name}</span>
                        </label>
                        {here ? (
                          <Input
                            aria-label={`How ${member.name} got there and back`}
                            value={came.get(member.id) ?? ""}
                            onChange={(event) =>
                              setCame((current) =>
                                new Map(current).set(member.id, event.target.value)
                              )
                            }
                            placeholder="How they got there and back"
                            className="max-md:h-11"
                            maxLength={300}
                            autoComplete="off"
                          />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm leading-none font-medium">Guests (not members)</legend>
                <div className="flex gap-2">
                  <Input
                    ref={guestInput}
                    aria-label="New guest"
                    value={newGuest}
                    onChange={(event) => setNewGuest(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addGuest();
                      }
                    }}
                    placeholder="Guest name"
                    maxLength={80}
                    autoComplete="off"
                  />
                  <Button type="button" variant="outline" onClick={addGuest} className="shrink-0">
                    <UserPlus aria-hidden="true" className="size-4" />
                    Add guest
                  </Button>
                </div>
                {guests.length > 0 ? (
                  <ul className="divide-y rounded-lg border" aria-label="Guests at this event">
                    {guests.map((guest) => (
                      <li key={guest.name} className="space-y-2 px-3 py-2">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 break-words">{guest.name}</span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-9 shrink-0 max-md:size-11"
                            aria-label={`Remove guest ${guest.name}`}
                            onClick={() => removeGuest(guest.name)}
                          >
                            <X aria-hidden="true" className="size-4" />
                          </Button>
                        </div>
                        <Input
                          aria-label={`How ${guest.name} got there and back`}
                          value={guest.note}
                          onChange={(event) =>
                            setGuests((current) =>
                              current.map((row) =>
                                row.name === guest.name ? { ...row, note: event.target.value } : row
                              )
                            )
                          }
                          placeholder="How they got there and back"
                          className="max-md:h-11"
                          maxLength={300}
                          autoComplete="off"
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </fieldset>
            </>
          ) : null}

          {threadUrl !== undefined && item && done && item.driveFolderId ? (
            <CardPhotoPicker itemId={item.id} value={cardPhoto} onChange={setCardPhoto} />
          ) : null}

          {threadUrl !== undefined ? (
            <div className="space-y-2">
              <Label htmlFor={`${ids}-thread`}>Discord thread link</Label>
              <Input
                id={`${ids}-thread`}
                type="url"
                value={thread}
                onChange={(event) => setThread(event.target.value)}
                placeholder="https://discord.com/channels/..."
              />
            </div>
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

/** Member ids who came, each with their saved travel note. */
function cameOf(item?: BucketItemView) {
  return new Map(
    (item?.people ?? []).flatMap((person) =>
      person.member && person.id ? [[person.id, person.note ?? ""] as const] : []
    )
  );
}

function guestsOf(item?: BucketItemView): GuestRow[] {
  return (item?.people ?? [])
    .filter((person) => !person.member)
    .map((person) => ({ name: person.name, note: person.note ?? "" }));
}
