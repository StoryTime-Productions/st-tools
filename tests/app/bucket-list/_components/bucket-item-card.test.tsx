import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BucketItemCard } from "@/app/bucket-list/_components/bucket-item-card";
import type { BucketItemView } from "@/lib/bucket-list-core";

const actionMocks = vi.hoisted(() => ({
  deleteBucketItemAction: vi.fn(),
}));
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/app/actions/hangouts", () => ({ updateHangoutAction: vi.fn() }));
vi.mock("@/app/actions/bucket-list", () => actionMocks);
vi.mock("sonner", () => ({ toast: toastMocks }));
vi.mock("@/app/bucket-list/_components/bucket-item-dialog", () => ({
  BucketItemDialog: ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => (
    <div role="dialog" aria-label="Edit item">
      <button type="button" onClick={() => onOpenChange(false)}>
        Close edit
      </button>
    </div>
  ),
}));

vi.mock("@/app/hub/_components/hangout-dialog", () => ({
  HangoutDialog: ({
    items,
    initialItemId,
    onOpenChange,
  }: {
    items: { id: string; title: string }[];
    initialItemId: string;
    onOpenChange: (open: boolean) => void;
  }) => (
    <div role="dialog" aria-label="Plan a hangout">
      {initialItemId}:{items.map((entry) => entry.title).join(", ")}
      <button type="button" onClick={() => onOpenChange(false)}>
        Close plan
      </button>
    </div>
  ),
}));

const item = (over: Partial<BucketItemView> = {}): BucketItemView => ({
  id: "b1",
  title: "Camping",
  notes: "Bring snacks",
  status: "TODO",
  season: null,
  seasonYear: null,
  suggestedById: "u1",
  suggestedByName: "Alice Smith",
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
  ...over,
});

const owner = { id: "u1", role: "MEMBER" as const };

