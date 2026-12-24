import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WhoCameList } from "@/app/hub/hangouts/[hangoutId]/_components/who-came";
import type { WhoCame, WhoCameRow } from "@/lib/who-came";

const none = { kind: "none" } as const;
const row = (over: Partial<WhoCameRow>): WhoCameRow => ({
  userId: "u",
  name: "Dev",
  drove: false,
  there: none,
  back: none,
  note: null,
  guests: [],
  ...over,
});
const data = (rows: WhoCameRow[], over: Partial<WhoCame> = {}): WhoCame => ({
  rows,
  otherGuests: [],
  headcount: { members: rows.length, guests: 0 },
  ...over,
});

describe("WhoCameList", () => {
  it("shows a driver with their passengers and a rider with the driver", () => {
    render(
      <WhoCameList
        data={data([
          row({
            userId: "m",
            name: "Maya",
            drove: true,
            there: { kind: "drove", passengers: ["Dev", "Theo"] },
          }),
          row({
            userId: "d",
            name: "Dev",
            there: { kind: "rode", driver: "Maya" },
          }),
        ])}
      />
    );
    expect(screen.getByText("Drove · with Dev and Theo")).toBeInTheDocument();
    expect(screen.getByText("Rode with Maya")).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded")).toHaveLength(2);
    expect(screen.queryByText("Drove", { selector: "span.border" })).not.toBeInTheDocument();
  });

  it("draws transit trips as line badges with minutes, and names an unplanned one", () => {
    const leg = (mode: string, line?: string) => ({
      mode,
      line,
      agency: "STM",
      from: { name: "a", lat: 1, lon: 2 },
      to: { name: "b", lat: 3, lon: 4 },
      path: [] as [number, number][],
    });
    const trip = {
      userId: "i",
      name: "Ines",
      direction: "DROPOFF" as const,
      startAddress: "x",
      startLat: 1,
      startLon: 2,
      destAddress: null,
      destLat: null,
      destLon: null,
    };
    render(
      <WhoCameList
        data={data([
          row({
            name: "Ines",
            back: {
              kind: "transit",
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
            there: { kind: "transit", row: { ...trip, mode: "UBER", route: null } },
          }),
        ])}
      />
    );
    expect(screen.getByText("Orange line")).toBeInTheDocument();
    expect(screen.getByText("Bus 160")).toBeInTheDocument();
    expect(screen.getByText("34 min")).toBeInTheDocument();
    expect(screen.getByText("Uber")).toBeInTheDocument();
  });

  it("uses the note alone when no trip was recorded, and beside the trips otherwise", () => {
    const { rerender } = render(
      <WhoCameList data={data([row({ name: "Priya", note: "Walked both ways" })])} />
    );
    expect(screen.getByText("Walked both ways")).toBeInTheDocument();
    expect(screen.queryByText("There")).not.toBeInTheDocument();

    rerender(
      <WhoCameList
        data={data([
          row({
            name: "Priya",
            note: "Left early",
            there: { kind: "rode", driver: "Maya" },
          }),
        ])}
      />
    );
    expect(screen.getByText("Left early")).toBeInTheDocument();
    expect(screen.getByText("There")).toBeInTheDocument();
  });

  it("says once that no trips were recorded when nobody has a trip or a note", () => {
    render(
      <WhoCameList
        data={data([row({ userId: "a", name: "Kit" }), row({ userId: "b", name: "Lou" })])}
      />
    );
    expect(screen.getAllByText("No trips were recorded for this one.")).toHaveLength(1);
    expect(screen.queryByText("No trip recorded")).not.toBeInTheDocument();
    expect(screen.getByText("Kit")).toBeInTheDocument();
    expect(screen.getByText("Lou")).toBeInTheDocument();
    expect(screen.queryByText("There")).not.toBeInTheDocument();
  });

  it("says no trip was recorded under a name when other people do have trips", () => {
    render(
      <WhoCameList
        data={data([
          row({ userId: "a", name: "Kit" }),
          row({ userId: "b", name: "Lou", there: { kind: "rode", driver: "Maya" } }),
        ])}
      />
    );
    expect(screen.getByText("No trip recorded")).toBeInTheDocument();
    expect(screen.queryByText("No trips were recorded for this one.")).not.toBeInTheDocument();
  });

  it("lets a note stand in for the one trip that was not recorded, and labels it otherwise", () => {
    const rode = { kind: "rode", driver: "Maya" } as const;
    const { rerender } = render(
      <WhoCameList data={data([row({ name: "Priya", note: "Walked there", back: rode })])} />
    );
    const there = screen.getByText("There").nextElementSibling!;
    expect(within(there as HTMLElement).getByText("Walked there")).toBeInTheDocument();
    expect(screen.queryByText("Note")).not.toBeInTheDocument();

    rerender(
      <WhoCameList
        data={data([row({ name: "Priya", note: "Left early", there: rode, back: rode })])}
      />
    );
    expect(screen.getByText("Note").nextElementSibling).toHaveTextContent("Left early");
  });

  it("puts guests under the member who brought them and lists the rest apart", () => {
    render(
      <WhoCameList
        data={data(
          [
            row({
              name: "Ines",
              guests: [
                { id: "g1", name: "Theo", rodeWith: "Maya", note: null },
                { id: "g2", name: "Sam", rodeWith: null, note: null },
              ],
            }),
          ],
          {
            otherGuests: [{ id: "g3", name: "Pat", rodeWith: null, note: "Took the metro" }],
            headcount: { members: 1, guests: 3 },
          }
        )}
      />
    );
    expect(screen.getByText("1 member · 3 guests")).toBeInTheDocument();
    expect(screen.getAllByText("Guest of Ines")).toHaveLength(2);
    expect(screen.getByText("Rode in Maya's car")).toBeInTheDocument();
    const rider = screen.getByText("Theo").closest("li")!;
    expect(within(rider).getByText("Guest of Ines")).toBeInTheDocument();
    expect(screen.getByText("Guest")).toBeInTheDocument();
    expect(screen.getByText("Took the metro")).toBeInTheDocument();
  });
});
