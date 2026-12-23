import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/bucket-list",
}));
vi.mock("@/app/actions/bucket-list", () => ({ saveBucketItemAction: vi.fn() }));
vi.mock("@/app/bucket-list/_components/bucket-gallery", () => ({
  BucketGallery: () => <div>gallery</div>,
}));

import { ItemModal, MissingItemModal } from "@/app/bucket-list/_components/item-modal";
import type { BucketItemView } from "@/lib/bucket-list-core";
import type { TimelineEntryView } from "@/lib/hangout-timeline-core";

const item: BucketItemView = {
  id: "b1",
  title: "Winter Dinner Catch-Up",
  notes: null,
  status: "DONE",
  season: null,
  seasonYear: null,
  suggestedById: null,
  suggestedByName: null,
  hangoutId: "h1",
  hangoutTitle: "Dinner",
  hangoutEnded: true,
  driveFolderId: "f1",
  coverFileId: null,
  photoCount: 3,
  firstPhotoId: null,
  place: "Jack Astor's",
  description: "A long dinner.",
  people: [
    { id: "u1", name: "Nirav Patel", avatarUrl: null, member: true, note: null },
    { id: null, name: "Guest One", avatarUrl: null, member: false, note: null },
  ],
  doneAt: new Date("2026-12-12T23:00:00Z"),
  createdAt: new Date("2026-12-01T00:00:00Z"),
  tags: [],
  discordMessageUrl: null,
  stops: [],
  hangoutCoverUrl: null,
  hangoutSlot: null,
  eventStart: null,
  eventMinutes: null,
};

const entry = (over: Partial<TimelineEntryView>): TimelineEntryView => ({
  id: "e1",
  at: "2026-12-12T20:00:00Z",
  kind: "plan.locked",
  family: "Plan",
  summary: "Nirav locked it in",
  actor: { id: "u1", name: "Nirav", avatarUrl: null },
  discordUrl: null,
  detail: null,
  ...over,
});

const admin = { id: "u1", role: "ADMIN" as const };

