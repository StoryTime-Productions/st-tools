"use client";

import { useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { saveBucketItemAction } from "@/app/actions/bucket-list";
import {
  cameOf,
  guestsOf,
  withGuest,
  type EventMember,
} from "@/app/bucket-list/_components/item-fields";
import { PersonAvatar } from "@/app/hub/hangouts/[hangoutId]/_components/person-avatar";
import { WhoCameList } from "@/app/hub/hangouts/[hangoutId]/_components/who-came";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { BucketItemView } from "@/lib/bucket-list-core";
import type { WhoCame } from "@/lib/who-came";

/** Who was there; an admin corrects the list, and each travel note, in the same card. */
export function WhoCameEditor({
  data,
  item,
  members,
  cars = [],
  recorded = [],
}: {
  data: WhoCame;
  item: BucketItemView;
  members: EventMember[];
  cars?: { id: string; driver: string }[];
  /** Members' ids and guests' names that already have a car, transit or note. */
  recorded?: string[];
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    // the button has to be showing again before it can take focus
    flushSync(() => setEditing(false));
    editButton.current?.focus();
  };
  return (
    <>
      {editing ? (
        <Form item={item} members={members} cars={cars} recorded={recorded} onClose={close} />
      ) : (
        <WhoCameList data={data} />
      )}
      <Button
        ref={editButton}
        hidden={editing}
        type="button"
        variant="outline"
        className="mt-4 max-sm:h-11"
        onClick={() => setEditing(true)}
      >
        <Pencil aria-hidden="true" className="size-4" />
        Edit who came
      </Button>
    </>
  );
}

function Ticks({
  title,
  people,
  pictured,
}: {
  title: string;
  people: {
    key: string;
    name: string;
    avatarUrl?: string | null;
    here: boolean;
    toggle: (here: boolean) => void;
  }[];
  pictured?: boolean;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-muted-foreground text-sm font-semibold">{title}</legend>
      <ul className="grid list-none gap-x-4 p-0 sm:grid-cols-2">
        {people.map((person) => (
          <li key={person.key}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm md:min-h-9">
              <Checkbox
                checked={person.here}
                onCheckedChange={(checked) => person.toggle(checked === true)}
              />
              {pictured ? <PersonAvatar name={person.name} url={person.avatarUrl} /> : null}
              <span className="min-w-0 break-words">{person.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function Form({
  item,
  members,
  cars,
  recorded,
  onClose,
}: {
  item: BucketItemView;
  members: EventMember[];
  cars: { id: string; driver: string }[];
  recorded: string[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [came, setCame] = useState(() => cameOf(item));
  const [guests, setGuests] = useState(() => guestsOf(item));
  const [newGuest, setNewGuest] = useState("");
  // guests have no "did not come" state: an unticked one is dropped from the record on saving
  const [unticked, setUnticked] = useState<string[]>([]);
  const [isPending, startTransition] = useTransition();
  // how each person without a record travelled: a car's id, or "note" with the words beside it
  const [how, setHow] = useState<Record<string, { car: string; note: string }>>({});
  const before = cameOf(item);
  const unrecorded = [
    ...members
      .filter((member) => came.has(member.id))
      .map((member) => ({
        key: member.id,
        name: member.name,
        joining: !before.has(member.id),
        missing: !recorded.includes(member.id),
      })),
    ...withGuest(guests, newGuest)
      .filter((guest) => !unticked.includes(guest.name))
      .map((guest) => ({
        key: guest.name,
        name: guest.name,
        joining: !guestsOf(item).some((one) => one.name === guest.name),
        missing: !recorded.includes(guest.name),
      })),
  ].filter((person) => person.missing);
  const answer = (key: string) => {
    const given = how[key];
    if (given?.car && given.car !== "note") return { carId: given.car };
    return given?.note.trim() ? { note: given.note.trim() } : {};
  };

  return (
    <form
      aria-label="Edit who came"
      className="space-y-4"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const result = await saveBucketItemAction({
            id: item.id,
            title: item.title,
            notes: item.description ?? item.notes,
            season: null,
            seasonYear: null,
            tags: item.tags,
            event: {
              members: [...came].map(([userId, note]) => ({ userId, note, ...answer(userId) })),
              guests: withGuest(
                guests.filter((guest) => !unticked.includes(guest.name)),
                newGuest
              ).map((guest) => ({ ...guest, ...answer(guest.name) })),
            },
          });
          if ("error" in result) {
            toast.error(result.error);
            return;
          }
          toast.success("Saved");
          onClose();
          router.refresh();
        });
      }}
    >
      <Ticks
        title="ST"
        pictured
        people={members.map((member) => ({
          key: member.id,
          name: member.name,
          avatarUrl: member.avatarUrl,
          here: came.has(member.id),
          toggle: (here: boolean) =>
            setCame((current) => {
              const next = new Map(current);
              if (here) next.set(member.id, next.get(member.id) ?? "");
              else next.delete(member.id);
              return next;
            }),
        }))}
      />
      <Ticks
        title="Others"
        people={guests.map((guest) => ({
          key: guest.name,
          name: guest.name,
          here: !unticked.includes(guest.name),
          toggle: (here: boolean) =>
            setUnticked((current) =>
              here ? current.filter((name) => name !== guest.name) : [...current, guest.name]
            ),
        }))}
      />
      {guests.length > 0 ? (
        <p className="text-muted-foreground text-xs">
          Unticking someone under Others removes them from this hangout.
        </p>
      ) : null}
      <div className="flex gap-2">
        <Input
          aria-label="Someone else who came"
          placeholder="Someone else who came"
          className="max-md:h-11"
          maxLength={80}
          autoComplete="off"
          value={newGuest}
          onChange={(event) => setNewGuest(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            setGuests(withGuest(guests, newGuest));
            setNewGuest("");
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="max-sm:h-11"
          onClick={() => {
            setGuests(withGuest(guests, newGuest));
            setNewGuest("");
          }}
        >
          Add
        </Button>
      </div>
      {unrecorded.length > 0 ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">How they travelled</legend>
          {unrecorded.map((person) => (
            <div key={person.key} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-28 break-words">{person.name}</span>
              <select
                aria-label={`How ${person.name} travelled`}
                required={person.joining}
                className="border-input bg-background min-h-9 rounded-md border px-3 text-sm max-sm:min-h-11"
                value={how[person.key]?.car ?? ""}
                onChange={(event) =>
                  setHow((now) => ({
                    ...now,
                    [person.key]: { note: "", car: event.target.value },
                  }))
                }
              >
                <option value="">{person.joining ? "Choose…" : "Not recorded"}</option>
                {cars.map((car) => (
                  <option key={car.id} value={car.id}>
                    In {car.driver}&apos;s car
                  </option>
                ))}
                <option value="note">Other (write it)</option>
              </select>
              {how[person.key]?.car === "note" ? (
                <Input
                  aria-label={`Travel note for ${person.name}`}
                  placeholder="Lives there, walked, took the bus…"
                  required
                  maxLength={300}
                  className="min-w-40 flex-1 max-md:h-11"
                  value={how[person.key].note}
                  onChange={(event) =>
                    setHow((now) => ({
                      ...now,
                      [person.key]: { car: "note", note: event.target.value },
                    }))
                  }
                />
              ) : null}
            </div>
          ))}
        </fieldset>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="max-sm:h-11" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="max-sm:h-11" disabled={isPending}>
          {isPending ? "Saving..." : "Save who came"}
        </Button>
      </div>
    </form>
  );
}
