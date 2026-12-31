"use client";

import { LinkPending } from "@/components/link-pending";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Circle,
  MapPin,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { deleteBucketItemAction } from "@/app/actions/bucket-list";
import type { BucketViewer } from "@/app/bucket-list/_components/bucket-list-view";
import {
  BucketItemDialog,
  type EventMember,
} from "@/app/bucket-list/_components/bucket-item-dialog";
import { DoneCard } from "@/app/bucket-list/_components/done-card";
import { HangoutDialog } from "@/app/hub/_components/hangout-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  canManageItem,
  slotDateLabel,
  statusLabel,
  type BucketItemView,
  type BucketStatus,
} from "@/lib/bucket-list-core";
import { formatDeadline, projectInitials } from "@/lib/hub-format";
import { cn } from "@/lib/utils";

const STATUS_ICON: Record<BucketStatus, typeof Circle> = {
  TODO: Circle,
  IN_PLAN: CalendarClock,
  DONE: CheckCircle2,
};

// an ended hangout stays in In plan until the bot moves it to Done
const PHASE_LABEL = {
  COLLECTING: "Collecting availability",
  SCHEDULED: "Scheduled",
  SETTLING_UP: "Settling up",
  DONE: "Done",
};

function answerBy(item: BucketItemView) {
  const deadline = item.hangoutState?.deadline;
  return deadline ? `Answer by ${formatDeadline(deadline)}` : "No date yet";
}

