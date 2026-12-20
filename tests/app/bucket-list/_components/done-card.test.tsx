import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DoneCard } from "@/app/bucket-list/_components/done-card";
import type { BucketItemView } from "@/lib/bucket-list-core";

const item = (over: Partial<BucketItemView> = {}): BucketItemView => ({
  id: "b1",
  title: "Dinner",
  notes: null,
  status: "DONE",
  season: null,
  seasonYear: null,
  suggestedById: "u1",
  suggestedByName: "Alice",
  hangoutId: "h1",
  hangoutTitle: "Dinner",
  hangoutEnded: true,
  driveFolderId: null,
  coverFileId: null,
  place: "Jack Astor's Dorval",
  description: "Celebrating a birthday.",
  people: [],
  doneAt: new Date("2026-03-08T17:00:00Z"),
  createdAt: new Date("2026-03-01T00:00:00Z"),
  tags: [],
  ...over,
});

const person = (name: string, member = false) => ({ name, avatarUrl: null, member });

const fetchMock = vi.fn();

function photosReply(photos: { id: string }[], state = "ok") {
  fetchMock.mockResolvedValue({ json: async () => ({ state, photos }) });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("DoneCard", () => {
  it("shows the title as the card's link, the date, place and description", () => {
    render(<DoneCard item={item()} href="/hub/hangouts/h1" />);

    expect(screen.getByRole("link", { name: "Dinner" })).toHaveAttribute(
      "href",
      "/hub/hangouts/h1"
    );
    expect(screen.getByText("Mar 8, 2026")).toBeVisible();
    expect(screen.getByText("Jack Astor's Dorval")).toBeVisible();
    expect(screen.getByText("Celebrating a birthday.")).toBeVisible();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("leaves out what is missing and links nowhere without a target", () => {
    render(<DoneCard item={item({ place: null, description: null, doneAt: null })} href={null} />);

    expect(screen.getByRole("heading", { name: "Dinner" })).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText("Celebrating a birthday.")).not.toBeInTheDocument();
    expect(screen.queryByText("Jack Astor's Dorval")).not.toBeInTheDocument();
  });

  it("puts the actions above the card", () => {
    render(<DoneCard item={item()} href={null} actions={<button type="button">Menu</button>} />);
    expect(screen.getByRole("button", { name: "Menu" })).toBeVisible();
  });

  it("names the people in one label, with a +N for the rest", () => {
    const names = ["Ann", "Bo", "Cy", "Di", "Ed", "Flo", "Gus"];
    const { rerender } = render(
      <DoneCard item={item({ people: names.map((name) => person(name, true)) })} href={null} />
    );
    expect(screen.getByRole("img", { name: "With Ann, Bo, Cy and 4 more" })).toBeVisible();
    expect(screen.getByText("+2")).toBeInTheDocument();

    rerender(<DoneCard item={item({ people: [person("Ann")] })} href={null} />);
    expect(screen.getByRole("img", { name: "With Ann" })).toBeVisible();
    rerender(<DoneCard item={item({ people: [person("Ann"), person("Bo")] })} href={null} />);
    expect(screen.getByRole("img", { name: "With Ann and Bo" })).toBeVisible();
    rerender(<DoneCard item={item({ people: [] })} href={null} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("uses the first photo as the cover and counts the photos", async () => {
    photosReply([{ id: "p1" }, { id: "p2" }]);
    const { container } = render(<DoneCard item={item({ driveFolderId: "f1" })} href={null} />);

    expect(await screen.findByText("2 photos")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledWith("/api/bucket-list/items/b1/photos");
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/api/bucket-list/photos/p1?size=thumb"
    );
  });

  it("prefers a pinned cover and says 1 photo for a single one", async () => {
    photosReply([{ id: "p1" }]);
    const { container } = render(
      <DoneCard item={item({ driveFolderId: "f1", coverFileId: "pin" })} href={null} />
    );

    expect(await screen.findByText("1 photo")).toBeVisible();
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/api/bucket-list/photos/pin?size=thumb"
    );
  });

  it("falls back to a slim strip with no photos, a failed load or a broken cover", async () => {
    photosReply([], "not-shared");
    const empty = render(<DoneCard item={item({ driveFolderId: "f1" })} href={null} />);
    await waitFor(() => expect(empty.container.querySelector(".h-12")).toBeInTheDocument());
    expect(empty.container.querySelector("img")).not.toBeInTheDocument();
    empty.unmount();

    fetchMock.mockRejectedValue(new Error("offline"));
    const failed = render(<DoneCard item={item({ driveFolderId: "f1" })} href={null} />);
    await waitFor(() => expect(failed.container.querySelector(".h-12")).toBeInTheDocument());
    failed.unmount();

    photosReply([{ id: "p1" }]);
    const broken = render(<DoneCard item={item({ driveFolderId: "f1" })} href={null} />);
    const image = await waitFor(() => {
      const found = broken.container.querySelector("img");
      expect(found).toBeInTheDocument();
      return found!;
    });
    fireEvent.error(image);
    await waitFor(() => expect(broken.container.querySelector("img")).not.toBeInTheDocument());
    expect(broken.container.querySelector(".h-12")).toBeInTheDocument();
  });

  it("has no strip and no pill for an item without a Drive folder", () => {
    const { container } = render(<DoneCard item={item()} href={null} />);
    expect(container.querySelector(".h-12")).toBeInTheDocument();
    expect(screen.queryByText(/photo/)).not.toBeInTheDocument();
  });
});
