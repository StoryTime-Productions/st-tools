import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { CancelHangoutButton, HangoutDialog } from "@/app/hub/_components/hangout-dialog";

const actionMocks = vi.hoisted(() => ({
  createHangoutAction: vi.fn(),
  updateHangoutAction: vi.fn(),
  cancelHangoutAction: vi.fn(),
}));
const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const routerMocks = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock("@/app/actions/hangouts", () => actionMocks);
vi.mock("sonner", () => ({ toast: toastMocks }));
vi.mock("next/navigation", () => ({ useRouter: () => routerMocks }));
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
    <select aria-label="Item" value={value} onChange={(e) => onValueChange(e.target.value)}>
      <option value="">-</option>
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

const ITEMS = [
  { id: "b1", title: "Camping", notes: "Bring a tent", detail: "Summer 2027 · by Alice" },
  { id: "b2", title: "Karaoke", notes: null, detail: "by Bob" },
];

const HANGOUT = {
  id: "h1",
  title: "Beach day",
  description: "Bring sunscreen",
  discordThreadUrl: null,
};

/** Answers the in-app confirm dialog by clicking one of its buttons. */
async function answer(label: string) {
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: label }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

describe("HangoutDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a hangout from a picked item and opens it", async () => {
    actionMocks.createHangoutAction
      .mockResolvedValueOnce({ error: "That item is already planned or done." })
      .mockResolvedValueOnce({ success: true, hangoutId: "h2" });
    render(<HangoutDialog items={ITEMS} />);

    fireEvent.click(screen.getByRole("button", { name: "New hangout" }));
    expect(screen.getByRole("button", { name: "Create hangout" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "b1" } });
    expect(screen.getByLabelText("Title")).toHaveValue("Camping");
    expect(screen.getByLabelText("Description")).toHaveValue("Bring a tent");

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Picnic" } });
    fireEvent.change(screen.getByLabelText("Discord thread link"), {
      target: { value: " https://example.com " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create hangout" }));
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalled());
    expect(actionMocks.createHangoutAction).toHaveBeenCalledWith({
      title: "Picnic",
      description: "Bring a tent",
      discordThreadUrl: "https://example.com",
      bucketItemId: "b1",
    });

    fireEvent.click(await screen.findByRole("button", { name: "Create hangout" }));
    await waitFor(() => expect(routerMocks.push).toHaveBeenCalledWith("/hub/hangouts/h2"));
    expect(toastMocks.success).toHaveBeenCalledWith("Hangout created");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("swaps the title and notes when another item is picked, unless they were typed over", () => {
    render(<HangoutDialog items={ITEMS} />);
    fireEvent.click(screen.getByRole("button", { name: "New hangout" }));

    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "b1" } });
    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "b2" } });
    expect(screen.getByLabelText("Title")).toHaveValue("Karaoke");
    expect(screen.getByLabelText("Description")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Friday karaoke" } });
    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "b1" } });
    expect(screen.getByLabelText("Title")).toHaveValue("Friday karaoke");
    expect(screen.getByLabelText("Description")).toHaveValue("Bring a tent");
  });

  it("points to the bucket list when there is nothing to plan", () => {
    render(<HangoutDialog items={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "New hangout" }));

    expect(screen.getByRole("link", { name: "Add an item first." })).toHaveAttribute(
      "href",
      "/bucket-list"
    );
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Picnic" } });
    expect(screen.getByRole("button", { name: "Create hangout" })).toBeDisabled();
  });

  it("opens from an item with that item picked, controlled by its parent", async () => {
    actionMocks.createHangoutAction.mockResolvedValue({ success: true, hangoutId: "h3" });
    const onOpenChange = vi.fn();
    render(
      <HangoutDialog open onOpenChange={onOpenChange} initialItemId="b1" items={[ITEMS[0]]} />
    );

    expect(screen.queryByRole("button", { name: "New hangout" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Camping");
    fireEvent.click(screen.getByRole("button", { name: "Create hangout" }));
    await waitFor(() => expect(routerMocks.push).toHaveBeenCalledWith("/hub/hangouts/h3"));
    expect(actionMocks.createHangoutAction).toHaveBeenCalledWith(
      expect.objectContaining({ bucketItemId: "b1", title: "Camping" })
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("edits an existing hangout and resets on close", async () => {
    actionMocks.updateHangoutAction.mockResolvedValue({ success: true });
    render(<HangoutDialog hangout={HANGOUT} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit hangout" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Lake day" } });
    fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Edit hangout" }));
    expect(screen.getByLabelText("Title")).toHaveValue("Beach day");

    fireEvent.change(screen.getByLabelText("Description"), { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Hangout updated"));
    expect(actionMocks.updateHangoutAction).toHaveBeenCalledWith({
      hangoutId: "h1",
      title: "Beach day",
      description: null,
      discordThreadUrl: null,
    });
    expect(routerMocks.push).not.toHaveBeenCalled();
    expect(routerMocks.refresh).toHaveBeenCalled();
  });
});

describe("CancelHangoutButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("confirms before cancelling and reports errors", async () => {
    actionMocks.cancelHangoutAction
      .mockResolvedValueOnce({ error: "Hangout not found" })
      .mockResolvedValueOnce({ success: true });
    render(<CancelHangoutButton hangoutId="h1" title="Beach day" />);
    const button = screen.getByRole("button", { name: "Cancel hangout" });

    fireEvent.click(button);
    await answer("Keep it");
    expect(actionMocks.cancelHangoutAction).not.toHaveBeenCalled();

    fireEvent.click(button);
    await answer("Cancel hangout");
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith("Hangout not found"));

    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await answer("Cancel hangout");
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Hangout cancelled"));
    expect(actionMocks.cancelHangoutAction).toHaveBeenCalledWith("h1");
    expect(routerMocks.refresh).toHaveBeenCalled();
  });
});
