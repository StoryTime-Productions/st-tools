import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HangoutHeader } from "@/app/hub/hangouts/[hangoutId]/_components/hangout-header";
import { WhoCameEditor } from "@/app/hub/hangouts/[hangoutId]/_components/who-came-editor";
import type { BucketItemView } from "@/lib/bucket-list-core";

const actions = vi.hoisted(() => ({
  saveBucketItemAction: vi.fn(),
  setCardPhotoAction: vi.fn(),
  setHangoutTimeAction: vi.fn(),
  updateHangoutAction: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("@/app/actions/bucket-list", () => actions);
vi.mock("@/app/actions/hangouts", () => actions);
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const ITEM = {
  id: "b1",
  title: "Party",
  notes: null,
  description: "At our place",
  status: "DONE",
  season: null,
  seasonYear: null,
  tags: ["holiday"],
  driveFolderId: null,
  coverFileId: null,
  people: [
    { id: "u1", name: "Alex", member: true, note: "Drove" },
    { name: "Sam", member: false, note: null },
  ],
} as unknown as BucketItemView;

function header(item: BucketItemView | null) {
  render(
    <HangoutHeader
      hangoutId="h1"
      title="Party"
      description="At our place"
      startSlot="2026-12-20T19:00"
      item={item}
      canEdit
      cover={null}
      badges={null}
    />
  );
}

beforeEach(() => {
  // the checkbox measures itself, which the test DOM cannot
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  vi.clearAllMocks();
  for (const action of Object.values(actions)) action.mockResolvedValue({ success: true });
});

describe("HangoutHeader", () => {
  it("shows the date and saves a changed one along with the details", async () => {
    header(ITEM);
    expect(screen.getByText(/December 20, 2026/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-19" } });
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved"));
    expect(actions.saveBucketItemAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b1", title: "Party", tags: ["holiday"] })
    );
    expect(actions.setHangoutTimeAction).toHaveBeenCalledWith("h1", "2026-12-19T19:00");
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("saves a hangout with no list item, keeps the form on an error and closes on Escape", async () => {
    actions.updateHangoutAction.mockResolvedValueOnce({ error: "No" });
    header(null);
    fireEvent.click(screen.getByRole("button", { name: "Edit details" }));
    fireEvent.click(screen.getByRole("button", { name: "Save details" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No"));
    expect(actions.setHangoutTimeAction).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByRole("form"), { key: "Escape" });
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});

describe("WhoCameEditor", () => {
  it("edits members, guests and their notes in place", async () => {
    render(
      <WhoCameEditor
        data={{ members: [], guests: [] }}
        item={ITEM}
        members={[{ id: "u1", name: "Alex" }]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit who came" }));
    // members and guests share one list; unticking a guest drops them
    fireEvent.click(screen.getByRole("checkbox", { name: "Sam" }));
    fireEvent.change(screen.getByLabelText("Someone else who came"), {
      target: { value: "Morgan" },
    });
    // someone new needs a car or a note before the list saves
    fireEvent.change(screen.getByLabelText("How Morgan travelled"), { target: { value: "note" } });
    fireEvent.change(screen.getByLabelText("Travel note for Morgan"), {
      target: { value: "Walked" },
    });
    actions.saveBucketItemAction.mockResolvedValueOnce({ error: "No" });
    fireEvent.click(screen.getByRole("button", { name: "Save who came" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No"));

    fireEvent.click(screen.getByRole("button", { name: "Save who came" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved"));
    expect(actions.saveBucketItemAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        event: {
          members: [{ userId: "u1", note: "Drove" }],
          guests: [{ name: "Morgan", note: "Walked" }],
        },
      })
    );
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});
