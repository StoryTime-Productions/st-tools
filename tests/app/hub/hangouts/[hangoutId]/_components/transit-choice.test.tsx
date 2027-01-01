import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TransitChoice } from "@/app/hub/hangouts/[hangoutId]/_components/transit-choice";
import type { HangoutTransitItem } from "@/lib/hangouts";

const actionMocks = vi.hoisted(() => ({
  setTransitAction: vi.fn(),
  clearTransitAction: vi.fn(),
}));
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const routerMocks = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock(
  "@/components/address-field",
  async () => import("../../../../../helpers/plain-address-field")
);
vi.mock("@/app/actions/correct-rides", () => ({ correctRideAction: vi.fn() }));
vi.mock("@/app/actions/carpools", () => ({}));
vi.mock("@/app/actions/hangout-transit", () => actionMocks);
vi.mock("sonner", () => ({ toast: toastMocks }));
vi.mock("next/navigation", () => ({ useRouter: () => routerMocks }));

const row = (overrides: Partial<HangoutTransitItem> = {}): HangoutTransitItem => ({
  userId: "e",
  name: "Eve",
  direction: "PICKUP",
  mode: "TRANSIT",
  startAddress: "5 Rue Start",
  startLat: 1,
  startLon: 2,
  destAddress: null,
  destLat: null,
  destLon: null,
  route: null,
  ...overrides,
});

const noCars = { PICKUP: null, DROPOFF: null };
const STOPS = [
  { id: "s1", title: "Dinner", address: "1 Dinner St" },
  { id: "s2", title: "Karaoke", address: "2 Karaoke Ave" },
];
type Viewer = { id: string; going: boolean; driving: boolean; homeAddress?: string | null };
const me: Viewer = { id: "m", going: true, driving: false, homeAddress: "1 Main St" };

function renderChoice(
  transit: HangoutTransitItem[],
  viewer: Viewer = me,
  carsFor: Record<"PICKUP" | "DROPOFF", string | null> = noCars,
  stops = STOPS
) {
  return render(
    <TransitChoice
      hangoutId="h1"
      transit={transit}
      viewer={viewer}
      carsFor={carsFor}
      stops={stops}
    />
  );
}