describe("BucketItemCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the title, notes and who suggested it", () => {
    render(<BucketItemCard item={item()} viewer={owner} />);

    expect(screen.getByRole("heading", { name: "Camping" })).toBeVisible();
    expect(screen.getByText("Bring snacks")).toBeVisible();
    expect(screen.getByText("Alice Smith")).toBeVisible();
  });

  it("falls back when the suggester is gone, and leaves out empty parts", () => {
    render(
      <BucketItemCard
        item={item({ notes: null, suggestedByName: null, suggestedById: null })}
        viewer={owner}
      />
    );

    expect(screen.getByText("Someone")).toBeVisible();
    expect(screen.queryByText("Bring snacks")).not.toBeInTheDocument();
    expect(screen.queryByText(/Season/)).not.toBeInTheDocument();
  });

  it("shows the season, tags and a link to the hangout", () => {
    render(
      <BucketItemCard
        item={item({
          status: "IN_PLAN",
          season: "SUMMER",
          seasonYear: 2027,
          tags: ["outdoors", "trip"],
          hangoutId: "h1",
          hangoutTitle: "Lake day",
        })}
        viewer={owner}
      />
    );

    // the column heading carries the season, so the card does not repeat it
    expect(screen.queryByText("Summer 2027")).not.toBeInTheDocument();
    expect(screen.getByText("outdoors")).toBeVisible();
    expect(screen.getByText("trip")).toBeVisible();
    expect(screen.getByRole("link", { name: /Lake day/ })).toHaveAttribute(
      "href",
      "/hub/hangouts/h1"
    );
  });

  it("shows the hangout's date, and its name only when it differs from the item's", () => {
    const { rerender } = render(
      <BucketItemCard
        item={item({
          title: "Lake day",
          hangoutId: "h1",
          hangoutTitle: "Lake day",
          hangoutSlot: "2027-07-10T10:00",
        })}
        viewer={owner}
      />
    );
    expect(screen.getByRole("link", { name: /Hangout:\s*Sat, Jul 10/ })).toBeInTheDocument();

    rerender(
      <BucketItemCard
        item={item({
          title: "Lake day",
          hangoutId: "h1",
          hangoutTitle: "Camping",
          hangoutSlot: null,
        })}
        viewer={owner}
      />
    );
    expect(
      screen.getByRole("link", { name: /Collecting availability\s*·\s*Camping/ })
    ).toBeInTheDocument();
  });

  it("shows the hangout's description and place instead of the item's notes", () => {
    render(
      <BucketItemCard
        item={item({
          status: "IN_PLAN",
          notes: "old idea",
          description: "Bring a jacket",
          hangoutId: "h1",
          place: "Lake house",
        })}
        viewer={owner}
      />
    );

    expect(screen.getByText("Bring a jacket")).toBeVisible();
    expect(screen.queryByText("old idea")).not.toBeInTheDocument();
    expect(screen.getByText("Lake house")).toBeVisible();
  });

  it("opens the item modal from the title of any card, linked to a hangout or not", () => {
    render(<BucketItemCard item={item({ id: "b9", title: "Go camping" })} viewer={owner} />);

    expect(screen.getByRole("link", { name: "Go camping" })).toHaveAttribute(
      "href",
      "/bucket-list?item=b9"
    );
  });

  it("names a linked hangout generically when its title is missing", () => {
    render(<BucketItemCard item={item({ hangoutId: "h1" })} viewer={owner} />);

    expect(screen.getByRole("link", { name: /Hangout/ })).toBeVisible();
  });

  it("shows its status as text, never as a control", () => {
    const { rerender } = render(<BucketItemCard item={item()} viewer={owner} />);
    expect(screen.getByText("To do")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Done:/ })).not.toBeInTheDocument();

    rerender(<BucketItemCard item={item({ status: "IN_PLAN" })} viewer={owner} />);
    expect(screen.getByText("In plan")).toBeInTheDocument();
  });

  it("has no Mark as done prompt for an ended hangout; the item moves on its own", () => {
    render(
      <BucketItemCard
        item={item({
          status: "IN_PLAN",
          hangoutId: "h1",
          hangoutTitle: "Lake day",
          hangoutEnded: true,
        })}
        viewer={owner}
      />
    );

    expect(screen.queryByRole("button", { name: "Mark as done" })).not.toBeInTheDocument();
    expect(screen.queryByText("That hangout has ended.")).not.toBeInTheDocument();
  });

  it("offers only admins Plan a hangout, and only on a To do item", async () => {
    const admin = { id: "u9", role: "ADMIN" as const };
    const { rerender } = render(<BucketItemCard item={item()} viewer={admin} />);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    expect(await screen.findByRole("menuitem", { name: "Plan a hangout" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Move to In plan" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Link a hangout" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    rerender(<BucketItemCard item={item({ status: "IN_PLAN" })} viewer={admin} />);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Plan a hangout" })).not.toBeInTheDocument();
  });

  it("gives a member only Edit and Delete on their own item, and nothing on someone else's", async () => {
    const { rerender } = render(
      <BucketItemCard item={item()} viewer={{ id: "u2", role: "MEMBER" }} />
    );
    expect(screen.queryByRole("button", { name: "Actions for Camping" })).not.toBeInTheDocument();

    rerender(<BucketItemCard item={item()} viewer={owner} />);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Plan a hangout" })).not.toBeInTheDocument();
  });

  it("leaves a Done item to the admins, even for the member who suggested it", async () => {
    const done = item({ status: "DONE" });
    const { rerender } = render(<BucketItemCard item={done} viewer={owner} />);
    expect(screen.queryByRole("button", { name: "Actions for Camping" })).not.toBeInTheDocument();

    rerender(<BucketItemCard item={done} viewer={{ id: "u9", role: "ADMIN" }} />);
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeVisible();
  });

  it("opens the hangout dialog on this item and returns focus to the menu when it closes", async () => {
    render(<BucketItemCard item={item()} viewer={{ id: "u9", role: "ADMIN" }} />);

    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Plan a hangout" }));
    expect(await screen.findByRole("dialog", { name: "Plan a hangout" })).toHaveTextContent(
      "b1:Camping"
    );

    await userEvent.click(screen.getByRole("button", { name: "Close plan" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Actions for Camping" })).toHaveFocus()
    );
  });

  it("has no Edit for an item with a hangout, even for an admin", async () => {
    render(
      <BucketItemCard
        item={item({ status: "DONE", hangoutId: "h1" })}
        viewer={{ id: "u9", role: "ADMIN" }}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    expect(await screen.findByRole("menuitem", { name: "Delete" })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("opens the edit dialog from the menu and returns focus to the menu when it closes", async () => {
    render(<BucketItemCard item={item()} viewer={owner} />);

    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    expect(await screen.findByRole("dialog", { name: "Edit item" })).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Close edit" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Actions for Camping" })).toHaveFocus()
    );
  });

  it("asks before deleting and does nothing on cancel", async () => {
    render(<BucketItemCard item={item()} viewer={owner} />);

    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("Delete this item?")).toBeVisible();
    expect(screen.getByText(/"Camping" will be deleted/)).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Delete this item?")).not.toBeInTheDocument());
    expect(actionMocks.deleteBucketItemAction).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Actions for Camping" })).toHaveFocus()
    );
  });

  it("warns that the hangout goes with an item that has one, and that the photos are kept", async () => {
    render(
      <BucketItemCard
        item={item({ status: "IN_PLAN", hangoutId: "h1", hangoutTitle: "Camping" })}
        viewer={{ id: "admin", role: "ADMIN" }}
      />
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText(/along with its hangout and everything on it/)).toBeVisible();
    expect(screen.getByText(/photo folder in Google Drive is kept/)).toBeVisible();
  });

  it("deletes once confirmed, reporting a failure first", async () => {
    actionMocks.deleteBucketItemAction
      .mockResolvedValueOnce({ error: "Only an admin can change this." })
      .mockResolvedValueOnce({ success: true });
    render(<BucketItemCard item={item()} viewer={owner} />);

    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledWith("Only an admin can change this.")
    );

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Actions for Camping" })).toBeEnabled()
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Camping" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Item deleted"));
    expect(actionMocks.deleteBucketItemAction).toHaveBeenCalledWith("b1");
  });
});

describe("BucketItemCard on a Done item", () => {
  it("shows the photo-first Done card, linked to its modal", () => {
    render(
      <BucketItemCard
        item={item({
          status: "DONE",
          hangoutId: "h1",
          hangoutTitle: "Lake day",
          doneAt: new Date("2026-11-09T20:00:00Z"),
        })}
        viewer={{ id: "u9", role: "ADMIN" }}
      />
    );

    expect(screen.getByRole("link", { name: "Camping" })).toHaveAttribute(
      "href",
      "/bucket-list?item=b1"
    );
    expect(screen.getByText("Nov 9, 2026")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Photos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Done:/ })).not.toBeInTheDocument();
  });
});
