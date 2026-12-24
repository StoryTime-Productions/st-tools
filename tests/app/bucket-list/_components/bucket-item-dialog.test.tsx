import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BucketItemDialog } from "@/app/bucket-list/_components/bucket-item-dialog";
import type { BucketItemView } from "@/lib/bucket-list-core";

const actionMocks = vi.hoisted(() => ({ saveBucketItemAction: vi.fn() }));
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

const updateHangout = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }));
vi.mock("@/app/actions/hangouts", () => ({ updateHangoutAction: updateHangout }));
vi.mock("@/app/actions/bucket-list", () => actionMocks);
vi.mock("sonner", () => ({ toast: toastMocks }));
// Radix Select needs pointer APIs jsdom lacks; a native select exercises the same handlers
vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (next: string) => void;
    children: ReactNode;
  }) => (
    <select aria-label="Season" value={value} onChange={(e) => onValueChange(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));

const existing = (over: Partial<BucketItemView> = {}): BucketItemView => ({
  id: "b1",
  title: "Camping",
  notes: "Bring snacks",
  status: "TODO",
  season: "SUMMER",
  seasonYear: 2027,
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
  tags: ["outdoors"],
  discordMessageUrl: null,
  stops: [],
  hangoutCoverUrl: null,
  hangoutSlot: null,
  eventStart: null,
  eventMinutes: null,
  ...over,
});

async function openAdd() {
  render(<BucketItemDialog />);
  await userEvent.click(screen.getByRole("button", { name: "Add an item" }));
  return screen.findByRole("dialog");
}

describe("BucketItemDialog (add)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actionMocks.saveBucketItemAction.mockResolvedValue({ success: true });
  });

  it("keeps the submit disabled until there is a title", async () => {
    await openAdd();

    expect(screen.getByRole("button", { name: "Add item" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Title"), "Escape room");
    expect(screen.getByRole("button", { name: "Add item" })).toBeEnabled();
  });

  it("saves a title with notes and closes", async () => {
    await openAdd();

    await userEvent.type(screen.getByLabelText("Title"), "Escape room");
    await userEvent.type(screen.getByLabelText("Description (optional)"), "the hard one");
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Item added"));
    expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith({
      id: undefined,
      title: "Escape room",
      notes: "the hard one",
      season: null,
      seasonYear: null,
      tags: [],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows a server refusal as an alert and stays open", async () => {
    actionMocks.saveBucketItemAction.mockResolvedValue({ error: "Pick a valid year." });
    await openAdd();

    await userEvent.type(screen.getByLabelText("Title"), "Beach");
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Pick a valid year.");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(toastMocks.success).not.toHaveBeenCalled();
  });

  it("sends a season and year once a season is picked", async () => {
    await openAdd();
    const year = screen.getByLabelText("Year (optional)");
    expect(year).toBeDisabled();

    await userEvent.type(screen.getByLabelText("Title"), "Beach");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "SPRING" } });
    expect(year).toBeEnabled();
    await userEvent.type(year, "2027");
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() =>
      expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith(
        expect.objectContaining({ season: "SPRING", seasonYear: 2027 })
      )
    );
  });

  it("clears and disables the year when the season is removed", async () => {
    await openAdd();

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "SPRING" } });
    await userEvent.type(screen.getByLabelText("Year (optional)"), "2027");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "none" } });

    expect(screen.getByLabelText("Year (optional)")).toHaveValue(null);
    expect(screen.getByLabelText("Year (optional)")).toBeDisabled();
  });

  it("sends a season without a year when the year is left empty", async () => {
    await openAdd();

    await userEvent.type(screen.getByLabelText("Title"), "Beach");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "FALL" } });
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() =>
      expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith(
        expect.objectContaining({ season: "FALL", seasonYear: null })
      )
    );
  });

  it("lets any member type their own tags with the button or Enter", async () => {
    await openAdd();
    const field = screen.getByLabelText("New tag");
    expect(screen.queryByRole("list", { name: "Tags on this item" })).not.toBeInTheDocument();

    await userEvent.type(field, "games");
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(screen.getByRole("button", { name: "Remove tag games" })).toBeVisible();
    expect(field).toHaveValue("");

    await userEvent.type(field, "night  market{Enter}");
    expect(screen.getByRole("button", { name: "Remove tag night market" })).toBeVisible();
    // Enter in the tag field adds the tag, it does not submit the form
    expect(actionMocks.saveBucketItemAction).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText("Title"), "Crawl");
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));
    await waitFor(() =>
      expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith(
        expect.objectContaining({ tags: ["games", "night market"] })
      )
    );
  });

  it("ignores a blank tag and a repeat in any letter case, and other keys do not add", async () => {
    await openAdd();
    const field = screen.getByLabelText("New tag");

    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(screen.queryByRole("list", { name: "Tags on this item" })).not.toBeInTheDocument();

    await userEvent.type(field, "Food{Enter}");
    await userEvent.type(field, "food{Enter}");
    expect(screen.getAllByRole("button", { name: /Remove tag/ })).toHaveLength(1);

    await userEvent.type(field, "x");
    fireEvent.keyDown(field, { key: "a" });
    expect(field).toHaveValue("x");
  });

  it("removes a tag again and keeps focus in the form", async () => {
    await openAdd();

    await userEvent.type(screen.getByLabelText("New tag"), "food{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Remove tag food" }));

    expect(screen.queryByRole("button", { name: "Remove tag food" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("New tag")).toHaveFocus();
  });

  it("counts a tag that was typed but not added when the item is saved", async () => {
    await openAdd();

    await userEvent.type(screen.getByLabelText("Title"), "Crawl");
    await userEvent.type(screen.getByLabelText("New tag"), "food{Enter}");
    await userEvent.type(screen.getByLabelText("New tag"), "late");
    await userEvent.click(screen.getByRole("button", { name: "Add item" }));

    await waitFor(() =>
      expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith(
        expect.objectContaining({ tags: ["food", "late"] })
      )
    );
  });
});