describe("ItemModal", () => {
  // the scroll area measures itself; jsdom has no ResizeObserver
  beforeAll(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  it("shows the item, its people, the hangout link and the gallery", () => {
    render(<ItemModal viewer={admin} item={item} timeline={[]} />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Winter Dinner Catch-Up")).toBeVisible();
    expect(screen.getByText("A long dinner.")).toBeVisible();
    expect(screen.getByText("Guest One")).toBeVisible();
    expect(screen.getByRole("link", { name: /Open hangout/ })).toHaveAttribute(
      "href",
      "/hub/hangouts/h1"
    );
    expect(screen.getAllByText("gallery").length).toBeGreaterThan(0);
  });

  it("lists entries with a Discord link on the bot's posts and expandable changes", async () => {
    render(
      <ItemModal
        viewer={admin}
        item={item}
        timeline={[
          entry({
            id: "e2",
            kind: "discord.posted",
            family: "Discord",
            summary: "STBot announced the locked-in time",
            actor: null,
            discordUrl: "https://discord.com/channels/g/c/m",
          }),
          entry({
            id: "e3",
            summary: "Bob edited Dinner",
            detail: { before: ["Title: Dinner"], after: ["Title: Winter Dinner"] },
          }),
        ]}
      />
    );
    expect(screen.getAllByText("STBot announced the locked-in time").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /View in Discord/ })[0]).toHaveAttribute(
      "href",
      "https://discord.com/channels/g/c/m"
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Show changes" })[0]);
    expect(screen.getAllByText("Title: Winter Dinner").length).toBeGreaterThan(0);
  });

  it("says so when nothing has happened and closes back to the list", async () => {
    render(<ItemModal viewer={admin} item={item} timeline={[]} />);
    expect(screen.getAllByText(/Nothing has happened yet/).length).toBeGreaterThan(0);
    await userEvent.keyboard("{Escape}");
    expect(replace).toHaveBeenCalledWith("/bucket-list", { scroll: false });
  });

  it("puts focus on the title when it opens", () => {
    render(<ItemModal viewer={admin} item={item} timeline={[]} />);
    expect(screen.getByRole("heading", { name: "Winter Dinner Catch-Up" })).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Winter Dinner Catch-Up" })).toBeVisible();
  });

  it("is a single column without a timeline when the item has no hangout", () => {
    render(<ItemModal viewer={admin} item={{ ...item, hangoutId: null }} timeline={[]} />);
    expect(screen.getByText("Winter Dinner Catch-Up")).toBeVisible();
    expect(screen.queryByText("Timeline")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing has happened yet/)).not.toBeInTheDocument();
  });

  it("shows who suggested it, its tags and a link to the Discord post", () => {
    render(
      <ItemModal
        viewer={admin}
        item={{
          ...item,
          status: "TODO",
          hangoutId: null,
          suggestedByName: "Alice",
          tags: ["food", "summer"],
          discordMessageUrl: "https://discord.com/channels/1/2/3",
        }}
        timeline={[]}
      />
    );
    expect(screen.getByText("Suggested by Alice")).toBeVisible();
    const tags = screen.getByRole("list", { name: "Tags" });
    expect(tags).toHaveTextContent("food");
    expect(tags).toHaveTextContent("summer");
    const link = screen.getByRole("link", { name: /View the Discord post/ });
    expect(link).toHaveAttribute("href", "https://discord.com/channels/1/2/3");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("leaves out the suggester, tags and Discord link when there are none", () => {
    render(<ItemModal viewer={admin} item={item} timeline={[]} />);
    expect(screen.queryByText(/Suggested by/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Tags" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Discord post/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Stops" })).not.toBeInTheDocument();
  });

  it("links to the event's Google Drive folder, in a new tab, beside the hangout link", () => {
    render(<ItemModal viewer={admin} item={item} timeline={[]} />);
    const drive = screen.getByRole("link", { name: /Open in Google Drive/ });
    expect(drive).toHaveAttribute("href", "https://drive.google.com/drive/folders/f1");
    expect(drive).toHaveAttribute("target", "_blank");
    expect(drive).toHaveAttribute("rel", expect.stringContaining("noopener"));
    // the logo is decorative: the words name the link
    expect(drive.querySelector("svg[aria-hidden=true]")).toBeInTheDocument();
    // both links live in the header row
    expect(drive.parentElement).toBe(
      screen.getByRole("link", { name: /Open hangout/ }).parentElement
    );
  });

  it("offers the Drive link without a hangout, and leaves it out when there is no folder", () => {
    const { unmount } = render(
      <ItemModal viewer={admin} item={{ ...item, hangoutId: null }} timeline={[]} />
    );
    expect(screen.getByRole("link", { name: /Open in Google Drive/ })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Open hangout/ })).not.toBeInTheDocument();
    unmount();

    render(<ItemModal viewer={admin} item={{ ...item, driveFolderId: null }} timeline={[]} />);
    expect(screen.queryByRole("link", { name: /Open in Google Drive/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open hangout/ })).toBeVisible();
  });

  describe("Edit (the one editor)", () => {
    const members = [
      { id: "u1", name: "Nirav Patel" },
      { id: "u2", name: "Ann" },
    ];

    it("puts a labelled pencil button beside the title, not among the link buttons", () => {
      render(<ItemModal viewer={admin} item={item} timeline={[]} members={members} />);
      const pencil = screen.getByRole("button", { name: "Edit" });
      const title = screen.getByRole("heading", { name: "Winter Dinner Catch-Up" });
      expect(pencil.parentElement).toBe(title.parentElement);
      expect(pencil).toHaveAttribute("title", "Edit");
    });

    it("opens the one editor with the saved event, and gives focus back on close", async () => {
      render(<ItemModal viewer={admin} item={item} timeline={[]} members={members} />);
      const button = screen.getByRole("button", { name: "Edit" });
      await userEvent.click(button);
      const dialog = await screen.findByRole("dialog", { name: "Edit" });
      expect(within(dialog).getByLabelText("Place")).toHaveValue("Jack Astor's");
      expect(within(dialog).getByRole("checkbox", { name: "Nirav Patel" })).toBeChecked();
      expect(within(dialog).getByRole("checkbox", { name: "Ann" })).not.toBeChecked();
      expect(within(dialog).getByRole("button", { name: "Remove guest Guest One" })).toBeVisible();

      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit" })).toBeNull());
      await waitFor(() => expect(button).toHaveFocus());
    });

    it("offers it to an admin for any item, and to others only for a plain idea they own", () => {
      const member = { id: "u9", role: "MEMBER" as const };
      const { rerender } = render(<ItemModal viewer={member} item={item} timeline={[]} />);
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

      rerender(<ItemModal viewer={admin} item={{ ...item, status: "IN_PLAN" }} timeline={[]} />);
      expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();

      const mine = { ...item, status: "TODO" as const, hangoutId: null, suggestedById: "u9" };
      rerender(<ItemModal viewer={member} item={mine} timeline={[]} />);
      expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();

      // a suggester cannot edit once the item has a hangout
      rerender(<ItemModal viewer={member} item={{ ...mine, hangoutId: "h1" }} timeline={[]} />);
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    });
  });

  it("summarizes the stops in order with their times and lengths", () => {
    render(
      <ItemModal
        viewer={admin}
        item={{
          ...item,
          stops: [
            { title: "Jack Astor's", when: "12:00 PM", durationMinutes: 90 },
            { title: "Walk by the river", when: null, durationMinutes: 45 },
            { title: "Ice cream", when: null, durationMinutes: 60 },
          ],
        }}
        timeline={[]}
      />
    );
    expect(screen.getByRole("heading", { name: "Stops" })).toBeVisible();
    expect(screen.getByText("12:00 PM")).toBeVisible();
    expect(screen.getByText("1 h 30 min")).toBeVisible();
    // a stop nothing pins to the clock shows its place in the order instead
    expect(screen.getByText("Stop 2")).toBeVisible();
    expect(screen.getByText("45 min")).toBeVisible();
    expect(screen.getByText("1 h")).toBeVisible();
  });

  it("is two columns only once the timeline has entries", () => {
    const { unmount } = render(<ItemModal viewer={admin} item={item} timeline={[]} />);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    unmount();
    render(<ItemModal viewer={admin} item={item} timeline={[entry({})]} />);
    expect(screen.getByRole("complementary")).toBeInTheDocument();
  });

  it("says an item is gone and clears the id from the link", async () => {
    replace.mockClear();
    render(<MissingItemModal />);
    expect(screen.getByText("That item no longer exists")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Back to the list" }));
    expect(replace).toHaveBeenCalledWith("/bucket-list", { scroll: false });
    replace.mockClear();
    await userEvent.keyboard("{Escape}");
    expect(replace).toHaveBeenCalledWith("/bucket-list", { scroll: false });
  });
});
