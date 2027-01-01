"use client";

import { useId, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { saveBucketItemAction, setCardPhotoAction } from "@/app/actions/bucket-list";
import { setHangoutTimeAction, updateHangoutAction } from "@/app/actions/hangouts";
import { CardPhotoPicker } from "@/app/bucket-list/_components/card-photo-picker";
import { TagFields, withTag } from "@/app/bucket-list/_components/item-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { BucketItemView } from "@/lib/bucket-list-core";
import { dayLabel, timeLabel } from "@/lib/calendar";

const DAY = { weekday: "long", month: "long", day: "numeric", year: "numeric" } as const;

interface Props {
  hangoutId: string;
  title: string;
  description: string | null;
  /** `YYYY-MM-DDTHH:mm` once a time is locked in. */
  startSlot: string | null;
  /** The linked list item, when the viewer may edit it. */
  item: BucketItemView | null;
  canEdit: boolean;
  cover: React.ReactNode;
  badges: React.ReactNode;
  actions?: React.ReactNode;
}

/** The top of the hangout page; an admin edits the name, description, date and tags right here. */
export function HangoutHeader(props: Props) {
  const { title, description, startSlot, canEdit, cover, badges, actions } = props;
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-4">
          {cover}
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
            {startSlot ? (
              <p className="text-sm font-medium">
                {dayLabel(startSlot.slice(0, 10), DAY)} · {timeLabel(startSlot.slice(11))} EST
              </p>
            ) : null}
            {badges}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit ? (
            <Button
              ref={editButton}
              hidden={editing}
              type="button"
              variant="outline"
              className="max-sm:h-11"
              onClick={() => setEditing(true)}
            >
              <Pencil aria-hidden="true" className="size-4" />
              Edit details
            </Button>
          ) : null}
          {actions}
        </div>
      </div>
      {editing ? (
        <DetailsForm
          {...props}
          onClose={() => {
            // the button has to be showing again before it can take focus
            flushSync(() => setEditing(false));
            editButton.current?.focus();
          }}
        />
      ) : description ? (
        <p className="max-w-3xl text-sm leading-6 whitespace-pre-line">{description}</p>
      ) : null}
    </div>
  );
}

function DetailsForm({
  hangoutId,
  title,
  description,
  startSlot,
  item,
  onClose,
}: Props & { onClose: () => void }) {
  const ids = useId();
  const router = useRouter();
  const [name, setName] = useState(title);
  const [about, setAbout] = useState(description ?? item?.notes ?? "");
  const [date, setDate] = useState(startSlot?.slice(0, 10) ?? "");
  const [time, setTime] = useState(startSlot?.slice(11) ?? "");
  const [tags, setTags] = useState<string[]>(item?.tags ?? []);
  const [newTag, setNewTag] = useState("");
  const [photo, setPhoto] = useState(item?.coverFileId ?? null);
  const [isPending, startTransition] = useTransition();
  const done = item?.status === "DONE";

  async function save() {
    const details = item
      ? await saveBucketItemAction({
          id: item.id,
          title: name,
          notes: about,
          season: done ? null : item.season,
          seasonYear: done ? null : item.seasonYear,
          tags: withTag(tags, newTag),
        })
      : await updateHangoutAction({ hangoutId, title: name, description: about });
    if ("error" in details) return details.error;
    const slot = `${date}T${time}`;
    if (startSlot && slot !== startSlot) {
      const moved = await setHangoutTimeAction(hangoutId, slot);
      if ("error" in moved) return moved.error;
    }
    if (item && photo !== item.coverFileId) {
      const pinned = await setCardPhotoAction(item.id, photo);
      if ("error" in pinned) return pinned.error;
    }
    return null;
  }

  return (
    <form
      aria-label="Edit details"
      className="max-w-3xl space-y-4 rounded-2xl border p-4"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) onClose();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const error = await save();
          if (error) {
            toast.error(error);
            return;
          }
          toast.success("Saved");
          onClose();
          router.refresh();
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor={`${ids}-title`}>Title</Label>
        <Input
          autoFocus
          id={`${ids}-title`}
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${ids}-about`}>Description (optional)</Label>
        <Textarea
          id={`${ids}-about`}
          value={about}
          maxLength={500}
          rows={3}
          onChange={(event) => setAbout(event.target.value)}
        />
      </div>
      {startSlot ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${ids}-date`}>Date</Label>
            <Input
              id={`${ids}-date`}
              type="date"
              required
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${ids}-time`}>Starts (EST)</Label>
            <Input
              id={`${ids}-time`}
              type="time"
              required
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </div>
        </div>
      ) : null}
      {item ? (
        <TagFields tags={tags} setTags={setTags} newTag={newTag} setNewTag={setNewTag} />
      ) : null}
      {item && done && item.driveFolderId ? (
        <CardPhotoPicker itemId={item.id} value={photo} onChange={setPhoto} />
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="max-sm:h-11" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="max-sm:h-11" disabled={isPending || !name.trim()}>
          {isPending ? "Saving..." : "Save details"}
        </Button>
      </div>
    </form>
  );
}
