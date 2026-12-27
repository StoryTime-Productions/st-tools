import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditMember } from "@/app/admin/members/_components/edit-member";

const mocks = vi.hoisted(() => ({
  updateMemberAction: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  suggest: vi.fn(),
}));

vi.mock("@/app/actions/profile", () => ({ suggestAddressesAction: mocks.suggest }));
// jsdom has neither, and the suggestion list uses both
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);
Element.prototype.scrollIntoView = vi.fn();

vi.mock("@/app/actions/admin", () => ({ updateMemberAction: mocks.updateMemberAction }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success } }));

const member = {
  id: "u1",
  email: "sam@x.test",
  name: "Sam Member",
  homeAddress: null,
  discordId: null,
};

describe("EditMember", () => {
  beforeEach(() => vi.resetAllMocks());

  it("saves the edited details, then closes and refreshes", async () => {
    mocks.updateMemberAction.mockResolvedValue({ success: true });
    render(<EditMember member={member} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit Sam Member" }));
    await userEvent.type(screen.getByLabelText("Home address (optional)"), "1 Main St");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
    expect(mocks.updateMemberAction).toHaveBeenCalledWith({
      userId: "u1",
      name: "Sam Member",
      homeAddress: "1 Main St",
      discordId: "",
    });
    expect(mocks.success).toHaveBeenCalledWith("Member updated");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows a refusal and stays open until cancelled", async () => {
    mocks.updateMemberAction.mockResolvedValue({ error: "A Discord ID is 17 to 20 digits" });
    render(<EditMember member={{ ...member, name: null }} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit sam@x.test" }));
    await userEvent.type(screen.getByLabelText("Name"), "Sam");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("17 to 20 digits");
    expect(screen.getByLabelText("Discord ID (optional)")).toHaveAttribute(
      "aria-describedby",
      expect.stringContaining(alert.id)
    );
    expect(screen.getByLabelText("Discord ID (optional)")).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("sends the picked suggestion's position; Escape closes only the list", async () => {
    mocks.suggest.mockResolvedValue([{ address: "1 Main St, Montreal", lat: 45.5, lon: -73.6 }]);
    mocks.updateMemberAction.mockResolvedValue({ success: true });
    render(<EditMember member={member} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit Sam Member" }));
    const input = screen.getByLabelText("Home address (optional)");
    await userEvent.type(input, "1 Main");
    await screen.findByRole("option", { name: "1 Main St, Montreal" });
    await waitFor(() => expect(input).toHaveAttribute("aria-expanded", "true"));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await userEvent.type(input, " St");
    await userEvent.click(await screen.findByRole("option", { name: "1 Main St, Montreal" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.updateMemberAction).toHaveBeenCalled());
    expect(mocks.updateMemberAction).toHaveBeenCalledWith(
      expect.objectContaining({
        homeAddress: "1 Main St, Montreal",
        position: { lat: 45.5, lon: -73.6 },
      })
    );
  });
});
