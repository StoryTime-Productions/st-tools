import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const add = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/app/actions/allowed-emails", () => ({
  addAllowedEmailAction: add,
  removeAllowedEmailAction: remove,
}));

import { AccessList } from "@/app/admin/members/_components/access-list";

const pending = [{ email: "waiting@x.gg", added: "Dec 3", addedBy: "Alice" }];

beforeEach(() => {
  vi.clearAllMocks();
  add.mockResolvedValue({ success: true });
  remove.mockResolvedValue({ success: true });
});

describe("AccessList", () => {
  it("lists who has not joined, with when and by whom", () => {
    render(<AccessList pending={pending} />);
    expect(screen.getByRole("heading", { name: "Not joined yet (1)" })).toBeInTheDocument();
    expect(screen.getByText("Added Dec 3 by Alice")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove waiting@x.gg" })).toBeInTheDocument();
  });

  it("shows no pending section when everyone has joined", () => {
    render(<AccessList pending={[]} />);
    expect(screen.queryByText(/Not joined yet/)).not.toBeInTheDocument();
  });

  it("copies an invite with the sign-up link", async () => {
    const user = userEvent.setup();
    render(<AccessList pending={pending} />);
    await user.click(screen.getByRole("button", { name: "Copy invite for waiting@x.gg" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Invite copied"));
    expect(await navigator.clipboard.readText()).toContain("/auth/sign-up");
  });

  it("adds an email, confirms with a toast, clears the field and keeps focus there", async () => {
    render(<AccessList pending={[]} />);
    const field = screen.getByLabelText("Email");
    await userEvent.type(field, "New@B.co");
    await userEvent.click(screen.getByRole("button", { name: "Add email" }));
    await waitFor(() => expect(add).toHaveBeenCalledWith("New@B.co"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("new@b.co can now sign up"));
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
  });

  it("shows a refused add as an inline alert tied to the field", async () => {
    add.mockResolvedValue({ error: "That email is already on the list." });
    render(<AccessList pending={[]} />);
    const field = screen.getByLabelText("Email");
    await userEvent.type(field, "a@b.co");
    await userEvent.click(screen.getByRole("button", { name: "Add email" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That email is already on the list.");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAttribute("aria-describedby", alert.id);
    expect(field).toHaveFocus();
  });

  it("removes after the admin confirms", async () => {
    // a real server round trip outlasts the dialog closing, which hands focus to the clicked row
    remove.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ success: true }), 50))
    );
    render(<AccessList pending={pending} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove waiting@x.gg" }));
    expect(screen.getByText(/waiting@x.gg will no longer be able/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("waiting@x.gg"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Removed from the list"));
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
  });

  it("moves focus to the email field when the row that asked is already gone", async () => {
    const { rerender } = render(<AccessList pending={pending} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove waiting@x.gg" }));
    rerender(<AccessList pending={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.getByLabelText("Email")).toHaveFocus());
  });

  it("keeps the entry when the admin cancels", async () => {
    render(<AccessList pending={pending} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove waiting@x.gg" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();
  });

  it("reports a refused removal", async () => {
    remove.mockResolvedValue({ error: "That person already has an account." });
    render(<AccessList pending={pending} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove waiting@x.gg" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("That person already has an account.")
    );
  });
});
