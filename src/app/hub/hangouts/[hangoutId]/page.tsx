import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ChevronDown, MessageCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AvailabilityGrid } from "@/app/hub/hangouts/[hangoutId]/_components/availability-grid";
import {
  AvailabilitySetup,
  EditableSetup,
} from "@/app/hub/hangouts/[hangoutId]/_components/availability-setup";
import { Carpools, RecomputeRoutes } from "@/app/hub/hangouts/[hangoutId]/_components/carpools";
import { CostDialog, Costs } from "@/app/hub/hangouts/[hangoutId]/_components/costs";
import { WhoCameList } from "@/app/hub/hangouts/[hangoutId]/_components/who-came";
import { CommuteMap } from "@/app/hub/hangouts/[hangoutId]/_components/commute-map";
import { CommuteRiders } from "@/app/hub/hangouts/[hangoutId]/_components/commute-riders";
import { PastRides } from "@/app/hub/hangouts/[hangoutId]/_components/past-rides";
import { prisma } from "@/lib/prisma";
import { HangoutHeader } from "@/app/hub/hangouts/[hangoutId]/_components/hangout-header";
import { WhoCameEditor } from "@/app/hub/hangouts/[hangoutId]/_components/who-came-editor";
import { HangoutCover } from "@/app/hub/hangouts/[hangoutId]/_components/hangout-cover";
import { Itinerary } from "@/app/hub/hangouts/[hangoutId]/_components/itinerary";
import {
  LockedIn,
  RankedSlots,
  ReopenAvailability,
} from "@/app/hub/hangouts/[hangoutId]/_components/lock-in";
import { LiveRefresh } from "@/app/hub/hangouts/[hangoutId]/_components/live-refresh";
import { CancelHangoutButton } from "@/app/hub/_components/hangout-dialog";
import { hourLabel, todayKey, torontoInputValue } from "@/lib/calendar";
import { rankRuns } from "@/lib/availability";
import { BucketLink } from "@/app/hub/hangouts/[hangoutId]/_components/bucket-link";
import { getBucketItemForHangout } from "@/lib/bucket-list";
import { getCurrentUser } from "@/lib/get-current-user";
import { getAvailabilityResponses, getHangoutDetail, getMemberOptions } from "@/lib/hangouts";
import { formatDeadline, HANGOUT_STATUS_LABEL } from "@/lib/hub-format";
import { buildCommuteMap, toMapCar, toMapTransit } from "@/lib/commute-map";
import { scheduleStops, timeText } from "@/lib/itinerary";
import { ridersFor, whoCame } from "@/lib/who-came";
import { getStopWeather } from "@/lib/weather";

const isPast = (date: Date) => date.getTime() < Date.now();