describe("TransitChoice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const action of Object.values(actionMocks)) action.mockResolvedValue({ success: true });
  });

  it("shows everyone's choices with where they start and end (R5)", () => {
    renderChoice(
      [row(), row({ userId: "f", name: "Finn", direction: "DROPOFF", destAddress: "7 Home Rd" })],
      { ...me, going: false }
    );

    const there = screen.getByRole("list", {
      name: "Taking public transit or an Uber, getting there",
    });
    expect(within(there).getByRole("listitem")).toHaveTextContent("Eve");
    expect(within(there).getByRole("listitem")).toHaveTextContent("From 5 Rue Start");
    expect(within(there).getByRole("listitem")).not.toHaveTextContent("To ");
    const home = screen.getByRole("list", {
      name: "Taking public transit or an Uber, getting home",
    });
    expect(within(home).getByRole("listitem")).toHaveTextContent("Finn");
    expect(within(home).getByRole("listitem")).toHaveTextContent("From 5 Rue Start");
    expect(within(home).getByRole("listitem")).toHaveTextContent("To 7 Home Rd");
    // Not going: look, don't touch.
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  describe("route text (AC 2, AC 4)", () => {
    const place = { name: "p", lat: 0, lon: 0 };
    const plan = (legs: { mode: string; agency?: string; line?: string }[]) => ({
      start: "2026-10-15T17:20:00-04:00",
      end: "2026-10-15T17:51:00-04:00",
      minutes: 31,
      computedAt: "t",
      legs: legs.map((leg) => ({ ...leg, from: place, to: place, path: [] as [number, number][] })),
    });
    // the card list is split per trip (getting there, then getting home), in that order
    const itemText = () =>
      screen
        .getAllByRole("list", { name: /^Taking public transit/ })
        .flatMap((list) => within(list).getAllByRole("listitem"))
        .map((item) => item.textContent);

    it("says when to leave and which lines to catch, never a metro departure time", () => {
      renderChoice(
        [
          row({
            route: plan([
              { mode: "WALK" },
              { mode: "SUBWAY", agency: "STM", line: "2" },
              { mode: "BUS", agency: "STM", line: "80" },
              { mode: "WALK" },
            ]),
          }),
          row({ userId: "f", name: "Finn", direction: "DROPOFF", route: plan([{ mode: "WALK" }]) }),
          row({ userId: "g", name: "Gus", route: plan([{ mode: "RAIL" }]) }),
        ],
        { ...me, going: false }
      );

      const [eve, gus, finn] = itemText();
      expect(eve).toContain("Orange line");
      expect(eve).toContain("Bus 80");
      expect(eve).toContain("Leave 5:20 PM · 31 min");
      expect(eve).not.toMatch(/5:51/);
      expect(finn).toContain("Walk");
      expect(finn).toContain("Leave 5:20 PM · 31 min");
      expect(gus).toContain("Train");
      expect(screen.queryByRole("link", { name: "STM" })).not.toBeInTheDocument();
    });

    it("says the route could not be computed and links the trip planners", () => {
      renderChoice(
        [
          row({ route: { error: "unreachable", computedAt: "t" } }),
          row({ userId: "f", name: "Finn", route: null }),
        ],
        { ...me, going: false }
      );

      expect(itemText().every((text) => text?.includes("Route could not be computed"))).toBe(true);
      const links = screen.getAllByRole("link", { name: "STM" });
      expect(links).toHaveLength(2);
      expect(links[0]).toHaveAttribute("href", "https://www.stm.info/en");
      expect(screen.getAllByRole("link", { name: "exo" })[0]).toHaveAttribute("target", "_blank");
    });
  });

  it("renders nothing for someone who can't choose when nobody takes transit", () => {
    const { container } = renderChoice([], { ...me, going: false });
    expect(container).toBeEmptyDOMElement();
  });

  it("says nobody is taking transit but still offers the forms to a Going attendee", () => {
    renderChoice([]);
    expect(screen.getByText("Nobody is taking public transit or an Uber.")).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Getting there by public transit or Uber" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Getting home by public transit or Uber" })
    ).toBeInTheDocument();
  });

  it("hides the forms from drivers", () => {
    renderChoice([], { ...me, driving: true });
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("books an Uber instead when the rider switches the trip to Uber", async () => {
    renderChoice([]);

    const there = screen.getByRole("form", { name: "Getting there by public transit or Uber" });
    fireEvent.click(within(there).getByRole("button", { name: "Uber" }));
    fireEvent.click(within(there).getByRole("button", { name: "Take an Uber" }));

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Marked as an Uber"));
    expect(actionMocks.setTransitAction).toHaveBeenCalledWith(
      "h1",
      "PICKUP",
      expect.objectContaining({ mode: "UBER" })
    );
  });

  it("shows an Uber badge for a rider who takes one", () => {
    renderChoice(
      [
        row({
          mode: "UBER",
          route: {
            start: "2026-10-04T21:20:00Z",
            end: "2026-10-04T21:40:00Z",
            minutes: 20,
            computedAt: "2026-10-04T12:00:00Z",
            legs: [
              {
                mode: "CAR",
                agency: "Uber",
                line: "Uber",
                from: { name: "A", lat: 1, lon: 2 },
                to: { name: "B", lat: 3, lon: 4 },
                path: [],
              },
            ],
          },
        }),
      ],
      { ...me, going: false }
    );
    expect(screen.getByText("Uber", { selector: "[aria-hidden]" })).toBeInTheDocument();
    expect(screen.queryByText("Orange line")).not.toBeInTheDocument();
  });

  it("prefills start from the profile home, and destination too for getting home (R4)", async () => {
    renderChoice([]);

    const there = screen.getByRole("form", { name: "Getting there by public transit or Uber" });
    expect(within(there).getByLabelText("Starting from")).toHaveValue("1 Main St");
    expect(within(there).queryByLabelText("Going to")).not.toBeInTheDocument();
    fireEvent.change(within(there).getByLabelText("Starting from"), {
      target: { value: "5 Rue Start" },
    });
    fireEvent.click(within(there).getByRole("button", { name: "Take public transit" }));
    await waitFor(() =>
      expect(toastMocks.success).toHaveBeenCalledWith("Marked as public transit")
    );
    expect(actionMocks.setTransitAction).toHaveBeenCalledWith("h1", "PICKUP", {
      start: "5 Rue Start",
      destination: "1 Main St",
      mode: "TRANSIT",
    });
    expect(routerMocks.refresh).toHaveBeenCalled();

    const home = screen.getByRole("form", { name: "Getting home by public transit or Uber" });
    // Getting home leaves from the last stop unless the rider picks an earlier one.
    expect(within(home).queryByLabelText("Starting from")).not.toBeInTheDocument();
    expect(within(home).getByLabelText("Leaving from")).toHaveDisplayValue(
      "Karaoke · 2 Karaoke Ave"
    );
    expect(within(home).getByLabelText("Going to")).toHaveValue("1 Main St");
    fireEvent.change(within(home).getByLabelText("Leaving from"), { target: { value: "s1" } });
    fireEvent.change(within(home).getByLabelText("Going to"), { target: { value: "9 Elm St" } });
    fireEvent.click(within(home).getByRole("button", { name: "Take public transit" }));
    await waitFor(() =>
      expect(actionMocks.setTransitAction).toHaveBeenCalledWith("h1", "DROPOFF", {
        startStopId: "s1",
        destination: "9 Elm St",
        mode: "TRANSIT",
      })
    );
  });

  it("needs an address before it can be saved", () => {
    renderChoice([], { ...me, homeAddress: null });

    const home = screen.getByRole("form", { name: "Getting home by public transit or Uber" });
    const save = within(home).getByRole("button", { name: "Take public transit" });
    expect(save).toBeDisabled();
    fireEvent.change(within(home).getByLabelText("Going to"), { target: { value: "Home" } });
    expect(save).toBeEnabled();

    const there = screen.getByRole("form", { name: "Getting there by public transit or Uber" });
    expect(within(there).getByRole("button", { name: "Take public transit" })).toBeDisabled();
    fireEvent.change(within(there).getByLabelText("Starting from"), { target: { value: "Bar" } });
    expect(within(there).getByRole("button", { name: "Take public transit" })).toBeEnabled();
  });

  it("shows a single stop as text and asks for an address when no stop has one", () => {
    const one = renderChoice([], me, noCars, [STOPS[0]]);
    const home = screen.getByRole("form", { name: "Getting home by public transit or Uber" });
    expect(within(home).queryByRole("combobox")).not.toBeInTheDocument();
    expect(home).toHaveTextContent("Dinner · 1 Dinner St");
    one.unmount();

    renderChoice([], me, noCars, []);
    const none = screen.getByRole("form", { name: "Getting home by public transit or Uber" });
    expect(none).toHaveTextContent("Add an address to a stop in the itinerary first.");
    expect(within(none).getByRole("button", { name: "Take public transit" })).toBeDisabled();
  });

  it("shows the server's refusal", async () => {
    actionMocks.setTransitAction.mockResolvedValueOnce({ error: "Couldn't find that address" });
    renderChoice([]);

    fireEvent.click(
      within(
        screen.getByRole("form", { name: "Getting there by public transit or Uber" })
      ).getByRole("button", { name: "Take public transit" })
    );

    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledWith("Couldn't find that address")
    );
  });

  it("warns that choosing transit leaves the car, only for a trip on one", () => {
    renderChoice([], me, { PICKUP: "Alice", DROPOFF: null });

    expect(
      screen.getByText("This takes you off Alice's car for getting there.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/for getting home/)).not.toBeInTheDocument();
  });

  it("edits or clears an existing choice", async () => {
    renderChoice([row({ userId: "m", name: "Me", startAddress: "5 Rue Start" })], me, {
      PICKUP: "Alice",
      DROPOFF: null,
    });

    const there = screen.getByRole("form", { name: "Getting there by public transit or Uber" });
    expect(there).toHaveTextContent("you're taking public transit");
    expect(within(there).getByLabelText("Starting from")).toHaveValue("5 Rue Start");
    // Already on transit, so no warning about leaving the car again.
    expect(screen.queryByText(/takes you off/)).not.toBeInTheDocument();

    fireEvent.click(within(there).getByRole("button", { name: "Update" }));
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Trip updated"));

    fireEvent.click(within(there).getByRole("button", { name: "Remove my choice" }));
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Transit choice removed"));
    expect(actionMocks.clearTransitAction).toHaveBeenCalledWith("h1", "PICKUP");
    expect(
      within(
        screen.getByRole("form", { name: "Getting home by public transit or Uber" })
      ).queryByRole("button", { name: "Remove my choice" })
    ).not.toBeInTheDocument();
  });
});
