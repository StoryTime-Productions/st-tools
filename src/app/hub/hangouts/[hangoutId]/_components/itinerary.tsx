"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type { StopType } from "@prisma/client";
import {
  addStopAction,
  deleteStopAction,
  moveStopAction,
  updateStopAction,
  type HangoutActionResult,
} from "@/app/actions/hangouts";
import { AddressField } from "@/components/address-field";
import { Button } from "@/components/ui/button";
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
import { estimateCents } from "@/lib/costs";
import type { HangoutStopItem } from "@/lib/hangouts";
import { scheduleStops, timeText } from "@/lib/itinerary";
import type { StopWeather } from "@/lib/weather";
import { WeatherChip } from "@/app/hub/hangouts/[hangoutId]/_components/weather";
import { useConfirm } from "@/components/ui/confirm-dialog";

const STOP_TYPES: Array<[StopType, string]> = [
  ["COMMUTE", "Commute"],
  ["LOCATION", "Location"],
  ["RESTAURANT", "Restaurant"],
  ["POINT_OF_INTEREST", "Point of interest"],
  ["BREAK", "Break"],
];
export interface StopCost {
  id: string;
  title: string;
  amountCents: number;
  /** The item's group; its size sets the "cash each" estimate (G8). */
  participants?: { userId: string }[];
}

const NO_COST = "none";
const TYPE_LABEL = Object.fromEntries(STOP_TYPES) as Record<StopType, string>;

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : "", rest || !hours ? `${rest} min` : ""].filter(Boolean).join(" ");
}

const directionsUrl = (address: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

/** The start time large with the day and AM/PM around it, and the end time at the foot. */
function TimeRail({ start, end }: { start: string; end: string | null }) {
  // "7:00 PM", "Sat 12:00 AM" and "Day 2, 1:00 AM" split up; an offset like "+1:30" does not
  const [, day, clock = start, half] = /^(.*?),? ?(\d{1,2}:\d{2}) ([AP]M)$/.exec(start) ?? [];
  return (
    <div className="flex flex-col items-center border-r px-1 py-4 text-center">
      <span className="sr-only">Starts {start}</span>
      <span aria-hidden="true" className="flex flex-col items-center">
        {day ? <span className="text-muted-foreground text-xs">{day}</span> : null}
        <span className="text-lg leading-tight font-semibold tabular-nums sm:text-2xl">
          {clock}
        </span>
        {half ? <span className="text-muted-foreground text-xs">{half}</span> : null}
      </span>
      {end ? (
        <>
          <span aria-hidden="true" className="bg-border my-2 min-h-4 w-0.5 flex-1" />
          <span className="text-muted-foreground text-xs tabular-nums">
            <span className="sr-only">Ends </span>
            {end}
          </span>
        </>
      ) : null}
    </div>
  );
}

function useRun() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  function run(action: () => Promise<HangoutActionResult>, done?: string, after?: () => void) {
    startTransition(async () => {
      const result = await action();
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      if (done) toast.success(done);
      after?.();
      router.refresh();
    });
  }
  return [isPending, run] as const;
}

