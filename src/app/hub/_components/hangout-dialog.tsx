"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  cancelHangoutAction,
  createHangoutAction,
  updateHangoutAction,
} from "@/app/actions/hangouts";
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
import type { HangoutDetail } from "@/lib/hangouts";
import { useConfirm } from "@/components/ui/confirm-dialog";

type EditableHangout = Pick<HangoutDetail, "id" | "title" | "description" | "discordThreadUrl">;

/** A To do item a hangout can be made from. */
export interface PlannableItem {
  id: string;
  title: string;
  notes: string | null;
  detail: string;
}

interface HangoutDialogProps {
  /** Editing this hangout; leave out to create one. */
  hangout?: EditableHangout;
  /** Create mode: the To do items to pick from. */
  items?: PlannableItem[];
  /** Create mode: start with this item picked (the dialog is then opened from the item itself). */
  initialItemId?: string;
  /** Controlled open state, for a dialog opened from a menu; the trigger button is then hidden. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function HangoutDialog({
  hangout,
  items = [],
  initialItemId,
  open: controlledOpen,
  onOpenChange,
}: HangoutDialogProps) {
  const router = useRouter();
  const [ownOpen, setOwnOpen] = useState(false);
  const controlled = controlledOpen !== undefined;
  const open = controlled ? controlledOpen : ownOpen;
  const setOpen = (next: boolean) => {
    if (!controlled) setOwnOpen(next);
    onOpenChange?.(next);
  };
  const initialItem = items.find((item) => item.id === initialItemId);
  const [itemId, setItemId] = useState(initialItem?.id ?? "");
  const [title, setTitle] = useState(hangout?.title ?? initialItem?.title ?? "");
  const [description, setDescription] = useState(hangout?.description ?? initialItem?.notes ?? "");
  const [threadUrl, setThreadUrl] = useState(hangout?.discordThreadUrl ?? "");
  const [isPending, startTransition] = useTransition();

  function reset() {
    setItemId(initialItem?.id ?? "");
    setTitle(hangout?.title ?? initialItem?.title ?? "");
    setDescription(hangout?.description ?? initialItem?.notes ?? "");
    setThreadUrl(hangout?.discordThreadUrl ?? "");
  }

  /** Picking an item starts the title and description from it, unless they were already typed over. */
  function pickItem(id: string) {
    const previous = items.find((item) => item.id === itemId);
    const next = items.find((item) => item.id === id);
    setItemId(id);
    if (!next) return;
    if (!title.trim() || title === previous?.title) setTitle(next.title);
    if (!description.trim() || description === (previous?.notes ?? "")) {
      setDescription(next.notes ?? "");
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      title,
      description: description.trim() || null,
      discordThreadUrl: threadUrl.trim() || null,
    };

    startTransition(async () => {
      const result = hangout
        ? await updateHangoutAction({ ...values, hangoutId: hangout.id })
        : await createHangoutAction({ ...values, bucketItemId: itemId });
      if ("error" in result) {
        toast.error(result.error);
        return;
      }

      toast.success(hangout ? "Hangout updated" : "Hangout created");
      setOpen(false);
      if ("hangoutId" in result) {
        reset();
        router.push(`/hub/hangouts/${result.hangoutId}`);
      }
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !isPending) reset();
        setOpen(next);
      }}
    >
      {controlled ? null : (
        <DialogTrigger asChild>
          {hangout ? (
            <Button className="gap-2 max-sm:h-11">
              <Pencil className="size-4" />
              Edit hangout
            </Button>
          ) : (
            <Button className="gap-2 max-sm:h-11 max-sm:w-full">
              <Plus className="size-4" />
              New hangout
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{hangout ? "Edit hangout" : "Create a hangout"}</DialogTitle>
          <DialogDescription>
            {hangout
              ? "Title, description and Discord thread."
              : "Made from a bucket-list item. It opens for availability; the date is set at lock-in."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {hangout ? null : (
            <div className="space-y-2">
              <Label htmlFor="hangout-item">Bucket-list item</Label>
              {items.length === 0 ? (
                <p className="text-muted-foreground text-sm leading-6">
                  Nothing on the To do list to plan.{" "}
                  <Link href="/bucket-list" className="underline underline-offset-4">
                    Add an item first.
                  </Link>
                </p>
              ) : (
                <Select value={itemId} onValueChange={pickItem}>
                  <SelectTrigger id="hangout-item" className="w-full max-sm:h-11">
                    <SelectValue placeholder="Pick an item" />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.title}
                        {item.detail ? ` · ${item.detail}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="hangout-title">Title</Label>
            <Input
              id="hangout-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Beach day"
              maxLength={120}
              autoFocus={Boolean(hangout)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hangout-description">Description</Label>
            <Textarea
              id="hangout-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What's the plan?"
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hangout-thread">Discord thread link</Label>
            <Input
              id="hangout-thread"
              type="url"
              value={threadUrl}
              onChange={(event) => setThreadUrl(event.target.value)}
              placeholder="https://discord.com/channels/..."
            />
          </div>

          {!hangout && items.length > 0 && !itemId ? (
            <p className="text-muted-foreground pb-8 text-sm">Pick an item to continue.</p>
          ) : null}

          <DialogFooter
            showCloseButton
            className="bg-background before:from-background sticky bottom-0 -mx-6 -mb-6 border-t px-6 py-4 before:pointer-events-none before:absolute before:inset-x-0 before:-top-8 before:h-8 before:bg-gradient-to-t before:to-transparent"
          >
            <Button
              type="submit"
              disabled={isPending || title.trim().length === 0 || (!hangout && !itemId)}
            >
              {isPending ? "Saving..." : hangout ? "Save changes" : "Create hangout"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CancelHangoutButton({ hangoutId, title }: { hangoutId: string; title: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirm, confirmDialog] = useConfirm();

  async function handleCancel() {
    const ok = await confirm("The hangout is kept as a record.", {
      title: `Cancel "${title}"?`,
      confirmLabel: "Cancel hangout",
      cancelLabel: "Keep it",
    });
    if (!ok) return;

    startTransition(async () => {
      const result = await cancelHangoutAction(hangoutId);
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      toast.success("Hangout cancelled");
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="max-sm:h-11"
        onClick={handleCancel}
        disabled={isPending}
      >
        <Ban className="size-4" />
        Cancel hangout
      </Button>
      {confirmDialog}
    </>
  );
}