export function BucketItemCard({
  item,
  viewer,
  members = null,
}: {
  item: BucketItemView;
  viewer: BucketViewer;
  /** Every member, for an admin, so the one editor can correct a finished event. */
  members?: EventMember[] | null;
}) {
  const [isPending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [brokenCover, setBrokenCover] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  // the menu item that opens the edit dialog or the delete confirm is gone by the time they close
  const menuButton = useRef<HTMLButtonElement>(null);
  const done = item.status === "DONE";
  const canManage = canManageItem(item, viewer);
  // a hangout is edited only on its own page
  const canEdit = canManage && item.hangoutId === null;
  // only an admin turns a To do item into a hangout; nobody moves an item between columns by hand
  const canPlan = viewer.role === "ADMIN" && item.status === "TODO";
  const StatusIcon = STATUS_ICON[item.status];

  function handlePlanOpenChange(open: boolean) {
    setPlanning(open);
    if (!open) requestAnimationFrame(() => menuButton.current?.focus());
  }

  function handleEditOpenChange(open: boolean) {
    setEditing(open);
    if (!open) requestAnimationFrame(() => menuButton.current?.focus());
  }

  async function handleDelete() {
    const withHangout = item.hangoutId
      ? ", along with its hangout and everything on it (availability, rides, costs, timeline). The photo folder in Google Drive is kept"
      : "";
    const confirmed = await confirm(
      `"${item.title}" will be deleted${withHangout}. This can't be undone.`,
      {
        title: "Delete this item?",
        confirmLabel: "Delete",
        destructive: true,
        returnFocusTo: () => menuButton.current,
      }
    );
    if (!confirmed) return;
    startTransition(async () => {
      const result = await deleteBucketItemAction(item.id);
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      toast.success("Item deleted");
    });
  }

  const menu =
    canManage || canPlan ? (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menuButton}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Actions for ${item.title}`}
              disabled={isPending}
              className="size-11 shrink-0 rounded-2xl sm:size-9"
            >
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canPlan ? (
              <DropdownMenuItem className="max-md:min-h-11" onSelect={() => setPlanning(true)}>
                <CalendarPlus aria-hidden="true" />
                Plan a hangout
              </DropdownMenuItem>
            ) : null}
            {canEdit ? (
              <DropdownMenuItem className="max-md:min-h-11" onSelect={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
                Edit
              </DropdownMenuItem>
            ) : null}
            {canManage ? (
              <>
                <DropdownMenuItem
                  variant="destructive"
                  className="max-md:min-h-11"
                  onSelect={handleDelete}
                >
                  <Trash2 aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        {/* mounted only while open, so every open starts from the saved item */}
        {editing ? (
          <BucketItemDialog
            item={item}
            members={members}
            open
            onOpenChange={handleEditOpenChange}
          />
        ) : null}
        {planning ? (
          <HangoutDialog
            open
            onOpenChange={handlePlanOpenChange}
            initialItemId={item.id}
            items={[{ id: item.id, title: item.title, notes: item.notes, detail: "" }]}
          />
        ) : null}
      </>
    ) : null;

  if (done) {
    return (
      <>
        <DoneCard item={item} href={`/bucket-list?item=${item.id}`} actions={menu} />
        {confirmDialog}
      </>
    );
  }

  return (
    <article className="border-border/70 bg-background/85 relative flex flex-wrap items-start gap-1 overflow-hidden rounded-3xl border p-3 pr-2">
      {item.hangoutCoverUrl && !brokenCover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.hangoutCoverUrl}
          alt=""
          onError={() => setBrokenCover(true)}
          className="bg-muted -mx-3 -mt-3 mr-[-0.5rem] mb-1 h-24 w-[calc(100%+1.25rem)] max-w-none object-cover"
        />
      ) : null}
      <div
        className={cn(
          "flex size-11 shrink-0 items-center justify-center sm:size-9",
          "text-muted-foreground"
        )}
      >
        <StatusIcon aria-hidden="true" className="size-5" />
        <span className="sr-only">{statusLabel(item.status)}</span>
      </div>

      <div className="min-w-0 flex-1 space-y-2 py-1.5">
        <h4 className="font-medium break-words">
          <Link
            href={`/bucket-list?item=${item.id}`}
            scroll={false}
            data-item-link={item.id}
            className="focus-visible:ring-ring/50 -mx-1 rounded-md px-1 underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-3xl hover:underline focus-visible:ring-[3px]"
          >
            {item.title}
            <LinkPending />
          </Link>
        </h4>
        {(item.description ?? item.notes) ? (
          <p className="text-sm leading-6 break-words whitespace-pre-line">
            {item.description ?? item.notes}
          </p>
        ) : null}
        {item.hangoutId && item.place ? (
          <p className="text-muted-foreground flex items-center gap-1.5 text-sm break-words">
            <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
            {item.place}
          </p>
        ) : null}
        {item.hangoutId ? (
          <Link
            href={`/hub/hangouts/${item.hangoutId}`}
            className="hover:bg-accent focus-visible:ring-ring/50 relative z-10 -ml-2 flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium break-words underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] md:min-h-0 md:py-0.5"
          >
            <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
            <span className="sr-only">Hangout: </span>
            {item.hangoutSlot ? slotDateLabel(item.hangoutSlot) : answerBy(item)}
            {item.hangoutTitle && item.hangoutTitle !== item.title ? ` · ${item.hangoutTitle}` : ""}
          </Link>
        ) : null}
        {item.hangoutState ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary">{PHASE_LABEL[item.hangoutState.phase]}</Badge>
            {item.hangoutState.deadlinePassed ? (
              <Badge variant="outline">Deadline passed</Badge>
            ) : null}
          </div>
        ) : null}
        {item.tags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {item.tags.map((tag) => (
              <Badge key={tag} variant="outline">
                {tag}
              </Badge>
            ))}
          </div>
        ) : null}
        <p className="text-muted-foreground flex items-center gap-2 text-xs">
          <Avatar className="size-5">
            <AvatarFallback className="text-[9px]">
              {projectInitials(item.suggestedByName ?? "?")}
            </AvatarFallback>
          </Avatar>
          <span>{item.suggestedByName ?? "Someone"}</span>
        </p>
      </div>

      <div className="relative z-10">{menu}</div>
      {confirmDialog}
    </article>
  );
}