export function Itinerary({
  hangoutId,
  startSlot,
  stops,
  canEdit,
  weather = [],
  costs = [],
}: {
  hangoutId: string;
  startSlot: string | null;
  stops: HangoutStopItem[];
  canEdit: boolean;
  weather?: StopWeather[];
  costs?: StopCost[];
}) {
  const [isPending, run] = useRun();
  const [confirm, confirmDialog] = useConfirm();
  const { times } = scheduleStops(startSlot, stops);
  const startDay = startSlot?.slice(0, 10) ?? null;
  // one form at a time: a stop's id, "new", or none
  const [editing, setEditing] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    // closing a form puts the keyboard back on the button that opened it
    if (editing === null) opener.current?.focus();
  }, [editing]);
  const open = (id: string) => (event: React.MouseEvent<HTMLButtonElement>) => {
    opener.current = event.currentTarget;
    setEditing(id);
  };
  const close = () => setEditing(null);

  return (
    <div className="space-y-4">
      {stops.length === 0 ? (
        <p className="text-muted-foreground text-sm">No stops yet.</p>
      ) : (
        <ol className="space-y-3">
          {stops.map((stop, index) => {
            const time = times[index];
            const linked = costs.find((cost) => cost.id === stop.costItemId);
            const cash = linked
              ? estimateCents(linked.amountCents, linked.participants?.length ?? 0)
              : stop.cashCents;
            const ends =
              "at" in time
                ? timeText({ at: time.at + stop.durationMinutes, lateBy: 0 }, startDay)
                : null;
            return (
              <li
                key={stop.id}
                className="grid grid-cols-[4.25rem_minmax(0,1fr)] rounded-2xl border text-sm sm:grid-cols-[6rem_minmax(0,1fr)]"
              >
                {editing === stop.id ? null : (
                  <TimeRail start={timeText(time, startDay)} end={ends} />
                )}
                {editing === stop.id ? (
                  <div className="col-span-2 min-w-0 px-4 py-3.5">
                    <StopForm hangoutId={hangoutId} stop={stop} costs={costs} onClose={close} />
                  </div>
                ) : null}
                <div
                  hidden={editing === stop.id}
                  className="min-w-0 space-y-2.5 px-4 py-3.5 wrap-break-word"
                >
                  <div>
                    <p className="text-base leading-snug font-semibold">{stop.title}</p>
                    <p className="text-muted-foreground text-xs">
                      {TYPE_LABEL[stop.type]} · {duration(stop.durationMinutes)}
                      {stop.arriveBy ? " · arrive-by" : ""}
                    </p>
                    {"lateBy" in time && time.lateBy > 0 ? (
                      <p className="text-destructive text-xs">
                        Running {duration(time.lateBy)} late
                      </p>
                    ) : null}
                  </div>
                  {stop.address ? (
                    <p className="flex gap-2">
                      <MapPin
                        className="text-muted-foreground mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        {stop.address}
                        {stop.lat === null ? (
                          <span className="text-muted-foreground"> · not located on the map</span>
                        ) : null}
                      </span>
                    </p>
                  ) : null}
                  {weather[index] ? <WeatherChip weather={weather[index]} /> : null}
                  {stop.bring || cash || stop.notes ? (
                    <div className="space-y-1 border-t pt-2.5">
                      {stop.bring || cash ? (
                        <p className="flex gap-2">
                          <ShoppingBag
                            className="text-muted-foreground mt-0.5 size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="min-w-0">
                            <span className="text-muted-foreground">Bring:</span>{" "}
                            {[
                              stop.bring,
                              cash
                                ? `${linked ? "about " : ""}$${(cash / 100).toFixed(2)} cash each`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </p>
                      ) : null}
                      {stop.notes ? (
                        <p className="text-muted-foreground whitespace-pre-line">{stop.notes}</p>
                      ) : null}
                    </div>
                  ) : null}
                  {stop.address || canEdit ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {stop.address ? (
                        <Button
                          asChild
                          variant="outline"
                          className="gap-2 max-sm:h-11 max-sm:w-full"
                        >
                          <a
                            href={directionsUrl(stop.address)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Directions to ${stop.title}`}
                          >
                            <Navigation className="size-4" aria-hidden="true" />
                            Directions
                          </a>
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <div className="ml-auto flex justify-end gap-1 max-sm:w-full max-sm:gap-0 max-sm:border-t max-sm:pt-2">
                          {stops.length > 1 ? (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="max-sm:size-11"
                                aria-label={`Move ${stop.title} up`}
                                disabled={isPending || index === 0}
                                onClick={() => run(() => moveStopAction(stop.id, -1))}
                              >
                                <ArrowUp />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="max-sm:size-11"
                                aria-label={`Move ${stop.title} down`}
                                disabled={isPending || index === stops.length - 1}
                                onClick={() => run(() => moveStopAction(stop.id, 1))}
                              >
                                <ArrowDown />
                              </Button>
                            </>
                          ) : null}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="max-sm:size-11"
                            aria-label={`Edit ${stop.title}`}
                            // one form at a time, so half-typed changes are never swapped away
                            hidden={editing !== null}
                            onClick={open(stop.id)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="max-sm:size-11"
                            aria-label={`Delete ${stop.title}`}
                            disabled={isPending}
                            onClick={async () => {
                              const ok = await confirm(
                                "This removes the stop from the itinerary.",
                                { title: `Delete "${stop.title}"?`, confirmLabel: "Delete" }
                              );
                              if (ok) run(() => deleteStopAction(stop.id), "Stop deleted");
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {canEdit && editing === "new" ? (
        <div className="rounded-2xl border px-4 py-3.5 text-sm">
          <StopForm hangoutId={hangoutId} costs={costs} onClose={close} />
        </div>
      ) : null}
      {canEdit ? (
        // stays mounted while its form is open, so focus has somewhere to come back to
        <Button
          variant="outline"
          className="gap-2 max-sm:h-11"
          hidden={editing !== null}
          onClick={open("new")}
        >
          <Plus className="size-4" />
          Add stop
        </Button>
      ) : null}
      {confirmDialog}
    </div>
  );
}

function StopForm({
  hangoutId,
  stop,
  costs,
  onClose,
}: {
  hangoutId: string;
  stop?: HangoutStopItem;
  costs: StopCost[];
  onClose: () => void;
}) {
  const initial = () => ({
    type: stop?.type ?? ("LOCATION" as StopType),
    title: stop?.title ?? "",
    address: stop?.address ?? "",
    duration: String(stop?.durationMinutes ?? 60),
    day: stop?.arriveBy?.split("T")[0] ?? "1",
    time: stop?.arriveBy?.split("T")[1] ?? "",
    notes: stop?.notes ?? "",
    bring: stop?.bring ?? "",
    cash: stop?.cashCents ? (stop.cashCents / 100).toFixed(2) : "",
    costItemId: stop?.costItemId ?? NO_COST,
  });
  const [form, setForm] = useState(initial);
  const [isPending, run] = useRun();
  const set =
    (key: keyof ReturnType<typeof initial>) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [key]: event.target.value });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = {
      type: form.type,
      title: form.title,
      address: form.address,
      durationMinutes: Number(form.duration),
      arriveBy: form.time && form.day ? `${form.day}T${form.time}` : null,
      notes: form.notes,
      bring: form.bring,
      cashCents: form.cash ? Math.round(Number(form.cash) * 100) : null,
      costItemId: form.costItemId === NO_COST ? null : form.costItemId,
    };
    run(
      () => (stop ? updateStopAction(stop.id, values) : addStopAction(hangoutId, values)),
      stop ? "Stop updated" : "Stop added",
      onClose
    );
  }

  const id = (field: string) => `stop-${stop?.id ?? "new"}-${field}`;

  return (
    <form
      aria-label={stop ? `Edit ${stop.title}` : "Add a stop"}
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) onClose();
      }}
      className="space-y-4"
    >
      <p className="text-muted-foreground text-xs">
        A stop without an arrive-by starts when the previous one ends. Day 1 is the locked day.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={id("title")}>Name</Label>
          <Input
            autoFocus
            id={id("title")}
            value={form.title}
            onChange={set("title")}
            maxLength={120}
          />
        </div>
        <div className="space-y-2">
          <Label>Type</Label>
          <Select
            value={form.type}
            onValueChange={(type) => setForm({ ...form, type: type as StopType })}
          >
            <SelectTrigger aria-label="Type" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STOP_TYPES.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        <AddressField
          showLabel
          mustResolve
          label="Address (optional)"
          value={form.address}
          onChange={(address) => setForm((now) => ({ ...now, address }))}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor={id("duration")}>Duration (min)</Label>
          <Input
            id={id("duration")}
            type="number"
            min={0}
            max={1440}
            step={5}
            value={form.duration}
            onChange={set("duration")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("day")}>Arrive-by day</Label>
          <Input
            id={id("day")}
            type="number"
            min={1}
            max={14}
            value={form.day}
            onChange={set("day")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("time")}>Arrive-by time (EST)</Label>
          <Input id={id("time")} type="time" value={form.time} onChange={set("time")} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <div className="space-y-2">
          <Label htmlFor={id("bring")}>Bring (optional)</Label>
          <Input id={id("bring")} value={form.bring} onChange={set("bring")} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("cash")}>Cash each ($)</Label>
          <Input
            id={id("cash")}
            type="number"
            min={0}
            step={0.01}
            value={form.cash}
            onChange={set("cash")}
            disabled={form.costItemId !== NO_COST}
          />
        </div>
      </div>
      {costs.length > 0 ? (
        <div className="space-y-2">
          <Label>Cost item (sets the cash each)</Label>
          <Select
            value={form.costItemId}
            onValueChange={(costItemId) => setForm({ ...form, costItemId })}
          >
            <SelectTrigger aria-label="Cost item" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_COST}>None (use the cash field)</SelectItem>
              {costs.map((cost) => (
                <SelectItem key={cost.id} value={cost.id}>
                  {cost.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor={id("notes")}>Notes (optional)</Label>
        <Textarea id={id("notes")} value={form.notes} onChange={set("notes")} rows={3} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="max-sm:h-11" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          className="max-sm:h-11"
          disabled={isPending || form.title.trim().length === 0}
        >
          {isPending ? "Saving..." : stop ? "Save stop" : "Add stop"}
        </Button>
      </div>
    </form>
  );
}
