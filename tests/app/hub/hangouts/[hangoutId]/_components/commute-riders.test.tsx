import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CommuteRiders } from "@/app/hub/hangouts/[hangoutId]/_components/commute-riders";

const trip = {
  userId: "i",
  name: "Ines",
  direction: "PICKUP" as const,
  startAddress: "x",
  startLat: 1,
  startLon: 2,
  destAddress: null,
  destLat: null,
  destLon: null,
  route: null,
};
const leg = (mode: string, line: string) => ({
  mode,
  line,
  agency: "STM",
  from: { name: "a", lat: 1, lon: 2 },
  to: { name: "b", lat: 3, lon: 4 },
  path: [] as [number, number][],
});

describe("CommuteRiders", () => {
  it("lists cars, commuters and the rest", () => {
    render(
      <CommuteRiders
        data={{
          cars: [
            {
              id: "c1",
              index: 0,
              driver: "Maya",
              riders: ["Dev", "Theo"],
              route: { from: "1 Elm St", to: "Park" },
            },
            { id: "c2", index: 1, driver: "Lou", riders: [], route: null },
          ],
          transit: [
            {
              index: 0,
              name: "Ines",
              row: {
                ...trip,
                mode: "TRANSIT",
                route: {
                  start: "a",
                  end: "b",
                  minutes: 34,
                  computedAt: "c",
                  legs: [leg("SUBWAY", "2"), leg("BUS", "160")],
                },
              },
            },
            { index: 1, name: "Kit", row: { ...trip, userId: "k", mode: "UBER" } },
          ],
          others: [
            { id: "p", name: "Priya", note: "Walked" },
            { id: "a", name: "Ana", note: null },
            { id: "o", name: "Ori", note: null },
          ],
        }}
      />
    );
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toBe("Maya's carWith Dev and Theo1 Elm St to Park");
    expect(rows[1]).toBe("Lou's car");
    expect(screen.getByText("Orange line")).toBeInTheDocument();
    expect(screen.getByText("Bus 160")).toBeInTheDocument();
    expect(screen.getByText("34 min")).toBeInTheDocument();
    expect(screen.getByText("Uber from x")).toBeInTheDocument();
    expect(rows.at(-1)).toBe("Priya · Walked");
    // people with no travel recorded are not called out
    expect(screen.queryByText("Ana and Ori")).not.toBeInTheDocument();
  });
});
