import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditHangoutDetails } from "@/app/hub/hangouts/[hangoutId]/_components/edit-hangout-details";
import type { BucketItemView } from "@/lib/bucket-list-core";

const refresh = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/bucket-list/_components/bucket-item-dialog", () => ({
  BucketItemDialog: ({
    threadUrl,
    onOpenChange,
  }: {
    threadUrl: string;
    onOpenChange: (open: boolean) => void;
  }) => (
    <div role="dialog" aria-label="Edit hangout">
      {threadUrl}
      <button type="button" onClick={() => onOpenChange(false)}>
        Close edit
      </button>
    </div>
  ),
}));

describe("EditHangoutDetails", () => {
  it("opens the editor with the thread link and refreshes the page when it closes", async () => {
    render(
      <EditHangoutDetails
        item={{ id: "b1" } as BucketItemView}
        members={[]}
        threadUrl="https://discord.com/channels/1/2"
      />
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("https://discord.com/channels/1/2");

    await userEvent.click(screen.getByRole("button", { name: "Close edit" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });
});
