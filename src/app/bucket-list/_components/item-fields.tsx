"use client";

import { useId, useRef } from "react";
import { UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { BucketItemView } from "@/lib/bucket-list-core";

export interface EventMember {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/** The list with one more tag typed by a member; blank and same-name-in-any-case tags are ignored. */
export function withTag(tags: string[], raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name === "" || tags.some((tag) => tag.toLowerCase() === name.toLowerCase())) return tags;
  return [...tags, name];
}

export interface GuestRow {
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

/** Member ids who came, each with their saved travel note. */
export function cameOf(item?: BucketItemView) {
  return new Map(
    (item?.people ?? []).flatMap((person) =>
      person.member && person.id ? [[person.id, person.note ?? ""] as const] : []
    )
  );
}

export function guestsOf(item?: BucketItemView): GuestRow[] {
  return (item?.people ?? [])
    .filter((person) => !person.member)
    .map((person) => ({ name: person.name, note: person.note ?? "" }));
}

export function TagFields({
  tags,
  setTags,
  newTag,
  setNewTag,
}: {
  tags: string[];
  setTags: React.Dispatch<React.SetStateAction<string[]>>;
  newTag: string;
  setNewTag: (value: string) => void;
}) {
  const tagInput = useRef<HTMLInputElement>(null);

  function removeTag(name: string) {
    setTags((current) => current.filter((tag) => tag !== name));
    // the chip that had focus is gone, so keep focus inside the form
    tagInput.current?.focus();
  }

  function addTag() {
    setTags(withTag(tags, newTag));
    setNewTag("");
  }

  return (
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
  );
}

export function WhoCameFields({
  members,
  came,
  setCame,
  guests,
  setGuests,
  newGuest,
  setNewGuest,
}: {
  members: EventMember[];
  came: Map<string, string>;
  setCame: React.Dispatch<React.SetStateAction<Map<string, string>>>;
  guests: GuestRow[];
  setGuests: React.Dispatch<React.SetStateAction<GuestRow[]>>;
  newGuest: string;
  setNewGuest: (value: string) => void;
}) {
  const ids = useId();
  const guestInput = useRef<HTMLInputElement>(null);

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

  return (
    <>
      <fieldset className="space-y-2">
        <legend className="text-sm leading-none font-medium">Members who came ({came.size})</legend>
        <p className="text-muted-foreground text-xs">
          Anyone you leave unticked is recorded as not there. Add how someone got there and back
          under their name.
        </p>
        <ul className="divide-y rounded-lg border">
          {members.map((member) => {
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
                      setCame((current) => new Map(current).set(member.id, event.target.value))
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
  );
}
