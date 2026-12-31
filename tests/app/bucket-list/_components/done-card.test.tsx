import { describe, expect, it, vi } from "vitest";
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
  driveFolderId: "f1",
  coverFileId: null,
  photoCount: 2,
  firstPhotoId: "p1",
  place: "Jack Astor's Dorval",
  description: "Celebrating a birthday.",
  people: [],
  doneAt: new Date("2026-03-08T17:00:00Z"),
  createdAt: new Date("2026-03-01T00:00:00Z"),
  tags: [],
  discordMessageUrl: null,
  stops: [],
  hangoutCoverUrl: null,
  hangoutSlot: null,
  eventStart: null,
  eventMinutes: null,
  ...over,
});

const person = (name: string, member = false) => ({
  note: null,
  id: member ? `m-${name}` : null,
  name,
  avatarUrl: null,
  member,
});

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

  it("uses the first photo as the cover and counts the photos", () => {
    const { container } = render(<DoneCard item={item()} href={null} />);

    expect(screen.getByText("2 photos")).toBeVisible();
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/api/bucket-list/photos/p1?size=thumb"
    );
  });

  it("prefers a pinned cover and says 1 photo for a single one", () => {
    const { container } = render(
      <DoneCard item={item({ coverFileId: "pin", photoCount: 1 })} href={null} />
    );

    expect(screen.getByText("1 photo")).toBeVisible();
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/api/bucket-list/photos/pin?size=thumb"
    );
  });

  it("hangs the hangout's cover image over the photo only when it has one", () => {
    const { container, rerender } = render(
      <DoneCard item={item({ hangoutId: "h1", hangoutCoverUrl: "/cover.png" })} href="/x" />
    );
    expect(container.querySelector('img[src="/cover.png"]')).not.toBeNull();

    rerender(<DoneCard item={item({ hangoutId: "h1" })} href="/x" />);
    expect(container.querySelector('img[src="/cover.png"]')).toBeNull();
  });

  it("is the slim strip from the first paint when there is nothing to show", () => {
    for (const over of [
      { photoCount: 0, firstPhotoId: null },
      { photoCount: null, firstPhotoId: null },
      { driveFolderId: null, photoCount: null, firstPhotoId: null },
    ]) {
      const { container, unmount } = render(<DoneCard item={item(over)} href={null} />);
      expect(container.querySelector(".h-12")).toBeInTheDocument();
      expect(container.querySelector("img")).not.toBeInTheDocument();
      expect(screen.queryByText("No photos yet") !== null).toBe(
        over.photoCount === 0 || over.driveFolderId === null
      );
      unmount();
    }
  });

  it("falls back to the strip when the cover image breaks", async () => {
    const { container } = render(<DoneCard item={item()} href={null} />);
    fireEvent.error(container.querySelector("img")!);

    await waitFor(() => expect(container.querySelector("img")).not.toBeInTheDocument());
    expect(container.querySelector(".h-12")).toBeInTheDocument();
  });

  it("never asks the network for photos itself", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<DoneCard item={item()} href={null} />);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
