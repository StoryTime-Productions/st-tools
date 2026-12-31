import { ListChecks } from "lucide-react";
import { BucketItemCard } from "@/app/bucket-list/_components/bucket-item-card";
import { BucketItemDialog } from "@/app/bucket-list/_components/bucket-item-dialog";
import { NeedsYou } from "@/app/bucket-list/_components/needs-you";
import { HangoutDialog } from "@/app/hub/_components/hangout-dialog";
import { ItemModal, MissingItemModal } from "@/app/bucket-list/_components/item-modal";
import { Card, CardContent } from "@/components/ui/card";
import {
  BUCKET_STATUSES,
  groupBySeason,
  itemsNeedingYou,
  statusLabel,
  type BucketItemView,
  type BucketStatus,
} from "@/lib/bucket-list-core";
import type { TimelineEntryView } from "@/lib/hangout-timeline-core";

export interface BucketViewer {
  id: string;
  role: "ADMIN" | "MEMBER";
}

const EMPTY_COPY: Record<BucketStatus, { title: string; hint: string }> = {
  TODO: {
    title: "Nothing to do yet",
    hint: "Add the first idea with the button above. An admin plans these into hangouts.",
  },
  IN_PLAN: { title: "Nothing in plan", hint: "Items being planned as a hangout show up here." },
  DONE: { title: "Nothing done yet", hint: "Items land here once their hangout has happened." },
};

function EmptyColumn({ status }: { status: BucketStatus }) {
  const copy = EMPTY_COPY[status];
  return (
    <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
      <CardContent className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <div className="bg-muted flex size-12 items-center justify-center rounded-2xl">
          <ListChecks className="text-muted-foreground size-6" aria-hidden="true" />
        </div>
        <p className="font-medium">{copy.title}</p>
        <p className="text-muted-foreground max-w-xs text-sm leading-6">{copy.hint}</p>
      </CardContent>
    </Card>
  );
}

function SeasonGroups({
  items,
  keepOrder,
  settlingFirst,
  viewer,
  members,
}: {
  items: BucketItemView[];
  keepOrder: boolean;
  settlingFirst: boolean;
  viewer: BucketViewer;
  members: { id: string; name: string }[] | null;
}) {
  const settling = settlingFirst
    ? items.filter((item) => item.hangoutState?.phase === "SETTLING_UP")
    : [];
  const groups = [
    ...(settling.length > 0 ? [{ label: "Settling up", items: settling }] : []),
    ...groupBySeason(
      items.filter((item) => !settling.includes(item)),
      { keepOrder }
    ),
  ];
  // a column with nothing but "No season" keeps the heading for screen readers only
  const unlabelled = groups.length === 1 && groups[0]?.label === "No season";
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <div key={group.label} className="space-y-3">
          <h3
            className={
              unlabelled
                ? "sr-only"
                : "text-muted-foreground after:bg-border flex items-center gap-3 px-1 text-sm font-semibold after:h-px after:flex-1"
            }
          >
            {group.label}
          </h3>
          <ul className="space-y-3">
            {group.items.map((item) => (
              <li key={item.id}>
                <BucketItemCard item={item} viewer={viewer} members={members} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function BucketListView({
  grouped,
  viewer,
  members = null,
  modal = null,
  missingItem = false,
}: {
  grouped: Record<BucketStatus, BucketItemView[]>;
  viewer: BucketViewer;
  /** Every member, given only to an admin: lets the editor correct who came to a finished event. */
  members?: { id: string; name: string }[] | null;
  /** The item named by `?item=` and its timeline; null when no item is open. */
  modal?: {
    item: BucketItemView;
    timeline: TimelineEntryView[];
    cancelled?: { id: string; title: string; startSlot: string | null; createdAt: Date }[];
  } | null;
  /** `?item=` names no item on the list. */
  missingItem?: boolean;
}) {
  const total = BUCKET_STATUSES.reduce((sum, status) => sum + grouped[status].length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Touching Grass</h1>
          <p className="text-muted-foreground text-sm">Things the group wants to do.</p>
        </div>
        <div className="flex gap-2 max-sm:w-full max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1">
          {viewer.role === "ADMIN" && grouped.TODO.length > 0 ? (
            <HangoutDialog
              triggerVariant="outline"
              items={grouped.TODO.map(({ id, title, notes }) => ({
                id,
                title,
                notes,
                detail: "",
              }))}
            />
          ) : null}
          <BucketItemDialog />
        </div>
      </div>

      <NeedsYou items={itemsNeedingYou(grouped)} />

      {total === 0 ? (
        <Card className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardContent className="flex flex-col items-center gap-4 px-6 py-16 text-center">
            <div className="bg-muted flex size-14 items-center justify-center rounded-2xl">
              <ListChecks className="text-muted-foreground size-7" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold tracking-tight">The list is empty</h2>
              <p className="text-muted-foreground max-w-md text-sm leading-6">
                Use Add an item for the first thing the group has always wanted to do.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-10 xl:grid-cols-3 xl:gap-6">
          {BUCKET_STATUSES.map((status) => (
            <section key={status} aria-labelledby={`bucket-${status}`} className="space-y-3">
              <h2
                id={`bucket-${status}`}
                className="flex items-baseline justify-between px-1 text-base font-semibold"
              >
                {statusLabel(status)}
                <span className="text-muted-foreground font-normal">{grouped[status].length}</span>
              </h2>
              {grouped[status].length === 0 ? (
                <EmptyColumn status={status} />
              ) : (
                <SeasonGroups
                  items={grouped[status]}
                  keepOrder={status !== "TODO"}
                  settlingFirst={status === "DONE"}
                  viewer={viewer}
                  members={members}
                />
              )}
            </section>
          ))}
        </div>
      )}
      {modal ? <ItemModal {...modal} viewer={viewer} /> : null}
      {missingItem ? <MissingItemModal /> : null}
    </div>
  );
}
