import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { BucketLink } from "@/app/hub/hangouts/[hangoutId]/_components/bucket-link";

describe("BucketLink", () => {
  it("shows nothing without an item", () => {
    const { container } = render(<BucketLink item={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the item with its status and a link to the list, and no controls", () => {
    render(<BucketLink item={{ id: "b1", title: "Camping", status: "IN_PLAN" }} />);

    expect(screen.getByRole("link", { name: "Camping" })).toHaveAttribute(
      "href",
      "/bucket-list?item=b1"
    );
    expect(screen.getByText("In plan")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("follows the item to Done on its own", () => {
    render(<BucketLink item={{ id: "b1", title: "Camping", status: "DONE" }} />);
    expect(screen.getByText("Done")).toBeVisible();
  });
});
