"use client";

import { useId, useRef, useState, useTransition } from "react";
import { AlertCircle, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { updatePastEventAction } from "@/app/actions/hangouts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { BucketItemView } from "@/lib/bucket-list-core";

export interface EventMember {
  id: string;
  name: string;
}

/** Adds a guest unless it is blank or already there (names match ignoring case). */
export function withGuest(guests: string[], raw: string) {
  const name = raw.trim();
  if (!name || guests.some((guest) => guest.toLowerCase() === name.toLowerCase())) return guests;
  return [...guests, name];
}

/**
 * An admin's fix-up of a finished event: where it was, a line about it, which members came and
 * which guests. Quiet (nothing goes to Discord) and logged on the timeline. Mounted only while open,
 * so every open starts from what is saved.
 */
export function EditEventDialog({
  item,
  members,
  onOpenChange,
  returnFocusTo,
}: {
  item: BucketItemView;
  members: EventMember[];
  onOpenChange: (open: boolean) => void;
  /** Where focus goes when the dialog closes: the button that opened it. */
  returnFocusTo?: () => HTMLElement | null;
}) {
  const ids = useId();
  const [place, setPlace] = useState(item.place ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [came, setCame] = useState<Set<string>>(
    () => new Set(item.people.flatMap((person) => (person.member && person.id ? [person.id] : [])))
  );
  const [guests, setGuests] = useState(() =>
    item.people.filter((person) => !person.member).map((person) => person.name)
  );
  const [newGuest, setNewGuest] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const guestInput = useRef<HTMLInputElement>(null);

  function toggle(id: string, checked: boolean) {
    setCame((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function addGuest() {
    setGuests(withGuest(guests, newGuest));
    setNewGuest("");
  }

  function removeGuest(name: string) {
    setGuests((current) => current.filter((guest) => guest !== name));
    // the chip that had focus is gone, so keep focus inside the form
    guestInput.current?.focus();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    // a guest typed but not yet added still counts
    const finalGuests = withGuest(guests, newGuest);
    startTransition(async () => {
      const result = await updatePastEventAction({
        itemId: item.id,
        place,
        description,
        memberIds: [...came],
        guests: finalGuests,
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      toast.success("Event updated");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open onOpenChange={(next) => !isPending && onOpenChange(next)}>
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
          <DialogTitle>Edit event</DialogTitle>
          <DialogDescription>
            Where {item.title} was and who came. Nobody is notified, and the change is logged on the
            timeline.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor={`${ids}-place`}>Place</Label>
            <Input
              id={`${ids}-place`}
              value={place}
              onChange={(event) => setPlace(event.target.value)}
              placeholder="Where was it?"
              maxLength={120}
              autoComplete="off"
              aria-describedby={`${ids}-place-help`}
            />
            <p id={`${ids}-place-help`} className="text-muted-foreground text-xs">
              The photo folder in Google Drive is renamed to match.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor={`${ids}-description`}>One line about the day (optional)</Label>
            <Textarea
              id={`${ids}-description`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              rows={2}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm leading-none font-medium">
              Members who came ({came.size})
            </legend>
            <p className="text-muted-foreground text-xs">
              Anyone you leave unticked is recorded as not there.
            </p>
            <ul className="max-h-52 divide-y overflow-y-auto rounded-lg border">
              {members.map((member) => (
                <li key={member.id}>
                  <label
                    htmlFor={`${ids}-m-${member.id}`}
                    className="hover:bg-muted/50 flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm md:min-h-9"
                  >
                    <Checkbox
                      id={`${ids}-m-${member.id}`}
                      checked={came.has(member.id)}
                      onCheckedChange={(checked) => toggle(member.id, checked === true)}
                    />
                    <span className="min-w-0 break-words">{member.name}</span>
                  </label>
                </li>
              ))}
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
              <ul className="flex flex-wrap gap-2" aria-label="Guests at this event">
                {guests.map((name) => (
                  <li key={name}>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      aria-label={`Remove guest ${name}`}
                      onClick={() => removeGuest(name)}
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

          {error ? (
            <p role="alert" className="text-destructive flex items-start gap-2 text-sm">
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}

          <DialogFooter
            showCloseButton
            className="bg-background sticky -bottom-6 -mx-6 -mb-6 border-t px-6 py-3 max-sm:flex-row max-sm:pb-[4.5rem] max-sm:[&>button]:flex-1"
          >
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving..." : "Save event"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
