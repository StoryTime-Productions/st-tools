import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { BucketListView } from "@/app/bucket-list/_components/bucket-list-view";
import type { BucketItemView } from "@/lib/bucket-list-core";

vi.mock("@/app/bucket-list/_components/bucket-item-card", () => ({
  BucketItemCard: ({ item }: { item: BucketItemView }) => <div>card:{item.title}</div>,
}));
vi.mock("@/app/hub/_components/hangout-dialog", () => ({
  HangoutDialog: () => <button type="button">New hangout</button>,
}));
vi.mock("@/app/actions/hangouts", () => ({ updatePastEventAction: vi.fn() }));
vi.mock("@/app/bucket-list/_components/bucket-item-dialog", () => ({
  BucketItemDialog: () => <button type="button">Add an item</button>,
}));

const item = (id: string, status: BucketItemView["status"]): BucketItemView => ({
  id,
  title: id,
  notes: null,
  status,
  season: null,
  seasonYear: null,
  suggestedById: "u1",
  suggestedByName: "Alice",
  hangoutId: null,
  hangoutTitle: null,
  hangoutEnded: false,
  driveFolderId: null,
  coverFileId: null,
  photoCount: null,
  firstPhotoId: null,
  place: null,
  description: null,
  people: [],
  doneAt: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  tags: [],
  discordMessageUrl: null,
  stops: [],
  hangoutCoverUrl: null,
  hangoutSlot: null,
  eventStart: null,
  eventMinutes: null,
});

const viewer = { id: "u1", role: "MEMBER" as const };

vi.mock("@/app/bucket-list/_components/item-modal", () => ({
  ItemModal: () => null,
  MissingItemModal: () => null,
}));

describe("BucketListView", () => {
  it("shows the three status columns with counts and their cards", () => {
    render(
      <BucketListView
        grouped={{
          TODO: [item("Camping", "TODO"), item("Karaoke", "TODO")],
          IN_PLAN: [item("Cabin", "IN_PLAN")],
          DONE: [item("Skating", "DONE")],
        }}
        viewer={viewer}
      />
    );

    // the workspace header carries the page title, so the list adds none of its own
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    const todo = screen.getByRole("region", { name: /To do/ });
    expect(within(todo).getByText("2")).toBeVisible();
    expect(within(todo).getByText("card:Camping")).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: /In plan/ })).getByText("card:Cabin")
    ).toBeVisible();
    expect(
      within(screen.getByRole("region", { name: /Done/ })).getByText("card:Skating")
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Add an item" })).toBeVisible();
  });

  it("puts a column's cards under season headings", () => {
    render(
      <BucketListView
        grouped={{
          TODO: [
            { ...item("Camping", "TODO"), season: "SUMMER", seasonYear: 2027 },
            item("Karaoke", "TODO"),
          ],
          IN_PLAN: [],
          DONE: [],
        }}
        viewer={viewer}
      />
    );

    const todo = screen.getByRole("region", { name: /To do/ });
    expect(
      within(todo)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent)
    ).toEqual(["Summer 2027", "No season"]);
  });

  it("gives an empty column its own hint while other columns have items", () => {
    render(
      <BucketListView
        grouped={{ TODO: [item("Camping", "TODO")], IN_PLAN: [], DONE: [] }}
        viewer={{ id: "a", role: "ADMIN" }}
      />
    );

    expect(screen.getByText("Nothing in plan")).toBeVisible();
    expect(screen.getByText("Nothing done yet")).toBeVisible();
    expect(screen.queryByText("Nothing to do yet")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add an item" })).toBeVisible();
  });

  it("shows one page-level empty state when the list has no items", () => {
    render(<BucketListView grouped={{ TODO: [], IN_PLAN: [], DONE: [] }} viewer={viewer} />);

    expect(screen.getByRole("heading", { name: "The list is empty" })).toBeVisible();
    expect(screen.queryByText("Nothing in plan")).not.toBeInTheDocument();
  });
});

describe("BucketListView hangout state", () => {
  const state = {
    phase: "COLLECTING" as const,
    unpaid: 0,
    toConfirm: 0,
    deadline: "2027-01-02T23:00:00.000Z",
    deadlinePassed: false,
    needsAvailability: false,
    owedCents: 0,
  };

  it("gathers what the viewer owes or has not answered, with a way to each", () => {
    render(
      <BucketListView
        grouped={{
          TODO: [],
          IN_PLAN: [
            {
              ...item("Bowling", "IN_PLAN"),
              hangoutId: "h1",
              hangoutState: { ...state, needsAvailability: true },
            },
          ],
          DONE: [
            {
              ...item("Market", "DONE"),
              hangoutId: "h2",
              hangoutState: { ...state, phase: "SETTLING_UP", unpaid: 2, owedCents: 1850 },
            },
          ],
        }}
        viewer={viewer}
      />
    );

    const strip = screen.getByRole("region", { name: /Needs you/ });
    expect(within(strip).getByText("Availability due Jan 2, 6:00 PM")).toBeVisible();
    expect(
      within(strip).getByRole("link", { name: "Add my availability: Bowling" })
    ).toHaveAttribute("href", "/hub/hangouts/h1");
    expect(within(strip).getByText(/You owe \$18\.50/)).toBeVisible();
    expect(screen.getByRole("heading", { level: 3, name: "Settling up" })).toBeVisible();
  });

  it("has no strip when nothing is waiting, and offers planning to admins only", () => {
    const grouped = { TODO: [item("Camping", "TODO")], IN_PLAN: [], DONE: [] };
    const { rerender } = render(<BucketListView grouped={grouped} viewer={viewer} />);
    expect(screen.queryByRole("region", { name: /Needs you/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New hangout" })).not.toBeInTheDocument();
    rerender(<BucketListView grouped={grouped} viewer={{ id: "a", role: "ADMIN" }} />);
    expect(screen.getByRole("button", { name: "New hangout" })).toBeVisible();
  });
});