describe("BucketItemDialog (edit)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actionMocks.saveBucketItemAction.mockResolvedValue({ success: true });
  });

  it("removes a hangout's thread link when the field is cleared", async () => {
    render(
      <BucketItemDialog
        item={{ ...existing(), hangoutId: "h1" }}
        threadUrl="https://discord.com/channels/1/2"
        open
        onOpenChange={vi.fn()}
      />
    );
    await userEvent.clear(screen.getByLabelText("Discord thread link"));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(updateHangout).toHaveBeenCalledWith(
        expect.objectContaining({ hangoutId: "h1", discordThreadUrl: null })
      )
    );
  });

  it("starts from the saved item and saves it by id", async () => {
    const onOpenChange = vi.fn();
    render(<BucketItemDialog item={existing()} open onOpenChange={onOpenChange} />);

    expect(screen.getByRole("heading", { name: "Edit" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add an item" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Camping");
    expect(screen.getByLabelText("Description (optional)")).toHaveValue("Bring snacks");
    expect(screen.getByRole("combobox")).toHaveValue("SUMMER");
    expect(screen.getByLabelText("Year (optional)")).toHaveValue(2027);
    expect(screen.getByRole("button", { name: "Remove tag outdoors" })).toBeVisible();

    await userEvent.clear(screen.getByLabelText("Title"));
    await userEvent.type(screen.getByLabelText("Title"), "Camping trip");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Saved"));
    expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith({
      id: "b1",
      title: "Camping trip",
      notes: "Bring snacks",
      season: "SUMMER",
      seasonYear: 2027,
      tags: ["outdoors"],
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("never offers a photos folder: the app owns it, on a new item and on an edit", async () => {
    render(
      <BucketItemDialog item={existing({ driveFolderId: "1AbCdEfGhIjKlMnOpQrStUvWx" })} open />
    );
    expect(screen.queryByLabelText(/Photos folder/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Google Drive folder/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(actionMocks.saveBucketItemAction).toHaveBeenCalled());
    expect(actionMocks.saveBucketItemAction.mock.calls[0][0]).not.toHaveProperty("driveFolder");
  });

  it("does not offer the photos folder on a new item", async () => {
    render(<BucketItemDialog />);
    await userEvent.click(screen.getByRole("button", { name: "Add an item" }));
    expect(screen.queryByLabelText(/Photos folder/)).not.toBeInTheDocument();
  });

  it("hides the season and year on a Done item and says the app sets them", async () => {
    render(
      <BucketItemDialog
        item={existing({ status: "DONE", season: "FALL", seasonYear: 2026 })}
        open
      />
    );
    expect(screen.queryByLabelText("Year (optional)")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText(/set by the app from when the hangout happened/)).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(actionMocks.saveBucketItemAction).toHaveBeenCalledWith(
        expect.objectContaining({ id: "b1", season: null, seasonYear: null })
      )
    );
  });

  it("starts empty for an item with no notes, season or year", () => {
    render(
      <BucketItemDialog
        item={existing({ notes: null, season: null, seasonYear: null, tags: [] })}
        open
      />
    );

    expect(screen.getByLabelText("Description (optional)")).toHaveValue("");
    expect(screen.getByRole("combobox")).toHaveValue("none");
    expect(screen.getByLabelText("Year (optional)")).toHaveValue(null);
  });

  it("tells the parent when it is dismissed", async () => {
    const onOpenChange = vi.fn();
    render(<BucketItemDialog item={existing()} open onOpenChange={onOpenChange} />);

    await userEvent.type(screen.getByLabelText("Title"), " DISCARDED");
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("does not close while a save is in flight", async () => {
    let finish: (value: { success: true }) => void = () => {};
    actionMocks.saveBucketItemAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const onOpenChange = vi.fn();
    render(<BucketItemDialog item={existing()} open onOpenChange={onOpenChange} />);

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("button", { name: "Saving..." })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();

    finish({ success: true });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe("BucketItemDialog (reopening an add dialog)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("starts blank again after being dismissed with text typed", async () => {
    await openAdd();
    await userEvent.type(screen.getByLabelText("Title"), "Half typed");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Add an item" }));
    expect(await screen.findByLabelText("Title")).toHaveValue("");
  });
});

describe("BucketItemDialog (an item with a hangout)", () => {
  const members = [
    { id: "u1", name: "Maya" },
    { id: "u2", name: "Priya" },
  ];
  const finished = (over: Partial<BucketItemView> = {}) =>
    existing({
      status: "DONE",
      hangoutId: "h1",
      title: "Movie night",
      description: "Saw the film",
      place: "Cinema",
      eventStart: "21:25",
      eventMinutes: 155,
      people: [
        { id: "u1", name: "Maya", avatarUrl: null, member: true, note: "Drove" },
        { id: null, name: "Sam", avatarUrl: null, member: false, note: "Rode with Maya" },
      ],
      ...over,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    actionMocks.saveBucketItemAction.mockResolvedValue({ success: true });
  });

  it("edits the hangout's description and place in the same window, with no event fields yet", async () => {
    render(
      <BucketItemDialog
        item={existing({ status: "IN_PLAN", hangoutId: "h1", place: "Cabin" })}
        open
      />
    );

    expect(screen.getByLabelText("Description (optional)")).toBeVisible();
    expect(screen.getByLabelText("Place")).toHaveValue("Cabin");
    expect(screen.queryByLabelText("Started at")).not.toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Place"));
    await userEvent.type(screen.getByLabelText("Place"), "Lake house");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(actionMocks.saveBucketItemAction).toHaveBeenCalled());
    const sent = actionMocks.saveBucketItemAction.mock.calls[0][0];
    expect(sent.place).toBe("Lake house");
    expect(sent).not.toHaveProperty("event");
  });

  it("shows when it ran, who came and how each got there, only to an admin with the members", async () => {
    const { unmount } = render(<BucketItemDialog item={finished()} open />);
    expect(screen.queryByLabelText("Started at")).not.toBeInTheDocument();
    unmount();

    render(<BucketItemDialog item={finished()} members={members} open />);
    expect(screen.getByLabelText("Started at")).toHaveValue("21:25");
    expect(screen.getByLabelText("Length (minutes)")).toHaveValue(155);
    expect(screen.getByText(/^Ends at 12:00 a\.m\. \(next day\)/)).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Maya" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Priya" })).not.toBeChecked();
    expect(screen.getByLabelText("How Maya got there and back")).toHaveValue("Drove");
    expect(screen.getByLabelText("How Sam got there and back")).toHaveValue("Rode with Maya");
    // an unticked member has no travel note to fill in
    expect(screen.queryByLabelText("How Priya got there and back")).not.toBeInTheDocument();
  });

  it("saves the time, length, members and guests with their notes", async () => {
    render(<BucketItemDialog item={finished()} members={members} open />);

    await userEvent.click(screen.getByRole("checkbox", { name: "Priya" }));
    await userEvent.type(screen.getByLabelText("How Priya got there and back"), "Met us there");
    await userEvent.type(screen.getByLabelText("New guest"), "Tracey");
    await userEvent.click(screen.getByRole("button", { name: "Add guest" }));
    await userEvent.type(screen.getByLabelText("How Tracey got there and back"), "Walked");
    await userEvent.click(screen.getByRole("button", { name: "Remove guest Sam" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(actionMocks.saveBucketItemAction).toHaveBeenCalled());
    expect(actionMocks.saveBucketItemAction.mock.calls[0][0]).toMatchObject({
      id: "b1",
      place: "Cinema",
      event: {
        startTime: "21:25",
        minutes: 155,
        members: [
          { userId: "u1", note: "Drove" },
          { userId: "u2", note: "Met us there" },
        ],
        guests: [{ name: "Tracey", note: "Walked" }],
      },
    });
  });

  it("does not offer a season on a finished event", () => {
    render(<BucketItemDialog item={finished()} members={members} open />);
    expect(screen.queryByLabelText("Season (optional)")).not.toBeInTheDocument();
  });
});
