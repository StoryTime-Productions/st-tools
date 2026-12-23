import { useRef, useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const actionMocks = vi.hoisted(() => ({ updatePastEventAction: vi.fn() }));
const toastMocks = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("@/app/actions/hangouts", () => actionMocks);
vi.mock("sonner", () => ({ toast: toastMocks }));

import { EditEventDialog, withGuest } from "@/app/bucket-list/_components/edit-event-dialog";
import type { BucketItemView } from "@/lib/bucket-list-core";

const members = [
  { id: "u1", name: "Ann" },
  { id: "u2", name: "Bob" },
  { id: "u3", name: "Cy" },
];

const item = (over: Partial<BucketItemView> = {}): BucketItemView => ({
  id: "b1",
  title: "Movie night",
  notes: null,
  status: "DONE",
  season: "WINTER",
  seasonYear: 2026,
  suggestedById: null,
  suggestedByName: null,
  hangoutId: "h1",
  hangoutTitle: "Movie night",
  hangoutEnded: true,
  driveFolderId: null,
  coverFileId: null,
  photoCount: null,
  firstPhotoId: null,
  place: "Old cinema",
  description: "A film.",
  people: [
    { id: "u1", name: "Ann", avatarUrl: null, member: true },
    { id: null, name: "Denmar", avatarUrl: null, member: false },
  ],
  doneAt: new Date("2026-12-18T22:00:00Z"),
  createdAt: new Date("2026-12-01T00:00:00Z"),
  tags: [],
  discordMessageUrl: null,
  stops: [],
  hangoutCoverUrl: null,
  hangoutSlot: null,
  ...over,
});

describe("withGuest", () => {
  it("adds a trimmed name once, ignoring blanks and case", () => {
    expect(withGuest([], "  Tracey ")).toEqual(["Tracey"]);
    expect(withGuest(["Tracey"], "tracey")).toEqual(["Tracey"]);
    expect(withGuest(["Tracey"], "   ")).toEqual(["Tracey"]);
    expect(withGuest(["Tracey"], "Robin")).toEqual(["Tracey", "Robin"]);
  });
});

describe("EditEventDialog", () => {
  // the checkbox measures itself; jsdom has no ResizeObserver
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

  beforeEach(() => {
    vi.clearAllMocks();
    actionMocks.updatePastEventAction.mockResolvedValue({ success: true });
  });

  it("starts from the saved event: place, line, ticked members and guest chips", () => {
    render(<EditEventDialog item={item()} members={members} onOpenChange={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "Edit event" })).toBeVisible();
    expect(screen.getByLabelText("Place")).toHaveValue("Old cinema");
    expect(screen.getByLabelText("One line about the day (optional)")).toHaveValue("A film.");
    expect(screen.getByRole("checkbox", { name: "Ann" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Bob" })).not.toBeChecked();
    expect(screen.getByText("Members who came (1)")).toBeVisible();
    expect(screen.getByRole("button", { name: "Remove guest Denmar" })).toBeVisible();
    // the dialog says what saving does to other people and to the shared Drive folder
    expect(screen.getByText(/Nobody is notified/)).toBeVisible();
    expect(screen.getByText(/photo folder in Google Drive is renamed/)).toBeVisible();
    expect(screen.getByText(/Anyone you leave unticked is recorded as not there/)).toBeVisible();
    expect(screen.getByPlaceholderText("Guest name")).toBeVisible();
  });

  it("focuses the first field on a mouse screen, but not on a touch screen (no keyboard pop-up)", () => {
    const matchMedia = (coarse: boolean) =>
      vi.fn().mockImplementation((query: string) => ({
        matches: coarse && query === "(pointer: coarse)",
        media: query,
      }));

    vi.stubGlobal("matchMedia", matchMedia(false));
    const mouse = render(
      <EditEventDialog item={item()} members={members} onOpenChange={vi.fn()} />
    );
    expect(screen.getByLabelText("Place")).toHaveFocus();
    mouse.unmount();

    vi.stubGlobal("matchMedia", matchMedia(true));
    render(<EditEventDialog item={item()} members={members} onOpenChange={vi.fn()} />);
    expect(screen.getByLabelText("Place")).not.toHaveFocus();
    // put back only what this test changed: the other tests rely on the ResizeObserver stub
    vi.stubGlobal("matchMedia", undefined);
  });

  it("saves what was changed, with every ticked member and guest, then closes", async () => {
    const onOpenChange = vi.fn();
    render(<EditEventDialog item={item()} members={members} onOpenChange={onOpenChange} />);

    await userEvent.clear(screen.getByLabelText("Place"));
    await userEvent.type(screen.getByLabelText("Place"), "Cavendish Cinestarz Deluxe");
    await userEvent.click(screen.getByRole("checkbox", { name: "Bob" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Ann" }));
    await userEvent.type(screen.getByLabelText("New guest"), "Tracey{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Remove guest Denmar" }));
    expect(screen.getByText("Members who came (1)")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Save event" }));

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Event updated"));
    expect(actionMocks.updatePastEventAction).toHaveBeenCalledWith({
      itemId: "b1",
      place: "Cavendish Cinestarz Deluxe",
      description: "A film.",
      memberIds: ["u2"],
      guests: ["Tracey"],
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("counts a guest that was typed but not added", async () => {
    render(<EditEventDialog item={item()} members={members} onOpenChange={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("New guest"), "Robin");
    await userEvent.click(screen.getByRole("button", { name: "Save event" }));
    await waitFor(() =>
      expect(actionMocks.updatePastEventAction).toHaveBeenCalledWith(
        expect.objectContaining({ guests: ["Denmar", "Robin"] })
      )
    );
  });

  it("shows a refusal and stays open", async () => {
    actionMocks.updatePastEventAction.mockResolvedValue({ error: "Keep the place short" });
    const onOpenChange = vi.fn();
    render(<EditEventDialog item={item()} members={members} onOpenChange={onOpenChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Save event" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Keep the place short");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(toastMocks.success).not.toHaveBeenCalled();
  });

  it("starts empty for an event with no place, line or people", () => {
    render(
      <EditEventDialog
        item={item({ place: null, description: null, people: [] })}
        members={members}
        onOpenChange={vi.fn()}
      />
    );
    expect(screen.getByLabelText("Place")).toHaveValue("");
    expect(screen.getByText("Members who came (0)")).toBeVisible();
    const list = screen.getAllByRole("checkbox");
    expect(list).toHaveLength(3);
    expect(within(document.body).queryByLabelText("Guests at this event")).not.toBeInTheDocument();
  });

  it("hands focus back to the button that opened it when it closes", async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      const opener = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={opener} type="button" onClick={() => setOpen(true)}>
            Edit event
          </button>
          {open ? (
            <EditEventDialog
              item={item()}
              members={members}
              onOpenChange={setOpen}
              returnFocusTo={() => opener.current}
            />
          ) : null}
        </>
      );
    }
    render(<Host />);
    await userEvent.click(screen.getByRole("button", { name: "Edit event" }));
    expect(await screen.findByRole("dialog")).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit event" })).toHaveFocus());
  });
});