export default async function HangoutPage({ params }: { params: Promise<{ hangoutId: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/auth/sign-in");

  const { hangoutId } = await params;
  const hangout = await getHangoutDetail(hangoutId);
  if (!hangout) notFound();

  const ended = hangout.phase === "SETTLING_UP" || hangout.phase === "DONE";
  const bucketItem = await getBucketItemForHangout(hangout.id);
  const canEdit =
    user.role === "ADMIN" && hangout.phase !== "CANCELLED" && hangout.phase !== "DONE";
  // the itinerary stays correctable after the event
  const canEditStops = user.role === "ADMIN" && hangout.phase !== "CANCELLED";
  const collecting = hangout.status === "COLLECTING";
  const hasDates = hangout.availabilityDates.length > 0;
  const responses = hasDates ? await getAvailabilityResponses(hangout.id) : [];
  const scheduled = hangout.status === "SCHEDULED";
  const goingIds = hangout.attendees
    .filter((attendee) => attendee.status === "GOING")
    .map((attendee) => attendee.userId);
  const showCosts = canEdit || hangout.costs.length > 0;
  // the list is view only for hangouts, so place, tags and (once over) who came are edited here
  const editable = user.role === "ADMIN" && hangout.phase !== "CANCELLED" ? bucketItem : null;
  const members = canEdit || editable ? await getMemberOptions() : [];
  const startSlot = hangout.status === "SCHEDULED" ? hangout.startSlot : null;
  const { times } = scheduleStops(startSlot, hangout.stops);
  // Homes of everyone on a car, so "another rider's home" points can be placed on the map.
  const homes = new Map(
    hangout.cars.flatMap((car) =>
      [car.driver, ...car.pickups, ...car.dropoffs].map((person) => [
        person.userId,
        person.homeLat !== null && person.homeLon !== null
          ? ([person.homeLat, person.homeLon] as [number, number])
          : null,
      ])
    )
  );
  const homeOf = (userId: string) => homes.get(userId) ?? null;
  const weather =
    startSlot && hangout.stops.length > 0
      ? await getStopWeather(
          startSlot.slice(0, 10),
          hangout.stops.map((stop, index) => ({
            lat: stop.lat,
            lon: stop.lon,
            at: "at" in times[index] ? times[index].at : null,
            durationMinutes: stop.durationMinutes,
          }))
        )
      : [];
  const warnings = [
    ...new Set(weather.flatMap((stop) => (stop.status === "ok" ? stop.warnings : []))),
  ];
  const allShares = hangout.costs.flatMap((cost) => cost.shares);
  const toConfirm = allShares.filter((share) => share.status === "SENT").length;
  const unpaidText =
    toConfirm > 0
      ? `${hangout.unpaid - toConfirm} unpaid · ${toConfirm} to confirm`
      : `${hangout.unpaid} unpaid`;
  const owedCents = allShares
    .filter((share) => share.userId === user.id && share.status === "UNPAID")
    .reduce((sum, share) => sum + share.amountCents - share.paidCents, 0);
  const deadlinePassed =
    hangout.availabilityDeadline !== null && isPast(hangout.availabilityDeadline);
  const setup = {
    dates: hangout.availabilityDates,
    startHour: hangout.windowStartHour,
    endHour: hangout.windowEndHour,
  };

  const setupSummary = (
    <p className="text-muted-foreground flex flex-col text-sm sm:flex-row sm:gap-x-2">
      <span className="whitespace-nowrap">
        Window: {hourLabel(hangout.windowStartHour)} – {hourLabel(hangout.windowEndHour)} EST
      </span>
      {hangout.availabilityDeadline ? (
        <>
          <span aria-hidden="true" className="hidden sm:inline">
            ·
          </span>
          <span className="whitespace-nowrap">
            {deadlinePassed ? "Closed" : "Fill in by"}{" "}
            {formatDeadline(hangout.availabilityDeadline)}
          </span>
        </>
      ) : null}
    </p>
  );
  const showItinerary = canEditStops || hangout.stops.length > 0;
  // An ended event with no located stop and no rides (a backfilled one) has no map or carpools to show.
  const showMapAndRides =
    hangout.stops.some((stop) => stop.lat !== null && stop.lon !== null) ||
    hangout.cars.length > 0 ||
    hangout.transit.length > 0;
  const came = whoCame(hangout);
  // Shown once the hangout is over, or whenever someone was brought along.
  // who came on a finished event is an admin's to correct
  const cameItem = editable?.status === "DONE" ? editable : null;
  const showCame =
    cameItem !== null || (came.members.length > 0 && (ended || hangout.guests.length > 0));
  // Once it is over, the commute section is the record of who travelled how, and carpools go.
  const showCommute =
    showMapAndRides ||
    !ended ||
    hangout.attendees.some((attendee) => attendee.commute) ||
    hangout.guests.some((guest) => guest.commute);
  // after the event an admin still records who rode with whom
  const showCarpools = !ended || user.role === "ADMIN";
  const riders =
    ended && showCarpools
      ? await prisma.user.findMany({
          where: { id: { in: goingIds } },
          select: { id: true, homeAddress: true },
        })
      : [];
  const jumps = [
    ended && showCosts ? ["#costs", "Costs"] : null,
    collecting || hasDates ? ["#availability", "Availability"] : null,
    showItinerary ? ["#itinerary", "Itinerary"] : null,
    showCame ? ["#who-came", "Who came"] : null,
    hangout.status === "SCHEDULED" && showCommute ? ["#commute", "Commute"] : null,
    hangout.status === "SCHEDULED" && showCarpools
      ? ["#carpools", ended ? "Getting there and back" : "Carpools"]
      : null,
    !ended && showCosts ? ["#costs", "Costs"] : null,
  ].filter((jump): jump is string[] => jump !== null);

  const costsCard = showCosts ? (
    <Card id="costs" className="border-border/70 bg-background/85 rounded-3xl shadow-none">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <CardTitle className="text-base">Costs</CardTitle>
          {owedCents > 0 ? (
            <span className="text-sm font-medium">You owe ${(owedCents / 100).toFixed(2)}</span>
          ) : null}
        </div>
        {canEdit ? (
          <CostDialog hangoutId={hangout.id} members={members} goingIds={goingIds} />
        ) : null}
      </CardHeader>
      {hangout.costs.length > 0 ? (
        <CardContent>
          <Costs
            items={hangout.costs}
            members={members}
            scheduled={scheduled}
            goingIds={goingIds}
            canEdit={canEdit}
            viewer={{
              id: user.id,
              isAdmin: user.role === "ADMIN",
              status:
                hangout.attendees.find((attendee) => attendee.userId === user.id)?.status ?? null,
            }}
          />
        </CardContent>
      ) : null}
    </Card>
  ) : null;

  return (
    <div className="space-y-6 pb-24 lg:pb-0">
      <LiveRefresh hangoutId={hangout.id} />
      <Link
        href="/bucket-list"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm max-md:min-h-11"
      >
        <ArrowLeft className="size-4" />
        Touching Grass
      </Link>

      <HangoutHeader
        hangoutId={hangout.id}
        title={hangout.title}
        description={hangout.description}
        startSlot={startSlot}
        item={editable}
        canEdit={canEdit || editable !== null}
        cover={
          <HangoutCover
            id={hangout.id}
            title={hangout.title}
            coverImageUrl={hangout.coverImageUrl}
            // the cover stays an admin's to change after the hangout is over
            canEdit={user.role === "ADMIN" && hangout.phase !== "CANCELLED"}
          />
        }
        badges={
          <>
            <div className="flex flex-wrap gap-2">
              <Badge variant={hangout.status === "CANCELLED" ? "outline" : "secondary"}>
                {HANGOUT_STATUS_LABEL[hangout.phase]}
              </Badge>
              {hangout.phase === "SETTLING_UP" ? (
                <a href="#costs" className="rounded-full">
                  <Badge variant="outline">{unpaidText}</Badge>
                </a>
              ) : null}
            </div>
            {hangout.proposerName ? (
              <p className="text-muted-foreground text-xs">
                Idea by {hangout.proposerName} in Discord
              </p>
            ) : null}
          </>
        }
        actions={
          canEdit ? <CancelHangoutButton hangoutId={hangout.id} title={hangout.title} /> : null
        }
      />

      {hangout.phase === "CANCELLED" ? (
        <p role="status" className="bg-muted/40 rounded-2xl border px-4 py-3 text-sm">
          This hangout was cancelled. It stays here as a record.
        </p>
      ) : null}

      {hangout.discordThreadUrl || bucketItem ? (
        <div className="flex flex-wrap gap-2">
          {hangout.discordThreadUrl ? (
            <a
              href={hangout.discordThreadUrl}
              target="_blank"
              rel="noreferrer"
              className="hover:bg-muted/40 inline-flex min-h-11 items-center gap-2 rounded-2xl border px-4 py-2 text-sm md:min-h-0"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              Discord thread
            </a>
          ) : null}
          <BucketLink item={bucketItem} />
        </div>
      ) : null}

      {ended ? costsCard : null}

      {scheduled ? (
        <nav
          aria-label="Jump to a section"
          className="-mx-1 flex gap-2 overflow-x-auto [mask-image:linear-gradient(to_right,black_88%,transparent)] px-1 lg:hidden lg:[mask-image:none]"
        >
          {jumps.map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="hover:bg-muted/40 inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm"
            >
              {label}
            </a>
          ))}
        </nav>
      ) : null}

      {collecting || hasDates ? (
        <Card
          id="availability"
          className="border-border/70 bg-background/85 gap-4 rounded-3xl shadow-none"
        >
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Availability</CardTitle>
            {hangout.status === "SCHEDULED" && user.role === "ADMIN" && !ended ? (
              <ReopenAvailability hangoutId={hangout.id} />
            ) : null}
          </CardHeader>
          <CardContent className="space-y-4">
            {hangout.status === "SCHEDULED" && hangout.startSlot ? (
              <LockedIn
                hangoutId={hangout.id}
                startSlot={hangout.startSlot}
                attendees={hangout.attendees}
                userId={user.id}
                ended={ended}
              />
            ) : null}
            {collecting && user.role === "ADMIN" ? (
              <EditableSetup
                defaultOpen={!hasDates}
                summary={
                  hasDates ? (
                    setupSummary
                  ) : (
                    <p className="text-muted-foreground">Pick dates to start collecting.</p>
                  )
                }
              >
                <AvailabilitySetup
                  hangoutId={hangout.id}
                  today={todayKey()}
                  initial={{
                    dates: hangout.availabilityDates,
                    startHour: hangout.windowStartHour,
                    endHour: hangout.windowEndHour,
                    deadline: hangout.availabilityDeadline
                      ? torontoInputValue(hangout.availabilityDeadline)
                      : null,
                  }}
                />
              </EditableSetup>
            ) : !hasDates ? (
              <div className="text-muted-foreground space-y-1 text-sm">
                <p>The admins haven&apos;t picked dates yet.</p>
                <p>The availability grid shows up here once they do.</p>
              </div>
            ) : (
              setupSummary
            )}
            {hasDates && scheduled ? (
              <details className="group rounded-2xl border">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  Availability responses
                  <ChevronDown
                    className="size-4 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="p-4 pt-0">
                  <AvailabilityGrid
                    hangoutId={hangout.id}
                    setup={setup}
                    user={{ id: user.id, name: user.name ?? user.email }}
                    responses={responses}
                    editable={collecting}
                  />
                </div>
              </details>
            ) : hasDates ? (
              <div className="space-y-4 border-t pt-4">
                <AvailabilityGrid
                  hangoutId={hangout.id}
                  setup={setup}
                  user={{ id: user.id, name: user.name ?? user.email }}
                  responses={responses}
                  editable={collecting}
                />
              </div>
            ) : null}
            {collecting ? (
              <RankedSlots
                hangoutId={hangout.id}
                runs={rankRuns(setup, responses)}
                total={responses.length}
                canLock={user.role === "ADMIN"}
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {showItinerary ? (
        <Card id="itinerary" className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Itinerary</CardTitle>
          </CardHeader>
          {hangout.stops.length > 0 || scheduled || canEditStops ? (
            <CardContent>
              <Itinerary
                hangoutId={hangout.id}
                startSlot={hangout.startSlot}
                stops={hangout.stops}
                canEdit={canEditStops}
                weather={weather}
                costs={hangout.costs}
              />
            </CardContent>
          ) : null}
        </Card>
      ) : null}

      {showCame ? (
        <Card id="who-came" className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="text-base">
              Who came
            </CardTitle>
          </CardHeader>
          <CardContent>
            {cameItem ? (
              <WhoCameEditor
                cars={hangout.cars.map((car) => ({ id: car.id, driver: car.driver.name }))}
                recorded={[
                  ...hangout.cars.flatMap((car) => [
                    car.driver.userId,
                    ...[...car.pickups, ...car.dropoffs, ...(car.riders ?? [])].map(
                      (rider) => rider.userId
                    ),
                  ]),
                  ...hangout.transit.map((row) => row.userId),
                  ...hangout.attendees.flatMap((one) => (one.commute ? [one.userId] : [])),
                  // guests are matched by name in this editor; their rides carry their guest id
                  ...hangout.guests.flatMap((guest) =>
                    guest.commute ||
                    guest.carId ||
                    hangout.transit.some((row) => row.userId === guest.id) ||
                    hangout.cars.some((car) =>
                      [car.driver, ...car.pickups, ...car.dropoffs].some(
                        (rider) => rider.userId === guest.id
                      )
                    )
                      ? [guest.name]
                      : []
                  ),
                ]}
                data={came}
                item={cameItem}
                members={members}
              />
            ) : (
              <WhoCameList data={came} />
            )}
          </CardContent>
        </Card>
      ) : null}

      {hangout.status === "SCHEDULED" && showCommute ? (
        <Card id="commute" className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardContent>
            <CommuteMap
              title={ended ? "Commute" : "Commute map"}
              riders={
                ended
                  ? {
                      there: <CommuteRiders data={ridersFor(hangout, "PICKUP")} />,
                      home: <CommuteRiders data={ridersFor(hangout, "DROPOFF")} />,
                    }
                  : undefined
              }
              hasKey={Boolean(process.env.TOMTOM_API_KEY)}
              data={buildCommuteMap(
                hangout.stops.map((stop, index) => ({
                  title: stop.title,
                  lat: stop.lat,
                  lon: stop.lon,
                  time: timeText(times[index], startSlot?.slice(0, 10) ?? null),
                })),
                hangout.cars.map((car) => toMapCar(car, homeOf)),
                hangout.stopRoute,
                toMapTransit(hangout.transit)
              )}
            />
          </CardContent>
        </Card>
      ) : null}

      {hangout.status === "SCHEDULED" && showCarpools ? (
        <Card id="carpools" className="border-border/70 bg-background/85 rounded-3xl shadow-none">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">
              {ended ? "How everyone got there and back" : "Carpools"}
            </CardTitle>
            {!ended && user.role === "ADMIN" && hangout.cars.length > 0 ? (
              <RecomputeRoutes hangoutId={hangout.id} />
            ) : null}
          </CardHeader>
          <CardContent>
            {ended ? (
              <PastRides
                aboard={Object.fromEntries(
                  hangout.cars.map((car) => {
                    const listed = new Set(
                      [...car.pickups, ...car.dropoffs].map((rider) => rider.userId)
                    );
                    return [
                      car.id,
                      [
                        ...(car.riders ?? [])
                          .filter((rider) => !listed.has(rider.userId))
                          .map((rider) => rider.name),
                        ...hangout.guests
                          .filter((guest) => guest.carId === car.id && !listed.has(guest.id))
                          .map((guest) => guest.name),
                      ],
                    ];
                  })
                )}
                hangoutId={hangout.id}
                cars={hangout.cars}
                // guests can drive, ride and take transit too, so they are offered alongside members
                attendees={[
                  ...hangout.attendees,
                  ...hangout.guests.map((guest) => {
                    const rides = (direction: "PICKUP" | "DROPOFF") =>
                      Boolean(guest.carId) ||
                      hangout.transit.some(
                        (row) => row.userId === guest.id && row.direction === direction
                      ) ||
                      hangout.cars.some(
                        (car) =>
                          car.driver.userId === guest.id ||
                          (direction === "PICKUP" ? car.pickups : car.dropoffs).some(
                            (rider) => rider.userId === guest.id
                          )
                      );
                    return {
                      userId: guest.id,
                      name: guest.name,
                      status: "GOING" as const,
                      commute: guest.commute,
                      needsRide: { pickup: !rides("PICKUP"), dropoff: !rides("DROPOFF") },
                    };
                  }),
                ]}
                transit={hangout.transit}
                weather={{ warnings, checked: weather.length > 0 }}
                stops={hangout.stops.flatMap((stop) =>
                  stop.address ? [{ id: stop.id, title: stop.title, address: stop.address }] : []
                )}
                people={hangout.attendees
                  .flatMap((attendee) =>
                    attendee.status === "GOING"
                      ? [
                          {
                            userId: attendee.userId,
                            name: attendee.name,
                            homeAddress:
                              riders.find((rider) => rider.id === attendee.userId)?.homeAddress ??
                              null,
                          },
                        ]
                      : []
                  )
                  .concat(
                    hangout.guests.map((guest) => ({
                      userId: guest.id,
                      name: guest.name,
                      homeAddress: null,
                    }))
                  )}
              />
            ) : (
              <Carpools
                hangoutId={hangout.id}
                cars={hangout.cars}
                attendees={hangout.attendees}
                transit={hangout.transit}
                weather={{ warnings, checked: weather.length > 0 }}
                stops={hangout.stops.flatMap((stop) =>
                  stop.address ? [{ id: stop.id, title: stop.title, address: stop.address }] : []
                )}
                viewer={{
                  id: user.id,
                  isAdmin: user.role === "ADMIN",
                  going: hangout.attendees.some(
                    (attendee) => attendee.userId === user.id && attendee.status === "GOING"
                  ),
                  homeAddress: user.homeAddress,
                }}
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      {!ended ? costsCard : null}
    </div>
  );
}
